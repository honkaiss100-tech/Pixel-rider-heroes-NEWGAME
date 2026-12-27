/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTRIBUTES,
  resolveEffectiveFormTraits,
  resolveRiderSkills,
} from './riderDatabase';
import type {
  PlayerRosterSaveData,
  RiderDefinition,
  RiderFormDefinition,
} from './riderDatabase';
import {
  SKILL_EFFECT_LABELS,
  SKILL_SLOT_ORDER,
  SKILL_TARGET_LABELS,
  STATUS_EFFECT_BY_ID,
} from './skillDatabase';
import type { SkillSlotKey } from './skillDatabase';
import { SkillIcon } from './SkillIcon';
import { ProgressionItemIcon } from './ProgressionItemIcon';
import {
  GOLD_ITEM_ID,
  ITEM_BY_ID,
  SKILL_MATERIAL_ORDER,
} from './progression/itemDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import {
  MAX_SKILL_LEVEL,
  SKILL_LEVEL_CAP_BRACKETS,
  getSkillLevelInfo,
} from './progression/skillLevel';
import {
  formatMultiplierAsPercent,
  formatScaledPercentage,
  resolveSkillForRoster,
} from './progression/skillResolver';
import {
  createSkillUpgradeTransactionGuard,
  executeSkillUpgrade,
  getSkillUpgradeStepCost,
  previewMaxSkillUpgrade,
  previewSingleSkillUpgrade,
  readValidatedSkillUpgradeBalances,
} from './progression/skillUpgrade';
import type {
  SkillUpgradeCostBreakdown,
  SkillUpgradeMode,
  SkillUpgradePreview,
} from './progression/skillUpgrade';
import {
  SKILL_DESCRIPTION_TH,
  SKILL_EFFECT_LABELS_TH,
  SKILL_SLOT_LABELS_TH,
  SKILL_TARGET_LABELS_TH,
  UI_STRINGS,
  useLanguage,
} from './i18n';

export interface SkillUpgradeModalProps {
  rider: RiderDefinition;
  activeForm?: RiderFormDefinition | null;
  slotKey: SkillSlotKey;
  roster: PlayerRosterSaveData;
  inventory: PlayerInventoryState;
  onCommitProgression: (
    nextRoster: PlayerRosterSaveData,
    nextInventory: PlayerInventoryState,
    progressionRiderId: string
  ) => { ok: boolean; error?: string };
  onClose: () => void;
}

function getSlotAccentColor(slotKey: SkillSlotKey, attributeColor: string): string {
  switch (slotKey) {
    case 'basicAttack':
      return '#9299A6';
    case 'activeSkill':
      return attributeColor;
    case 'ultimateSkill':
      return '#D4B477';
    case 'passiveSkill':
      return '#A855F7';
  }
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

function getRequiredRiderLevelForSkillLevel(targetSkillLevel: number): number {
  const bracket = SKILL_LEVEL_CAP_BRACKETS.find(
    (entry) => entry.skillLevelCap >= targetSkillLevel
  );
  return bracket?.minRiderLevel ?? 100;
}

type ModalUiState =
  | 'UNOWNED'
  | 'MAX_LEVEL'
  | 'LEVEL_LOCKED'
  | 'INSUFFICIENT_RESOURCES'
  | 'AVAILABLE';

/**
 * Reusable static Dark Premium Pixel RPG Skill Upgrade Modal (Phase 03.5.4-C).
 *
 * Architectural guarantees:
 *  - Reuses Phase 03.5.4-A Skill Level Core & Phase 03.5.4-B Preview/Transaction services.
 *  - Zero duplicated upgrade cost math, cap formulas, or temporary Skill Scaling formulas.
 *  - Never consumes materials or Gold during preview or mode switching.
 *  - Guards against duplicate / rapid confirmation via synchronous ref lock & transaction guard.
 *  - Resets transient selection & feedback when switching Rider, Form, or Skill Slot.
 */
export default function SkillUpgradeModal({
  rider,
  activeForm = null,
  slotKey,
  roster,
  inventory,
  onCommitProgression,
  onClose,
}: SkillUpgradeModalProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [mode, setMode] = useState<SkillUpgradeMode>('SINGLE');
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const processingRef = useRef(false);
  const txCounterRef = useRef(0);
  const guardRef = useRef(createSkillUpgradeTransactionGuard());

  const activeFormId = activeForm?.formId ?? null;

  // Clear mode and transient messages when switching Rider, Form, or Skill Slot
  useEffect(() => {
    setMode('SINGLE');
    setFeedback(null);
    setProcessing(false);
    processingRef.current = false;
  }, [rider.id, activeFormId, slotKey]);

  // Close on Escape when not actively committing a transaction
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !processingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const effectiveTraits = useMemo(
    () =>
      activeForm
        ? resolveEffectiveFormTraits(rider, activeForm)
        : {
            attribute: rider.attribute,
            element: rider.attribute,
            riderClass: rider.class,
            fullArt: rider.assets.fullArt,
            portrait: rider.assets.portrait,
          },
    [activeForm, rider]
  );

  const resolvedSkills = useMemo(
    () => resolveRiderSkills(rider, activeForm),
    [activeForm, rider]
  );
  const selectedSkill = resolvedSkills[slotKey];
  const slotMeta =
    SKILL_SLOT_ORDER.find((s) => s.slotKey === slotKey) ?? SKILL_SLOT_ORDER[0];
  const slotCategoryLabel =
    lang === 'th' ? SKILL_SLOT_LABELS_TH[slotKey].label : slotMeta.label;
  const accentColor = getSlotAccentColor(
    slotKey,
    ATTRIBUTES[effectiveTraits.attribute].color
  );

  const skillInfo = useMemo(
    () => getSkillLevelInfo(roster, rider.id, slotKey, activeFormId),
    [roster, rider.id, slotKey, activeFormId]
  );

  const isOwned = Boolean(skillInfo);
  const currentLevel = skillInfo?.currentLevel ?? 1;
  const derivedCap = skillInfo?.derivedCap ?? 2;

  const singlePreview: SkillUpgradePreview = useMemo(
    () => previewSingleSkillUpgrade(roster, inventory, rider.id, slotKey, activeFormId),
    [roster, inventory, rider.id, slotKey, activeFormId]
  );

  const maxPreview: SkillUpgradePreview = useMemo(
    () => previewMaxSkillUpgrade(roster, inventory, rider.id, slotKey, activeFormId),
    [roster, inventory, rider.id, slotKey, activeFormId]
  );

  const activePreview = mode === 'MAX' ? maxPreview : singlePreview;

  // Read-only next-step requirement fallback so players can still inspect costs when locked/insufficient/unowned
  const validatedBalances = useMemo(
    () => readValidatedSkillUpgradeBalances(inventory),
    [inventory]
  );

  const displayCost: SkillUpgradeCostBreakdown | null = useMemo(() => {
    if (activePreview.eligible) {
      return activePreview.requiredCost;
    }
    if (currentLevel >= MAX_SKILL_LEVEL) {
      return null;
    }
    return getSkillUpgradeStepCost(currentLevel);
  }, [activePreview, currentLevel]);

  const projectedLevel = activePreview.eligible
    ? activePreview.projectedLevel ?? currentLevel
    : currentLevel < MAX_SKILL_LEVEL
      ? currentLevel + 1
      : MAX_SKILL_LEVEL;

  // Shared centralized Skill Resolver for Current, Single Upgrade, and MAX Upgrade previews
  // (keeps Rider, Form, and Star Level strictly identical across all three previews)
  const currentResolved = useMemo(
    () =>
      resolveSkillForRoster(roster, rider.id, slotKey, {
        formId: activeFormId,
        skillLevel: currentLevel,
      }),
    [roster, rider.id, slotKey, activeFormId, currentLevel]
  );

  const singleResolved = useMemo(
    () =>
      resolveSkillForRoster(roster, rider.id, slotKey, {
        formId: activeFormId,
        skillLevel: Math.min(MAX_SKILL_LEVEL, currentLevel + 1),
      }),
    [roster, rider.id, slotKey, activeFormId, currentLevel]
  );

  const maxResolved = useMemo(() => {
    if (!maxPreview.eligible || maxPreview.projectedLevel === null) {
      return singleResolved;
    }
    return resolveSkillForRoster(roster, rider.id, slotKey, {
      formId: activeFormId,
      skillLevel: maxPreview.projectedLevel,
    });
  }, [roster, rider.id, slotKey, activeFormId, maxPreview.eligible, maxPreview.projectedLevel, singleResolved]);

  const projectedResolved = mode === 'MAX' ? maxResolved : singleResolved;

  const modalState: ModalUiState = useMemo(() => {
    if (!isOwned) return 'UNOWNED';
    if (currentLevel >= MAX_SKILL_LEVEL) return 'MAX_LEVEL';
    if (!activePreview.eligible) {
      if (activePreview.reason === 'RIDER_LEVEL_CAP') return 'LEVEL_LOCKED';
      return 'INSUFFICIENT_RESOURCES';
    }
    return 'AVAILABLE';
  }, [isOwned, currentLevel, activePreview.eligible, activePreview.reason]);

  const requiredRiderLevelForNext =
    modalState === 'LEVEL_LOCKED'
      ? getRequiredRiderLevelForSkillLevel(currentLevel + 1)
      : null;

  const balances = activePreview.currentBalances ?? validatedBalances.balances;

  const materialRows = useMemo(() => {
    if (!displayCost) return [];
    return SKILL_MATERIAL_ORDER.filter((matId) => displayCost.materials[matId] > 0).map(
      (matId) => {
        const required = displayCost.materials[matId];
        const owned = balances?.materials[matId] ?? 0;
        const sufficient = owned >= required;
        return {
          id: matId,
          name: ITEM_BY_ID[matId]?.name ?? matId,
          owned,
          required,
          sufficient,
        };
      }
    );
  }, [displayCost, balances]);

  const goldRequired = displayCost?.gold ?? 0;
  const goldAvailable = balances?.gold ?? 0;
  const goldSufficient = goldAvailable >= goldRequired;
  const hasMissingMaterial = materialRows.some((row) => !row.sufficient);
  const hasMissingGold = goldRequired > 0 && !goldSufficient;

  const canConfirm =
    !processing &&
    isOwned &&
    modalState === 'AVAILABLE' &&
    activePreview.eligible &&
    activePreview.projectedLevel !== null &&
    activePreview.snapshot !== null &&
    activePreview.collectibleId !== null;

  const handleConfirm = () => {
    if (processingRef.current || !canConfirm || !activePreview.snapshot) {
      return;
    }

    processingRef.current = true;
    setProcessing(true);
    setFeedback(null);

    const targetCollectibleId = activePreview.collectibleId!;
    const expectedTargetLevel = activePreview.projectedLevel!;
    const expectedSnapshot = activePreview.snapshot;
    txCounterRef.current += 1;
    const transactionId = `skill_upg_${targetCollectibleId}_${slotKey}_${txCounterRef.current}_${Date.now()}`;

    try {
      const tx = executeSkillUpgrade(
        roster,
        inventory,
        {
          mode,
          riderId: rider.id,
          slotKey,
          formId: activeFormId,
          confirmed: true,
          expectedTargetLevel,
          expectedSnapshot,
          transactionId,
        },
        {
          guard: guardRef.current,
          persist: (nextRoster, nextInventory) =>
            onCommitProgression(nextRoster, nextInventory, targetCollectibleId),
        }
      );

      if (!tx.ok) {
        const isStale =
          tx.reason === 'STALE_PREVIEW' || tx.reason === 'TARGET_MISMATCH';
        setFeedback({
          kind: 'error',
          text: isStale
            ? t.stalePreviewRefreshed
            : tx.reason === 'PERSISTENCE_FAILED'
              ? tx.error ?? t.saveFailed
              : tx.error ?? t.txFailed,
        });
        return;
      }

      setFeedback({
        kind: 'success',
        text: `${t.skillUpgradeSuccess} LV.${tx.newLevel} / ${MAX_SKILL_LEVEL}`,
      });
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  };

  const confirmButtonLabel = processing
    ? t.processingLabel
    : modalState === 'MAX_LEVEL'
      ? t.maxLevel
      : modalState === 'LEVEL_LOCKED'
        ? t.levelLockedLabel
        : t.confirmUpgrade;

  const maxTargetDisabled = !isOwned || !maxPreview.eligible || processing;
  const singleTargetDisabled = !isOwned || currentLevel >= MAX_SKILL_LEVEL || processing;

  return (
    <div
      className="home-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.upgradeSkill}
      onClick={() => {
        if (!processingRef.current) onClose();
      }}
    >
      <div
        className="w-[min(740px,96vw)] max-h-[92vh] overflow-y-auto border-2 border-[#D4B477] bg-[#181C24] p-3 text-[#E8E9ED] shadow-[0_8px_0_0_rgba(5,7,10,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="flex items-start justify-between gap-3 border-b border-[#303642] pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden border-2 bg-[#0C0E12]"
              style={{ borderColor: accentColor }}
            >
              <SkillIcon
                skillId={selectedSkill?.skillId}
                skillType={slotMeta.skillType}
                iconAsset={selectedSkill?.iconAsset}
                accentColor={accentColor}
                alt={selectedSkill?.skillName ?? slotCategoryLabel}
                className="h-full w-full"
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h3 className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
                  {t.upgradeSkill}
                </h3>
                <span className="text-[10px] text-[#9299A6]">
                  · {activeForm ? activeForm.formName : rider.name}
                </span>
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-[#E8E9ED]">
                {selectedSkill?.skillName ?? slotCategoryLabel}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                <span className="font-semibold" style={{ color: accentColor }}>
                  {slotCategoryLabel}
                </span>
                <span className="text-[#303642]" aria-hidden="true">|</span>
                <span className="text-[#9299A6] tabular-nums">
                  {t.currentLevel}: <strong className="text-[#E8E9ED]">LV.{currentLevel}</strong>
                </span>
                <span className="text-[#9299A6]" aria-hidden="true">→</span>
                <span className="text-[#9299A6] tabular-nums">
                  {t.targetLevel}:{' '}
                  <strong className={modalState === 'AVAILABLE' ? 'text-[#22C55E]' : 'text-[#D4B477]'}>
                    LV.{projectedLevel}
                  </strong>
                </span>
                <span className="text-[#303642]" aria-hidden="true">|</span>
                <span className="text-[#9299A6] tabular-nums">
                  {t.maxAvailableLevel}:{' '}
                  <strong className="text-[#D4B477]">
                    {derivedCap} / {MAX_SKILL_LEVEL}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!processingRef.current) onClose();
            }}
            disabled={processing}
            aria-label={t.close}
            className="flex h-7 w-7 shrink-0 items-center justify-center border border-[#303642] bg-[#0C0E12] text-xs font-bold text-[#9299A6] cursor-pointer hover:border-[#D4B477] hover:text-[#E8E9ED] disabled:cursor-not-allowed disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* BODY: TWO-COLUMN LANDSCAPE LAYOUT */}
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {/* LEFT: SKILL PREVIEW */}
          <div className="flex flex-col gap-2 border border-[#303642] bg-[#0C0E12] p-2.5">
            <div className="flex items-center justify-between border-b border-[#303642]/80 pb-1.5">
              <span className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
                {t.skillUpgradePreview}
              </span>
              <span className="text-[10px] text-[#9299A6] tabular-nums">
                {t.skillLevel}: LV.{currentLevel} / {MAX_SKILL_LEVEL}
              </span>
            </div>

            {selectedSkill ? (
              <>
                <p className="text-[11px] leading-snug text-[#E8E9ED]/90">
                  {lang === 'th' && SKILL_DESCRIPTION_TH[selectedSkill.skillId]
                    ? SKILL_DESCRIPTION_TH[selectedSkill.skillId]
                    : selectedSkill.description}
                </p>

                <div className="divide-y divide-[#303642]/60 border-t border-[#303642]/60 text-[10px]">
                  <div className="flex items-center justify-between py-1">
                    <span className="text-[#9299A6]">{t.target}</span>
                    <span className="font-medium text-[#E8E9ED]">
                      {lang === 'th'
                        ? SKILL_TARGET_LABELS_TH[selectedSkill.targetType]
                        : SKILL_TARGET_LABELS[selectedSkill.targetType]}
                    </span>
                  </div>

                  {(selectedSkill.skillType === 'ACTIVE_SKILL' ||
                    selectedSkill.skillType === 'ULTIMATE_SKILL') && (
                    <div className="flex items-center justify-between py-1">
                      <span className="text-[#9299A6]">
                        {t.cooldown} ({t.unchangedLabel})
                      </span>
                      <span className="font-semibold text-[#D4B477] tabular-nums">
                        {typeof selectedSkill.cooldownSeconds === 'number'
                          ? `${selectedSkill.cooldownSeconds}${t.secondsSuffix}`
                          : 'TBD'}
                      </span>
                    </div>
                  )}

                  {selectedSkill.effects.slice(0, 3).map((eff, idx) => {
                    const statusDef = eff.statusEffectId
                      ? STATUS_EFFECT_BY_ID[eff.statusEffectId]
                      : null;
                    const label = statusDef
                      ? statusDef.statusName
                      : eff.stackMechanicName
                        ? eff.stackMechanicName
                        : lang === 'th'
                          ? SKILL_EFFECT_LABELS_TH[eff.effectType]
                          : SKILL_EFFECT_LABELS[eff.effectType];

                    const multKey = `effects[${idx}].scalingMultiplier`;
                    const flatKey = `effects[${idx}].flatValue`;
                    const healKey = `effects[${idx}].healingBonusPoints`;
                    const dmgKey = `effects[${idx}].damageDealtBonusPoints`;
                    const durKey = `effects[${idx}].durationSeconds`;

                    const resolveDisplayPair = (): {
                      current: string;
                      next: string | null;
                      improved: boolean;
                      protectedParam: boolean;
                    } | null => {
                      const curEntry = (key: string) =>
                        currentResolved?.parameterEntries.find((p) => p.parameterKey === key);
                      const projEntry = (key: string) =>
                        projectedResolved?.parameterEntries.find((p) => p.parameterKey === key);

                      if (eff.scalingStat && typeof eff.scalingMultiplier === 'number') {
                        const cRaw = currentResolved?.scaledParameters[multKey];
                        const pRaw = projectedResolved?.scaledParameters[multKey];
                        const cNum = typeof cRaw === 'number' ? cRaw : eff.scalingMultiplier;
                        const pNum = typeof pRaw === 'number' ? pRaw : cNum;
                        const fmt = (v: number) =>
                          eff.hitCount && eff.hitCount > 1
                            ? `${eff.hitCount}×${formatMultiplierAsPercent(v)} ${eff.scalingStat}`
                            : `${formatMultiplierAsPercent(v)} ${eff.scalingStat}`;
                        return {
                          current: fmt(cNum),
                          next: pNum !== cNum ? fmt(pNum) : null,
                          improved: pNum > cNum,
                          protectedParam: Boolean(curEntry(multKey)?.isProtected),
                        };
                      }

                      const pctKey =
                        typeof eff.flatValue === 'number'
                          ? flatKey
                          : typeof eff.healingBonusPoints === 'number'
                            ? healKey
                            : typeof eff.damageDealtBonusPoints === 'number'
                              ? dmgKey
                              : null;

                      if (pctKey) {
                        const fallback =
                          pctKey === flatKey
                            ? eff.flatValue!
                            : pctKey === healKey
                              ? eff.healingBonusPoints!
                              : eff.damageDealtBonusPoints!;
                        const cRaw = currentResolved?.scaledParameters[pctKey];
                        const pRaw = projectedResolved?.scaledParameters[pctKey];
                        const cNum = typeof cRaw === 'number' ? cRaw : fallback;
                        const pNum = typeof pRaw === 'number' ? pRaw : cNum;
                        return {
                          current: `+${formatScaledPercentage(cNum)}`,
                          next: pNum !== cNum ? `+${formatScaledPercentage(pNum)}` : null,
                          improved: pNum > cNum,
                          protectedParam: Boolean(
                            curEntry(pctKey)?.isProtected || projEntry(pctKey)?.isProtected
                          ),
                        };
                      }

                      if (typeof eff.durationSeconds === 'number') {
                        const cRaw = currentResolved?.scaledParameters[durKey];
                        const cNum = typeof cRaw === 'number' ? cRaw : eff.durationSeconds;
                        return {
                          current: `${cNum}${t.secondsSuffix}`,
                          next: null,
                          improved: false,
                          protectedParam: true,
                        };
                      }
                      return null;
                    };

                    const pair = resolveDisplayPair();
                    return (
                      <div
                        key={`${eff.effectType}_${idx}`}
                        className="flex items-center justify-between gap-2 py-1"
                      >
                        <span className="truncate text-[#9299A6]">
                          {label}
                          {pair?.protectedParam && (
                            <span className="ml-1 text-[9px] text-[#666E7C]">
                              ({t.protectedUnchangedLabel})
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">
                          {pair ? (
                            pair.next && pair.improved ? (
                              <>
                                <span className="text-[#9299A6]">{pair.current}</span>
                                <span className="mx-1 text-[#9299A6]">→</span>
                                <span className="font-semibold text-[#22C55E]">{pair.next}</span>
                              </>
                            ) : (
                              <span className="text-[#E8E9ED]">{pair.current}</span>
                            )
                          ) : (
                            <span className="text-[#9299A6]">{t.unchangedLabel}</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Separate conditional Awakening metadata (never mixed into unconditional scaling) */}
                {currentResolved && currentResolved.conditionalEffects.length > 0 && (
                  <div className="border border-[#D4B477]/40 bg-[#261E11]/50 px-2 py-1 text-[9px] text-[#D4B477]">
                    <div className="font-semibold">{t.conditionalEffectsLabel}</div>
                    {currentResolved.conditionalEffects.map((cond) => (
                      <div key={cond.awakeningId} className="text-[#E8E9ED]/85">
                        ★{cond.requiredStar} {cond.displayName}
                      </div>
                    ))}
                  </div>
                )}

                {/* Explicit accurate Skill Scaling pending state (no fabricated projected values) */}
                {(!currentResolved || currentResolved.scalingMappingStatus === 'PENDING') && (
                  <div className="mt-auto border border-[#303642] bg-[#181C24] px-2 py-1.5 text-[10px] leading-snug text-[#9299A6]">
                    {t.skillScalingPending}
                  </div>
                )}
              </>
            ) : (
              <div className="py-4 text-center text-[11px] text-[#9299A6]">
                {t.skillDataUnderDev}
              </div>
            )}
          </div>

          {/* RIGHT: REQUIRED MATERIALS & CONTROLS */}
          <div className="flex flex-col gap-2 border border-[#303642] bg-[#0C0E12] p-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#303642]/80 pb-1.5">
              <span className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
                {t.requiredMaterials}
              </span>

              {/* Mode Selector: Single (+1) / MAX */}
              <div className="inline-flex border border-[#303642] bg-[#181C24]" role="group">
                <button
                  type="button"
                  onClick={() => {
                    setMode('SINGLE');
                    setFeedback(null);
                  }}
                  disabled={singleTargetDisabled}
                  aria-pressed={mode === 'SINGLE'}
                  className={`px-2 py-0.5 text-[9px] font-bold tracking-[0.04em] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                    mode === 'SINGLE'
                      ? 'bg-[#D4B477] text-[#0C0E12]'
                      : 'text-[#9299A6] hover:text-[#E8E9ED]'
                  }`}
                >
                  {t.singleStepLabel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('MAX');
                    setFeedback(null);
                  }}
                  disabled={maxTargetDisabled}
                  aria-pressed={mode === 'MAX'}
                  className={`border-l border-[#303642] px-2 py-0.5 text-[9px] font-bold tracking-[0.04em] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                    mode === 'MAX'
                      ? 'bg-[#D4B477] text-[#0C0E12]'
                      : 'text-[#9299A6] hover:text-[#E8E9ED]'
                  }`}
                >
                  {t.maxBtn}
                </button>
              </div>
            </div>

            {modalState === 'MAX_LEVEL' ? (
              <div className="border border-[#303642] bg-[#181C24] p-3 text-center text-[11px] font-semibold text-[#D4B477]">
                {t.noUpgradeNeeded}
              </div>
            ) : (
              <div className="space-y-1.5">
                {materialRows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 border border-[#303642]/80 bg-[#181C24] px-2 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ProgressionItemIcon
                        itemId={row.id}
                        alt={row.name}
                        className="h-6 w-6 shrink-0"
                      />
                      <span className="truncate text-[11px] font-medium text-[#E8E9ED]">
                        {row.name}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 text-[11px] font-semibold tabular-nums ${
                        row.sufficient ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {formatNumber(row.owned)} / {formatNumber(row.required)}
                    </span>
                  </div>
                ))}

                {/* Gold Row */}
                <div className="flex items-center justify-between gap-2 border border-[#303642]/80 bg-[#181C24] px-2 py-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <ProgressionItemIcon
                      itemId={GOLD_ITEM_ID}
                      alt={t.goldLabel}
                      className="h-6 w-6 shrink-0"
                    />
                    <span className="truncate text-[11px] font-medium text-[#E8E9ED]">
                      {t.requiredGold}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold tabular-nums ${
                      goldSufficient ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }`}
                  >
                    {formatNumber(goldAvailable)} / {formatNumber(goldRequired)}
                  </span>
                </div>

                {/* Success Rate */}
                <div className="flex items-center justify-between border-t border-[#303642]/70 pt-1.5 text-[10px]">
                  <span className="text-[#9299A6]">{t.successRate}</span>
                  <span className="font-semibold text-[#22C55E] tabular-nums">100%</span>
                </div>
              </div>
            )}

            {/* Status / Requirement / Feedback Banners */}
            <div className="mt-auto space-y-1">
              {modalState === 'UNOWNED' && (
                <div className="border border-[#303642] bg-[#181C24] px-2 py-1 text-[10px] text-[#9299A6]">
                  {t.readOnlyUnownedSkill}
                </div>
              )}

              {modalState === 'LEVEL_LOCKED' && requiredRiderLevelForNext !== null && (
                <div className="border border-[#D4B477]/60 bg-[#261E11] px-2 py-1 text-[10px] text-[#D4B477]">
                  {t.requiredRiderLevel}: LV.{requiredRiderLevelForNext}
                </div>
              )}

              {modalState === 'INSUFFICIENT_RESOURCES' && (
                <div className="border border-[#EF4444]/60 bg-[#241316] px-2 py-1 text-[10px] text-[#EF4444]">
                  {hasMissingMaterial && hasMissingGold
                    ? `${t.insufficientMaterials} · ${t.insufficientGold}`
                    : hasMissingGold
                      ? t.insufficientGold
                      : t.insufficientMaterials}
                </div>
              )}

              {feedback && (
                <div
                  className={`border px-2 py-1 text-[10px] font-medium ${
                    feedback.kind === 'success'
                      ? 'border-[#22C55E]/70 bg-[#112419] text-[#22C55E]'
                      : 'border-[#EF4444]/70 bg-[#241316] text-[#EF4444]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FOOTER ACTIONS */}
        <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-[#303642] pt-2.5">
          <button
            type="button"
            onClick={() => {
              if (!processingRef.current) onClose();
            }}
            disabled={processing}
            className="h-9 border border-[#303642] bg-[#0C0E12] px-4 text-[11px] font-semibold text-[#E8E9ED] cursor-pointer hover:border-[#9299A6] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t.close}
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canConfirm}
            className={`h-9 border-2 px-4 font-pixel text-[9px] tracking-[0.05em] ${
              canConfirm
                ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12] cursor-pointer hover:bg-[#E2C68F]'
                : 'border-[#303642] bg-[#0C0E12] text-[#666E7C] cursor-not-allowed'
            }`}
          >
            {confirmButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
