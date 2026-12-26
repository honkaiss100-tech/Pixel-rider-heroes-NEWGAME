/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTRIBUTES,
  MAX_STAR_LEVEL,
  RARITIES,
  RIDER_BY_ID,
  RIDER_CLASSES,
  normalizeStarLevelValue,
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
import {
  ITEM_BY_ID,
  UNIVERSAL_RIDER_CARD_ID,
  getRiderCardItemId,
} from './progression/itemDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import {
  AWAKENING_PENDING_LABEL,
  STAR_ENHANCEMENT_CONFIG,
  executeStarEnhancement,
  previewStarEnhancement,
} from './progression/starEnhancement';
import type {
  AwakeningTierState,
  StarEnhancementPreview,
} from './progression/starEnhancement';
import { UI_STRINGS, useLanguage } from './i18n';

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

/** Crisp static pixel-art star SVG (Gold unlocked, muted dark gray locked). */
function PixelStarSvg({
  filled,
  className,
}: {
  filled: boolean;
  className: string;
}) {
  const outer = filled ? '#D4B477' : '#303642';
  const inner = filled ? '#FFF0B2' : '#434A57';
  const shadow = filled ? '#8C6726' : '#1E232D';
  return (
    <svg
      viewBox="0 0 11 11"
      className={className}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="5" y="0" width="1" height="2" fill={outer} />
      <rect x="4" y="2" width="3" height="2" fill={outer} />
      <rect x="0" y="4" width="11" height="1" fill={outer} />
      <rect x="1" y="5" width="9" height="1" fill={outer} />
      <rect x="2" y="6" width="7" height="1" fill={outer} />
      <rect x="3" y="7" width="5" height="1" fill={outer} />
      <rect x="2" y="8" width="2" height="1" fill={shadow} />
      <rect x="7" y="8" width="2" height="1" fill={shadow} />
      <rect x="1" y="9" width="2" height="1" fill={shadow} />
      <rect x="8" y="9" width="2" height="1" fill={shadow} />
      <rect x="5" y="2" width="1" height="3" fill={inner} />
      <rect x="4" y="4" width="3" height="2" fill={inner} />
    </svg>
  );
}

export type StarRatingSize = 'xs' | 'sm' | 'md';

const STAR_SIZE_CLASSES: Record<StarRatingSize, string> = {
  xs: 'h-2.5 w-2.5',
  sm: 'h-3 w-3',
  md: 'h-3.5 w-3.5',
};

export interface StarRatingRowProps {
  starLevel: number;
  size?: StarRatingSize;
  className?: string;
}

/**
 * Reusable strictly static 5-star indicator row.
 * Unlocked stars: Gold (#D4B477). Locked stars: muted dark gray (#303642).
 */
export function StarRatingRow({
  starLevel,
  size = 'sm',
  className = '',
}: StarRatingRowProps) {
  const safeStar = normalizeStarLevelValue(starLevel);
  const iconCls = STAR_SIZE_CLASSES[size];
  return (
    <span
      className={`star-rating-row ${className}`}
      role="img"
      aria-label={`${safeStar} of ${MAX_STAR_LEVEL} stars`}
      data-star-level={safeStar}
    >
      {Array.from({ length: MAX_STAR_LEVEL }, (_, idx) => (
        <PixelStarSvg key={idx} filled={idx < safeStar} className={iconCls} />
      ))}
    </span>
  );
}

export interface RiderCardPreviewProps {
  rider: RiderDefinition;
  originalRarity: RarityId | null;
  quantity: number;
  compact?: boolean;
}

/**
 * Dynamic Rider Card Template (Phase 03.5.3-B).
 * Always uses the Rider's immutable Original Rarity border and existing non-chibi
 * Full Art asset (never Current Rarity and never Battle Chibi sprites).
 */
export function RiderCardPreview({
  rider,
  originalRarity,
  quantity,
  compact = false,
}: RiderCardPreviewProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const colors = getRarityColorToken(originalRarity);
  const fullArt = rider.assets.fullArt ?? rider.assets.portrait;

  useEffect(() => {
    setImgFailed(false);
  }, [fullArt]);

  return (
    <div
      className={`rider-card-template ${compact ? 'rider-card-template-compact' : ''}`}
      style={{ borderColor: colors.border }}
      data-card-id={getRiderCardItemId(rider.id)}
      data-original-rarity={originalRarity ?? 'TBD'}
    >
      <div
        className="rct-rarity-pill font-pixel"
        style={{
          color: colors.text,
          borderColor: colors.border,
          backgroundColor: colors.bg,
        }}
      >
        {originalRarity ?? 'TBD'}
      </div>

      <div className="rct-qty-pill font-pixel tabular-nums">
        ×{formatNumber(Math.max(0, quantity))}
      </div>

      <div className="rct-art-wrap">
        {fullArt && !imgFailed ? (
          <img
            src={fullArt}
            alt={`${rider.name} Rider Card`}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="pixel-art rct-art-img"
          />
        ) : (
          <ProgressionItemIcon
            itemId={getRiderCardItemId(rider.id)}
            className="h-9 w-9"
            alt={`${rider.name} Rider Card`}
            showTooltip
          />
        )}
      </div>

      <div className="rct-footer">
        <span className="truncate font-pixel text-[6px] tracking-[0.04em] text-[#E8E9ED]">
          {rider.name.toUpperCase()}
        </span>
        <span className="text-[8px] font-semibold tracking-[0.06em] text-[#9299A6]">
          CARD
        </span>
      </div>
    </div>
  );
}

export interface AwakeningProgressionListProps {
  tiers: readonly AwakeningTierState[];
  pendingLabel?: string;
}

/**
 * Shared 5-tier Awakening progression overview (Awakening I–IV + True Awakening).
 * Displays defined ability metadata when available, otherwise the explicit pending label.
 */
export function AwakeningProgressionList({
  tiers,
  pendingLabel = AWAKENING_PENDING_LABEL,
}: AwakeningProgressionListProps) {
  return (
    <div className="awk-list" aria-label="Rider Awakening tiers">
      {tiers.map((tier) => {
        const hasDef = tier.definitionAvailable && tier.definition !== null;
        return (
          <div
            key={tier.requiredStar}
            className={`awk-row ${tier.starRequirementMet ? 'awk-row-unlocked' : 'awk-row-locked'}`}
            data-awakening-star={tier.requiredStar}
            data-star-met={tier.starRequirementMet ? 'true' : 'false'}
          >
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="font-pixel text-[7px] text-[#D4B477] tabular-nums">
                {tier.requiredStar}★
              </span>
              <span className="text-[10px] font-semibold text-[#E8E9ED]">
                {tier.tierName}
              </span>
            </div>
            <div className="min-w-0 text-right">
              {hasDef && tier.definition ? (
                <div className="truncate text-[9px] text-[#E8E9ED]" title={tier.definition.description}>
                  {tier.definition.displayName}
                  {!tier.effectImplemented && (
                    <span className="ml-1 text-[#9299A6]">(Pending)</span>
                  )}
                </div>
              ) : (
                <div className="truncate text-[9px] text-[#9299A6]">
                  {pendingLabel}
                </div>
              )}
              <div className="text-[8px] tracking-[0.04em] text-[#9299A6]">
                {tier.starRequirementMet ? 'STAR UNLOCKED' : `REQ ${tier.requiredStar}★`}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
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

export interface StarEnhancementModalProps {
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

/**
 * Phase 03.5.3-B — Focused Star Enhancement Modal (Static, Landscape-Compatible)
 *
 * Strict constraints:
 *  - Zero animations or transitions.
 *  - Consumes Rider-specific cards first, then 5:1 Universal Rider Cards (with explicit confirmation).
 *  - Never silently consumes Universal Rider Cards.
 *  - Guards against double-click / replay via synchronous ref lock & snapshot matching.
 */
export default function StarEnhancementModal({
  rider,
  activeForm = null,
  roster,
  inventory,
  onCommitProgression,
  onClose,
}: StarEnhancementModalProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [confirming, setConfirming] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const txLockRef = useRef(false);

  const preview: StarEnhancementPreview = useMemo(
    () =>
      previewStarEnhancement(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
      }),
    [activeForm, inventory, rider.id, roster]
  );

  const cardOwnerRider = useMemo(
    () => RIDER_BY_ID[preview.progressionRiderId] ?? rider,
    [preview.progressionRiderId, rider]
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
  const displayedFormName = activeForm ? activeForm.formName : rider.baseForm;

  useEffect(() => {
    setImgFailed(false);
  }, [effectiveTraits.fullArt]);

  useEffect(() => {
    setConfirming(false);
  }, [preview.currentStar, preview.targetStar, preview.progressionRiderId]);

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
    if (!preview.valid || preview.targetStar === null || txLockRef.current) return;
    setStatusMessage(null);
    setConfirming(true);
  };

  const handleCancelConfirm = () => {
    if (txLockRef.current) return;
    setConfirming(false);
  };

  const handleConfirmEnhance = () => {
    if (txLockRef.current) return;
    if (!preview.valid || preview.targetStar === null || !preview.cardItemId) {
      setConfirming(false);
      return;
    }

    txLockRef.current = true;
    try {
      const tx = executeStarEnhancement(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
        confirmed: true,
        confirmUniversalSubstitution: preview.substitution.usesUniversalSubstitution,
        expectedCurrentStar: preview.currentStar,
        expectedTargetStar: preview.targetStar,
        suppliedCardItemId: preview.cardItemId,
        expectedSnapshot: preview.snapshot,
      });

      if (!tx.ok || !tx.summary || tx.summary.targetStar === null) {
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
        text: `${t.starEnhanceSuccess} ${tx.summary.targetStar}★`,
      });
    } finally {
      txLockRef.current = false;
    }
  };

  const sub = preview.substitution;

  return (
    <div
      className="home-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.starEnhancement}
      onClick={() => {
        if (!txLockRef.current) onClose();
      }}
    >
      <div
        className="rarity-upgrade-modal star-enhancement-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="ru-header">
          <div className="min-w-0">
            <h2 className="font-pixel text-[11px] tracking-[0.06em] text-[#D4B477]">
              {t.starEnhancement}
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
          {/* LEFT: Static Rider Preview, Identity & Dynamic Rider Card */}
          <div className="ru-left">
            <div
              className="ru-art-stage star-modal-art-stage"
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
                  className="pixel-art ru-art-img star-modal-art-img"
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

              <div className="mt-1.5 flex items-center justify-between gap-2">
                <StarRatingRow starLevel={preview.currentStar} size="sm" />
                <span className="font-pixel text-[8px] text-[#D4B477] tabular-nums">
                  {preview.currentStar}★ / {MAX_STAR_LEVEL}★
                </span>
              </div>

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

            {/* Compact Dynamic Rider Card Preview (uses immutable Original Rarity & Full Art) */}
            <div className="star-card-preview-box">
              <RiderCardPreview
                rider={cardOwnerRider}
                originalRarity={preview.originalRarity}
                quantity={sub.ownedSpecificCards}
                compact
              />
              <div className="min-w-0 flex-1 text-[10px] leading-snug">
                <div className="font-semibold text-[#E8E9ED] truncate">
                  {cardOwnerRider.name} {t.riderCard}
                </div>
                <div className="mt-0.5 text-[9px] text-[#9299A6]">
                  {t.originalRarity}: {preview.originalRarity ?? 'TBD'}
                </div>
                <div
                  className="mt-1 inline-flex items-center gap-1 text-[9px] text-[#D4B477] tabular-nums"
                  title={
                    ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID]
                      ? `${ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID].name} — ${ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID].description}`
                      : undefined
                  }
                >
                  <ProgressionItemIcon
                    itemId={UNIVERSAL_RIDER_CARD_ID}
                    className="h-4 w-4 shrink-0"
                    alt={t.universalCard}
                    showTooltip
                  />
                  <span>
                    {t.universalCard}: {formatNumber(sub.ownedUniversalCards)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Star Transition, Stats, Costs, Awakening & Actions */}
          <div className="ru-right">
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

            {/* Star Transition Bar */}
            <div className="ru-tier-bar">
              <div className="flex items-center gap-2">
                <span className="font-pixel text-[10px] text-[#E8E9ED] tabular-nums">
                  {preview.currentStar}★
                </span>
                {preview.targetStar !== null ? (
                  <>
                    <span className="font-pixel text-[10px] text-[#D4B477]" aria-hidden="true">
                      →
                    </span>
                    <span className="font-pixel text-[10px] text-[#D4B477] tabular-nums">
                      {preview.targetStar}★
                    </span>
                  </>
                ) : (
                  <span className="font-pixel text-[9px] text-[#D4B477]">
                    {preview.status === 'UNAVAILABLE_SECRET'
                      ? t.starEnhancementUnavailable
                      : preview.status === 'MAX_STAR'
                        ? t.maxStarLevel
                        : t.notOwned}
                  </span>
                )}
              </div>

              {preview.targetStar !== null && (
                <span className="text-[10px] font-semibold text-[#22C55E] tabular-nums">
                  +{STAR_ENHANCEMENT_CONFIG.statBonusPercentPerStar}% HP/ATK/DEF
                </span>
              )}
            </div>

            {/* Terminal States */}
            {(preview.status === 'MAX_STAR' || preview.status === 'UNAVAILABLE_SECRET') && (
              <div className="ru-terminal-box">
                <div className="font-pixel text-[10px] text-[#D4B477]">
                  {preview.status === 'UNAVAILABLE_SECRET'
                    ? t.starEnhancementUnavailable
                    : t.maxStarLevel}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#9299A6]">
                  {preview.status === 'UNAVAILABLE_SECRET'
                    ? 'SECRET Riders cannot use standard Star Enhancement in V1.0.'
                    : 'Maximum Star Level (5★) reached. Additive Star stat bonus is at full +15%.'}
                </p>
                {preview.currentStarBonusPercent > 0 && (
                  <div className="mt-2 border-t border-[#303642] pt-2 text-[10px] text-[#22C55E] tabular-nums">
                    {t.starBonusLabel}: +{preview.currentStarBonusPercent}% HP / ATK / DEF
                    {preview.currentRarityBonusPercent > 0 && (
                      <span className="ml-2 text-[#9299A6]">
                        ({t.rarityBonusLabel} +{preview.currentRarityBonusPercent}% · Total +{preview.currentTotalBonusPercent}%)
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Unowned / Unassigned */}
            {(preview.status === 'UNOWNED' || preview.status === 'UNASSIGNED') && (
              <div className="ru-feedback ru-feedback-error">
                {preview.status === 'UNOWNED'
                  ? t.progressionUnowned
                  : preview.errors[0] ?? 'Star Enhancement unavailable.'}
              </div>
            )}

            {/* Upgradeable / Blocked Breakdown */}
            {preview.targetStar !== null && (
              <>
                {/* Stat Preview (HP / ATK / DEF only; SPD untouched) */}
                <div className="ru-section-box">
                  <div className="ru-section-title">
                    <span>{t.characterStats}</span>
                    <span className="text-[#9299A6] tabular-nums">
                      {t.starBonusLabel}: +{preview.currentStarBonusPercent}% → +{preview.projectedStarBonusPercent}%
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
                  <div className="mt-1.5 border-t border-[#303642]/70 pt-1 text-[9px] text-[#9299A6] tabular-nums">
                    {t.rarityBonusLabel} +{preview.currentRarityBonusPercent}% + {t.starBonusLabel} +{preview.projectedStarBonusPercent}% = +{preview.projectedTotalBonusPercent}% (additive)
                  </div>
                </div>

                {/* Next Awakening Tier Callout */}
                {preview.nextAwakeningTier && (
                  <div className="ru-section-box">
                    <div className="ru-section-title">
                      <span>{preview.nextAwakeningTier.displayName}</span>
                      <span className="text-[#D4B477] tabular-nums">
                        {preview.nextAwakeningTier.requiredStar}★
                      </span>
                    </div>
                    <div className="text-[10px] text-[#9299A6]">
                      {AWAKENING_PENDING_LABEL}
                    </div>
                  </div>
                )}

                {/* Cost & Universal Substitution Requirements */}
                <div className="ru-section-box">
                  <div className="ru-section-title">
                    <span>{t.requirements}</span>
                    <span className="text-[#22C55E] tabular-nums">
                      {t.successRate}: {preview.successRatePercent}%
                    </span>
                  </div>

                  <div className="ru-req-list">
                    <div
                      className="ru-req-row"
                      title={
                        preview.cardItemId && ITEM_BY_ID[preview.cardItemId]
                          ? `${ITEM_BY_ID[preview.cardItemId].name} — ${ITEM_BY_ID[preview.cardItemId].description}`
                          : undefined
                      }
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[#E8E9ED]">
                        {preview.cardItemId && (
                          <ProgressionItemIcon
                            itemId={preview.cardItemId}
                            className="h-5 w-5 shrink-0"
                            alt={`${cardOwnerRider.name} ${t.riderCard}`}
                            showTooltip
                          />
                        )}
                        <span className="truncate">
                          {cardOwnerRider.name} {t.riderCard}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 font-semibold tabular-nums ${
                          sub.ownedSpecificCards >= sub.requiredCards
                            ? 'text-[#22C55E]'
                            : 'text-[#D4B477]'
                        }`}
                      >
                        {formatNumber(sub.ownedSpecificCards)} / {formatNumber(sub.requiredCards)}
                      </span>
                    </div>

                    {sub.usesUniversalSubstitution && (
                      <div
                        className="ru-req-row"
                        title={
                          ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID]
                            ? `${ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID].name} — ${ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID].description}`
                            : undefined
                        }
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-[#D4B477]">
                          <ProgressionItemIcon
                            itemId={UNIVERSAL_RIDER_CARD_ID}
                            className="h-6 w-6 shrink-0"
                            alt={t.universalCard}
                            showTooltip
                          />
                          <span className="truncate">
                            {t.universalCard} (5:1)
                          </span>
                        </span>
                        <span
                          className={`shrink-0 font-semibold tabular-nums ${
                            sub.meetsCardRequirement ? 'text-[#22C55E]' : 'text-[#EF4444]'
                          }`}
                        >
                          {formatNumber(sub.ownedUniversalCards)} / {formatNumber(sub.universalCardsRequired)}
                        </span>
                      </div>
                    )}

                    <div
                      className="ru-req-row"
                      title={
                        ITEM_BY_ID['gold']
                          ? `${ITEM_BY_ID['gold'].name} — ${ITEM_BY_ID['gold'].description}`
                          : undefined
                      }
                    >
                      <span className="inline-flex items-center gap-1.5 text-[#E8E9ED]">
                        <ProgressionItemIcon
                          itemId="gold"
                          className="h-5 w-5 shrink-0"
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
                        {formatNumber(preview.availableGold)} / {formatNumber(preview.requiredGold)}
                      </span>
                    </div>
                  </div>

                  {(!sub.meetsCardRequirement || !preview.meetsGold) && (
                    <div className="mt-2 border-t border-[#303642] pt-1.5 text-[10px] text-[#EF4444] tabular-nums">
                      {!sub.meetsCardRequirement && (
                        <div>
                          {t.insufficientMaterials}: -{formatNumber(sub.missingSpecificCards)} {t.riderCard} (or -{formatNumber(sub.universalCardsShortfall)} {t.universalCard})
                        </div>
                      )}
                      {!preview.meetsGold && (
                        <div>
                          {t.missingGold}: -{formatNumber(preview.missingGold)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Shared Awakening 5-Tier Overview */}
            <div className="ru-section-box">
              <div className="ru-section-title">
                <span>{t.awakeningHeader}</span>
                <span className="text-[#9299A6]">V1.0</span>
              </div>
              <AwakeningProgressionList
                tiers={preview.awakeningTiers}
                pendingLabel={AWAKENING_PENDING_LABEL}
              />
            </div>

            {/* Action buttons (Two-step confirmation with explicit Universal Card warning) */}
            {preview.targetStar !== null ? (
              <div className="ru-actions">
                {confirming ? (
                  <div className="ru-confirm-panel">
                    <div className="flex flex-wrap items-center gap-1 text-[10px] leading-snug text-[#E8E9ED] tabular-nums">
                      <span>Consume</span>
                      {preview.cardItemId && (
                        <ProgressionItemIcon
                          itemId={preview.cardItemId}
                          className="h-4 w-4 shrink-0"
                          alt={`${cardOwnerRider.name} ${t.riderCard}`}
                          showTooltip
                        />
                      )}
                      <strong className="text-[#D4B477]">{formatNumber(sub.specificCardsUsed)}</strong>
                      <span>{cardOwnerRider.name} {t.riderCard}</span>
                      {sub.usesUniversalSubstitution && (
                        <>
                          <span>+</span>
                          <ProgressionItemIcon
                            itemId={UNIVERSAL_RIDER_CARD_ID}
                            className="h-5 w-5 shrink-0"
                            alt={t.universalCard}
                            showTooltip
                          />
                          <strong className="text-[#D4B477]">
                            {formatNumber(sub.universalCardsRequired)}
                          </strong>
                          <span>{t.universalCard}</span>
                        </>
                      )}
                      <span>&amp;</span>
                      <ProgressionItemIcon
                        itemId="gold"
                        className="h-4 w-4 shrink-0"
                        alt={t.goldLabel}
                        showTooltip
                      />
                      <strong className="text-[#D4B477]">{formatNumber(preview.requiredGold)}</strong>
                      <span>
                        Gold to enhance {preview.currentStar}★ → {preview.targetStar}★?
                      </span>
                    </div>

                    {sub.usesUniversalSubstitution && (
                      <div className="mt-1.5 border border-[#D4B477]/70 bg-[#181C24] px-2 py-1 text-[9px] font-semibold text-[#D4B477]">
                        {t.universalWarning}
                      </div>
                    )}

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
                        onClick={handleConfirmEnhance}
                        className="ru-btn ru-btn-gold"
                      >
                        {t.confirmEnhance}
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
                    {t.enhanceStar}
                  </button>
                )}
              </div>
            ) : (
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
