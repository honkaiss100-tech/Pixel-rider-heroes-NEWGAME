/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTRIBUTES,
  RARITIES,
  RIDER_CLASSES,
  resolveEffectiveFormTraits,
} from './riderDatabase';
import type {
  PlayerRosterSaveData,
  RarityId,
  RiderDefinition,
  RiderFormDefinition,
} from './riderDatabase';
import { AttributeIcon } from './AttributeIcon';
import { PixelClassIcon } from './RiderCard';
import { ProgressionItemIcon } from './ProgressionItemIcon';
import { ITEM_BY_ID } from './progression/itemDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import { getLimitBreakRomanLabel } from './progression/progressionConfig';
import {
  executeRarityUpgrade,
  previewRarityUpgrade,
} from './progression/rarityUpgradeEngine';
import type { RarityUpgradePreview } from './progression/rarityUpgradeEngine';
import { UI_STRINGS, useLanguage } from './i18n';

export interface RarityUpgradeModalProps {
  rider: RiderDefinition;
  activeForm?: RiderFormDefinition | null;
  roster: PlayerRosterSaveData;
  inventory: PlayerInventoryState;
  onCommitProgression: (
    nextRoster: PlayerRosterSaveData,
    nextInventory: PlayerInventoryState,
    progressionRiderId: string
  ) => { ok: boolean; error?: string };
  onClose: () => void;
}

function getRarityColorToken(rarity: RarityId | null): {
  border: string;
  text: string;
  bg: string;
} {
  if (!rarity) {
    return {
      border: '#303642',
      text: '#9299A6',
      bg: '#181C24',
    };
  }
  const meta = RARITIES[rarity];
  return {
    border: meta.primaryColor,
    text: meta.highlightColor,
    bg: meta.shadowColor,
  };
}

function formatNumber(val: number): string {
  return val.toLocaleString('en-US');
}

function ModalSilhouette() {
  return (
    <svg
      viewBox="0 0 80 140"
      className="h-[72%] w-auto opacity-55"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="28" y="10" width="5" height="12" fill="#303642" />
      <rect x="47" y="10" width="5" height="12" fill="#303642" />
      <rect x="25" y="22" width="30" height="28" fill="#222731" />
      <rect x="29" y="31" width="9" height="7" fill="#303642" />
      <rect x="42" y="31" width="9" height="7" fill="#303642" />
      <rect x="18" y="52" width="44" height="34" fill="#1C212B" />
      <rect x="27" y="86" width="10" height="40" fill="#181C24" />
      <rect x="43" y="86" width="10" height="40" fill="#181C24" />
    </svg>
  );
}

/**
 * Phase 03.5.3-A — Rarity Upgrade Modal (Static, Landscape-Compatible)
 *
 * Strict constraints:
 *  - Zero animations or transitions.
 *  - Displays ONLY the single target-tier Evolution Core required.
 *  - Requires explicit two-step confirmation before consuming resources.
 *  - Guards against double-click / replay via synchronous ref lock & snapshot matching.
 */
export default function RarityUpgradeModal({
  rider,
  activeForm = null,
  roster,
  inventory,
  onCommitProgression,
  onClose,
}: RarityUpgradeModalProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [confirming, setConfirming] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const txLockRef = useRef(false);

  const preview: RarityUpgradePreview = useMemo(
    () =>
      previewRarityUpgrade(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
      }),
    [activeForm, inventory, rider.id, roster]
  );

  const effectiveTraits = useMemo(() => {
    if (activeForm) {
      return resolveEffectiveFormTraits(rider, activeForm);
    }
    return {
      attribute: rider.attribute,
      element: rider.attribute,
      riderClass: rider.class,
      fullArt: rider.assets.fullArt,
      portrait: rider.assets.portrait,
    };
  }, [activeForm, rider]);

  const attributeMeta = ATTRIBUTES[effectiveTraits.attribute];
  const classMeta = RIDER_CLASSES[effectiveTraits.riderClass];
  const currentColors = getRarityColorToken(preview.currentRarity);
  const targetColors = preview.targetRarity
    ? getRarityColorToken(preview.targetRarity)
    : null;
  const requiredCoreDef = preview.requiredCoreItemId
    ? ITEM_BY_ID[preview.requiredCoreItemId]
    : null;
  const isUpgradedFromOriginal = Boolean(
    preview.currentRarity &&
      preview.originalRarity &&
      preview.currentRarity !== preview.originalRarity
  );

  useEffect(() => {
    setImgFailed(false);
  }, [effectiveTraits.fullArt]);

  useEffect(() => {
    setConfirming(false);
  }, [preview.currentRarity, preview.targetRarity, rider.id, activeForm?.formId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (confirming) {
        setConfirming(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirming, onClose]);

  const handleOpenConfirm = () => {
    if (!preview.valid || !preview.targetRarity || txLockRef.current) return;
    setStatusMessage(null);
    setConfirming(true);
  };

  const handleCancelConfirm = () => {
    if (txLockRef.current) return;
    setConfirming(false);
  };

  const handleConfirmUpgrade = () => {
    if (txLockRef.current) return;
    if (
      !preview.valid ||
      !preview.targetRarity ||
      !preview.requiredCoreItemId ||
      !preview.currentRarity
    ) {
      setConfirming(false);
      return;
    }

    txLockRef.current = true;
    try {
      const tx = executeRarityUpgrade(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
        confirmed: true,
        expectedCurrentRarity: preview.currentRarity,
        expectedTargetRarity: preview.targetRarity,
        suppliedEvolutionCoreItemId: preview.requiredCoreItemId,
        expectedSnapshot: preview.snapshot,
      });

      if (!tx.ok || !tx.summary || !tx.summary.targetRarity) {
        setStatusMessage({
          kind: 'error',
          text: tx.error ?? t.txFailed,
        });
        setConfirming(false);
        return;
      }

      const commit = onCommitProgression(
        tx.nextRoster,
        tx.nextInventory,
        tx.summary.progressionRiderId
      );

      if (!commit.ok) {
        setStatusMessage({
          kind: 'error',
          text: commit.error ?? t.saveFailed,
        });
        setConfirming(false);
        return;
      }

      setConfirming(false);
      setStatusMessage({
        kind: 'success',
        text: `${t.upgradeSuccess} ${tx.summary.targetRarity}`,
      });
    } finally {
      txLockRef.current = false;
    }
  };

  const missingCore = Math.max(0, preview.requiredCoreAmount - preview.ownedCoreAmount);
  const missingGold = Math.max(0, preview.requiredGold - preview.availableGold);
  const displayedFormName = activeForm ? activeForm.formName : rider.baseForm;

  return (
    <div
      className="home-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.rarityUpgrade}
      onClick={() => {
        if (!txLockRef.current) onClose();
      }}
    >
      <div
        className="rarity-upgrade-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="ru-header">
          <div className="min-w-0">
            <h2 className="font-pixel text-[11px] tracking-[0.06em] text-[#D4B477]">
              {t.rarityUpgrade}
            </h2>
            <div className="mt-0.5 text-[11px] text-[#9299A6]">
              {rider.fullName} · {displayedFormName}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="archive-icon-btn"
            aria-label={t.close}
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
              <rect x="3" y="3" width="2" height="2" fill="currentColor" />
              <rect x="5" y="5" width="2" height="2" fill="currentColor" />
              <rect x="7" y="7" width="2" height="2" fill="currentColor" />
              <rect x="9" y="5" width="2" height="2" fill="currentColor" />
              <rect x="11" y="3" width="2" height="2" fill="currentColor" />
              <rect x="9" y="9" width="2" height="2" fill="currentColor" />
              <rect x="11" y="11" width="2" height="2" fill="currentColor" />
              <rect x="5" y="9" width="2" height="2" fill="currentColor" />
              <rect x="3" y="11" width="2" height="2" fill="currentColor" />
            </svg>
          </button>
        </div>

        {/* Two-column landscape body */}
        <div className="ru-grid">
          {/* LEFT: Static Rider Preview & Identity */}
          <div className="ru-left">
            <div
              className="ru-art-stage"
              style={{
                borderColor: currentColors.border,
                backgroundImage: `radial-gradient(ellipse 75% 65% at 50% 45%, ${attributeMeta.color}22 0%, #0C0E12 78%)`,
              }}
            >
              {effectiveTraits.fullArt && !imgFailed ? (
                <img
                  src={effectiveTraits.fullArt}
                  alt={`${rider.fullName} — ${displayedFormName}`}
                  draggable={false}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="pixel-art ru-art-img"
                />
              ) : (
                <ModalSilhouette />
              )}
            </div>

            <div className="ru-identity">
              <div className="flex items-center justify-between gap-2">
                <span className="font-pixel truncate text-[10px] text-[#E8E9ED]">
                  {rider.name.toUpperCase()}
                </span>
                <span
                  className="ru-rarity-badge font-pixel"
                  style={{
                    borderColor: currentColors.border,
                    color: currentColors.text,
                    backgroundColor: currentColors.bg,
                  }}
                >
                  {preview.currentRarity ?? 'TBD'}
                </span>
              </div>

              {isUpgradedFromOriginal && (
                <div className="mt-1 text-[10px] text-[#9299A6]">
                  {t.originalRarity}:{' '}
                  <span className="font-semibold text-[#D4B477]">
                    {preview.originalRarity}
                  </span>
                </div>
              )}

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
                <span
                  className="inline-flex items-center gap-1 font-medium"
                  style={{ color: attributeMeta.color }}
                >
                  <AttributeIcon attribute={effectiveTraits.attribute} size="xs" />
                  {attributeMeta.displayName}
                </span>
                <span className="text-[#303642]" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#E8E9ED]">
                  <PixelClassIcon riderClass={effectiveTraits.riderClass} className="h-3 w-3" />
                  {classMeta.displayName}
                </span>
              </div>
            </div>
          </div>

          {/* RIGHT: Progression State, Stat Preview, Requirements & Actions */}
          <div className="ru-right">
            {/* Inline feedback banner */}
            {statusMessage && (
              <div
                className={`ru-feedback ${
                  statusMessage.kind === 'success'
                    ? 'ru-feedback-success'
                    : 'ru-feedback-error'
                }`}
                role="status"
              >
                {statusMessage.text}
              </div>
            )}

            {/* Tier transition header */}
            <div className="ru-tier-bar">
              <div className="flex items-center gap-2">
                <span
                  className="ru-rarity-badge ru-rarity-badge-lg font-pixel"
                  style={{
                    borderColor: currentColors.border,
                    color: currentColors.text,
                    backgroundColor: currentColors.bg,
                  }}
                >
                  {preview.currentRarity ?? 'TBD'}
                </span>

                {preview.targetRarity && targetColors ? (
                  <>
                    <span className="font-pixel text-[10px] text-[#D4B477]" aria-hidden="true">
                      →
                    </span>
                    <span
                      className="ru-rarity-badge ru-rarity-badge-lg font-pixel"
                      style={{
                        borderColor: targetColors.border,
                        color: targetColors.text,
                        backgroundColor: targetColors.bg,
                      }}
                    >
                      {preview.targetRarity}
                    </span>
                  </>
                ) : (
                  <span className="font-pixel text-[9px] text-[#D4B477]">
                    {preview.status === 'EXCLUSIVE_RARITY'
                      ? t.exclusiveRarity
                      : preview.status === 'MAX_RARITY'
                        ? t.maxRarity
                        : t.notOwned}
                  </span>
                )}
              </div>

              {preview.targetRarity && preview.additionalBonusPercent > 0 && (
                <span className="text-[10px] font-semibold text-[#22C55E] tabular-nums">
                  +{preview.additionalBonusPercent}% HP/ATK/DEF
                </span>
              )}
            </div>

            {/* State: MAX RARITY / EXCLUSIVE RARITY */}
            {(preview.status === 'MAX_RARITY' || preview.status === 'EXCLUSIVE_RARITY') && (
              <div className="ru-terminal-box">
                <div className="font-pixel text-[10px] text-[#D4B477]">
                  {preview.status === 'EXCLUSIVE_RARITY'
                    ? t.exclusiveRarity
                    : t.maxRarity}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#9299A6]">
                  {preview.status === 'EXCLUSIVE_RARITY'
                    ? 'SECRET Riders have an exclusive special Rarity and cannot use normal Rarity Upgrade.'
                    : preview.originalRarity === 'UR'
                      ? 'This Rider is an Original UR and is already at the maximum normal Rarity.'
                      : `Upgraded from ${preview.originalRarity} to UR (maximum normal Rarity).`}
                </p>
                {preview.currentBonusPercent > 0 && (
                  <div className="mt-2.5 border-t border-[#303642] pt-2 text-[11px] text-[#22C55E] tabular-nums">
                    {t.rarityBonusLabel}: +{preview.currentBonusPercent}% HP / ATK / DEF
                  </div>
                )}
              </div>
            )}

            {/* State: UNOWNED or UNASSIGNED */}
            {(preview.status === 'UNOWNED' || preview.status === 'UNASSIGNED') && (
              <div className="ru-feedback ru-feedback-error">
                {preview.status === 'UNOWNED'
                  ? t.progressionUnowned
                  : preview.errors[0] ?? 'Rarity Upgrade unavailable.'}
              </div>
            )}

            {/* State: Upgradeable / Blocked */}
            {preview.targetRarity && (
              <>
                {/* Stats Preview */}
                <div className="ru-section-box">
                  <div className="ru-section-title">
                    <span>{t.characterStats}</span>
                    <span className="text-[#9299A6] tabular-nums">
                      {t.rarityBonusLabel}: +{preview.currentBonusPercent}% → +{preview.projectedBonusPercent}%
                    </span>
                  </div>
                  <div className="ru-stat-list">
                    <div className="ru-stat-row">
                      <span className="text-[#9299A6]">HP</span>
                      <span className="tabular-nums text-[#E8E9ED]">
                        {formatNumber(preview.currentStats.hp)} →{' '}
                        <strong>{formatNumber(preview.projectedStats.hp)}</strong>
                        <span className="ml-1.5 font-semibold text-[#22C55E]">
                          +{formatNumber(preview.statDeltas.hp)}
                        </span>
                      </span>
                    </div>
                    <div className="ru-stat-row">
                      <span className="text-[#9299A6]">ATK</span>
                      <span className="tabular-nums text-[#E8E9ED]">
                        {formatNumber(preview.currentStats.attack)} →{' '}
                        <strong>{formatNumber(preview.projectedStats.attack)}</strong>
                        <span className="ml-1.5 font-semibold text-[#22C55E]">
                          +{formatNumber(preview.statDeltas.attack)}
                        </span>
                      </span>
                    </div>
                    <div className="ru-stat-row">
                      <span className="text-[#9299A6]">DEF</span>
                      <span className="tabular-nums text-[#E8E9ED]">
                        {formatNumber(preview.currentStats.defense)} →{' '}
                        <strong>{formatNumber(preview.projectedStats.defense)}</strong>
                        <span className="ml-1.5 font-semibold text-[#22C55E]">
                          +{formatNumber(preview.statDeltas.defense)}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Requirements */}
                <div className="ru-section-box">
                  <div className="ru-section-title">
                    <span>{t.requirements}</span>
                    <span className="text-[#22C55E] tabular-nums">
                      {t.successRate}: {preview.successRatePercent}%
                    </span>
                  </div>

                  <div className="ru-req-list">
                    <div className="ru-req-row">
                      <span className="text-[#9299A6]">{t.requiredLevel}</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          preview.meetsLevel ? 'text-[#22C55E]' : 'text-[#EF4444]'
                        }`}
                      >
                        LV.{preview.currentLevel} / {preview.requiredLevel}
                      </span>
                    </div>

                    <div className="ru-req-row">
                      <span className="text-[#9299A6]">{t.requiredLimitBreak}</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          preview.meetsLimitBreak ? 'text-[#22C55E]' : 'text-[#EF4444]'
                        }`}
                      >
                        LB {getLimitBreakRomanLabel(preview.currentLimitBreakStage)} /{' '}
                        {getLimitBreakRomanLabel(preview.requiredLimitBreakStage)}
                      </span>
                    </div>

                    {preview.requiredCoreItemId && requiredCoreDef && (
                      <div className="ru-req-row" title={`${requiredCoreDef.name} — ${requiredCoreDef.description}`}>
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-[#E8E9ED]">
                          <ProgressionItemIcon
                            itemId={preview.requiredCoreItemId}
                            className="h-6 w-6 shrink-0"
                            alt={requiredCoreDef.name}
                            showTooltip
                          />
                          <span className="truncate">{requiredCoreDef.name}</span>
                        </span>
                        <span
                          className={`shrink-0 font-semibold tabular-nums ${
                            preview.meetsCore ? 'text-[#22C55E]' : 'text-[#EF4444]'
                          }`}
                        >
                          {formatNumber(preview.ownedCoreAmount)} /{' '}
                          {formatNumber(preview.requiredCoreAmount)}
                        </span>
                      </div>
                    )}

                    <div className="ru-req-row">
                      <span className="inline-flex items-center gap-1.5 text-[#E8E9ED]">
                        <ProgressionItemIcon
                          itemId="gold"
                          className="h-6 w-6 shrink-0"
                          alt={t.goldLabel}
                          showTooltip
                        />
                        <span>{t.goldLabel}</span>
                      </span>
                      <span
                        className={`shrink-0 font-semibold tabular-nums ${
                          preview.meetsGold ? 'text-[#22C55E]' : 'text-[#EF4444]'
                        }`}
                      >
                        {formatNumber(preview.availableGold)} /{' '}
                        {formatNumber(preview.requiredGold)}
                      </span>
                    </div>
                  </div>

                  {/* Missing summary when short */}
                  {(!preview.meetsCore || !preview.meetsGold) && (
                    <div className="mt-2 border-t border-[#303642] pt-1.5 text-[10px] text-[#EF4444] tabular-nums">
                      {!preview.meetsCore && requiredCoreDef && (
                        <div>
                          {t.insufficientMaterials}: {requiredCoreDef.name} (-
                          {formatNumber(missingCore)})
                        </div>
                      )}
                      {!preview.meetsGold && (
                        <div>
                          {t.missingGold}: -{formatNumber(missingGold)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Action buttons (two-step confirmation) */}
                <div className="ru-actions">
                  {confirming ? (
                    <div className="ru-confirm-panel">
                      <div className="flex flex-wrap items-center gap-1 text-[10px] leading-snug text-[#D4B477]">
                        <span>Consume</span>
                        {preview.requiredCoreItemId && (
                          <ProgressionItemIcon
                            itemId={preview.requiredCoreItemId}
                            className="h-4 w-4 shrink-0"
                            alt={requiredCoreDef?.name ?? ''}
                            showTooltip
                          />
                        )}
                        <strong>{formatNumber(preview.requiredCoreAmount)}</strong>
                        <span>{requiredCoreDef?.name} &amp;</span>
                        <ProgressionItemIcon
                          itemId="gold"
                          className="h-4 w-4 shrink-0"
                          alt={t.goldLabel}
                          showTooltip
                        />
                        <strong>{formatNumber(preview.requiredGold)}</strong>
                        <span>
                          Gold to upgrade {preview.currentRarity} → {preview.targetRarity}?
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleCancelConfirm}
                          className="ru-btn ru-btn-secondary"
                        >
                          {t.cancel}
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmUpgrade}
                          className="ru-btn ru-btn-gold"
                        >
                          {t.confirmUpgrade}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!preview.valid}
                      onClick={handleOpenConfirm}
                      className={`ru-btn w-full ${
                        preview.valid ? 'ru-btn-gold' : 'ru-btn-disabled'
                      }`}
                    >
                      {t.upgradeRarity}
                    </button>
                  )}
                </div>
              </>
            )}

            {/* Close button when no target tier */}
            {!preview.targetRarity && (
              <div className="ru-actions">
                <button
                  type="button"
                  onClick={onClose}
                  className="ru-btn ru-btn-secondary w-full"
                >
                  {t.close}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
