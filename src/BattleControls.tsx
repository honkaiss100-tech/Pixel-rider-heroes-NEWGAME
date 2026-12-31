/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ATTRIBUTES,
  RIDER_BY_ID,
  RIDER_FORMS,
  getRiderBaseForm,
  resolveEffectiveFormTraits,
} from './riderDatabase';
import type { RiderDefinition } from './riderDatabase';
import {
  SKILL_EFFECT_LABELS,
  SKILL_TARGET_LABELS,
  STATUS_EFFECT_BY_ID,
} from './skillDatabase';
import type {
  SkillDefinition,
  SkillReservationEntry,
  TeamFormationSlot,
} from './skillDatabase';
import { SkillIcon, StatusIcon } from './SkillIcon';
import { PremiumPixelHPBar } from './PremiumPixelHPBar';
import {
  SKILL_DESCRIPTION_TH,
  SKILL_EFFECT_LABELS_TH,
  SKILL_SLOT_LABELS_TH,
  SKILL_TARGET_LABELS_TH,
  UI_STRINGS,
  useLanguage,
} from './i18n';
import {
  BATTLE_LAYER_Z_INDEX,
  FULL_ART_PORTRAIT_FOCUS,
} from './battleData';
import type {
  BattleSkillVisualState,
  BattleSpeedMode,
} from './battleData';
import { getUnitCurrentHp, getUnitCurrentShield, getUnitMaxHp } from './combatState';
import type { CombatUnit } from './combatState';
import type {
  BattleHudSnapshot,
  BattleStateHudLabel,
  LiveSkillSlotHudSnapshot,
  ReservationWaitingReason,
} from './combat/skills';

const LONG_PRESS_MS = 450;

function formatWaitingShortLabel(
  reason: ReservationWaitingReason,
  displayCooldownSeconds: number,
  isReady: boolean
): string {
  if (isReady) return 'READY';
  if (reason === 'ON_COOLDOWN' && displayCooldownSeconds > 0) {
    return `CD ${displayCooldownSeconds}s`;
  }
  switch (reason) {
    case 'WAITING_FOR_FIFO_ORDER':
      return 'FIFO';
    case 'WAITING_FOR_ACTION_LOCK':
      return 'LOCK';
    case 'WAITING_FOR_COUNTERATTACK':
      return 'CTR';
    case 'WAITING_FOR_TURN':
      return 'WAIT';
    case 'CASTER_RESTRICTED':
      return 'CC';
    case 'CASTER_SILENCED':
      return 'SIL';
    case 'BATTLE_PAUSED':
      return 'PAUSE';
    case 'NO_VALID_TARGET':
      return 'NO TGT';
    default:
      return displayCooldownSeconds > 0 ? `CD ${displayCooldownSeconds}s` : 'WAIT';
  }
}

// =============================================================================
// TOP HUD — MINIMAL FLOATING BAR
// =============================================================================

export interface BattleTopHUDProps {
  stageCode: string;
  stageName: string;
  waveCurrent: number;
  waveTotal: number;
  battleStateLabel?: BattleStateHudLabel;
  activeActionLabel?: string | null;
  livingCounts?: {
    alliesAlive: number;
    alliesTotal: number;
    enemiesAlive: number;
    enemiesTotal: number;
  };
  onPause: () => void;
}

export const BattleTopHUD = memo(function BattleTopHUD({
  stageCode,
  stageName,
  waveCurrent,
  waveTotal,
  battleStateLabel,
  activeActionLabel,
  livingCounts,
  onPause,
}: BattleTopHUDProps) {
  return (
    <header
      className="battle-top-hud"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud }}
      aria-label="Battle information"
    >
      {/* Top-left: Stage code & small location subtitle */}
      <div className="battle-top-left">
        <div className="flex items-center gap-2">
          <div className="font-pixel battle-stage-code">{stageCode}</div>
          {battleStateLabel && (
            <span
              className={`font-pixel battle-state-pill is-${battleStateLabel.toLowerCase()}`}
              data-battle-state-label={battleStateLabel}
            >
              {battleStateLabel}
            </span>
          )}
        </div>
        <div className="battle-stage-name">{stageName}</div>
      </div>

      {/* Top-center: Wave counter & concise live unit / active action identity */}
      <div className="battle-top-center" aria-live="off">
        <div className="flex items-center justify-center gap-2.5">
          <span className="font-pixel battle-wave-text">
            WAVE {waveCurrent}/{waveTotal}
          </span>
          {livingCounts && (
            <span className="battle-living-counts tabular-nums" aria-label="Living units">
              <span className="text-[#E8E9ED]">{livingCounts.alliesAlive}/{livingCounts.alliesTotal}</span>
              <span className="text-[#6B7280]">vs</span>
              <span className="text-[#EF9A9A]">{livingCounts.enemiesAlive}/{livingCounts.enemiesTotal}</span>
            </span>
          )}
        </div>
        {activeActionLabel && (
          <div className="battle-active-action-label truncate" data-active-action-label>
            {activeActionLabel}
          </div>
        )}
      </div>

      {/* Top-right: Minimal pause button */}
      <div className="battle-top-right">
        <button
          type="button"
          onClick={onPause}
          aria-label="Pause battle preview"
          title="Pause"
          className="battle-pause-btn"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-4 w-4"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            <rect x="4" y="3" width="3" height="10" fill="currentColor" />
            <rect x="9" y="3" width="3" height="10" fill="currentColor" />
          </svg>
        </button>
      </div>
    </header>
  );
});

// =============================================================================
// BOTTOM-LEFT UTILITY CONTROLS (AUTO ON/OFF & SPEED x1/x2 — UI STATE ONLY)
// =============================================================================

export interface AutoBattleControlProps {
  enabled: boolean;
  onToggle: () => void;
}

export const AutoBattleControl = memo(function AutoBattleControl({
  enabled,
  onToggle,
}: BattleControlToggleCompat) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      aria-label={`Auto battle ${enabled ? 'ON' : 'OFF'} (Basic Attacks are always automatic)`}
      title="AUTO controls future special-skill selection. Basic Attacks are always automatic."
      className={`battle-util-btn ${enabled ? 'battle-util-btn-active' : ''}`}
    >
      <span className="battle-util-dot" aria-hidden="true" />
      <span className="font-pixel battle-util-label">
        AUTO {enabled ? 'ON' : 'OFF'}
      </span>
    </button>
  );
});

interface BattleControlToggleCompat {
  enabled: boolean;
  onToggle: () => void;
}

export interface BattleSpeedControlProps {
  speed: BattleSpeedMode;
  onToggle: () => void;
  /** R9: True when Quick cinematic profile is selected (shows 1.25× limiter note for ×2). */
  quickModeActive?: boolean;
}

export const BattleSpeedControl = memo(function BattleSpeedControl({
  speed,
  onToggle,
  quickModeActive = false,
}: BattleSpeedControlProps) {
  const isLimited = quickModeActive && speed === 2;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={
        isLimited
          ? 'Battle speed x2 (Quick Mode 1.25x cinematic limiter)'
          : `Battle speed x${speed}`
      }
      title={
        quickModeActive
          ? 'Battle speed (×1 / ×2). Quick Mode caps ×2 cinematics at 1.25× to preserve readability.'
          : 'Toggle simulation speed (×1 / ×2)'
      }
      data-speed-limited={isLimited ? 'true' : 'false'}
      className={`battle-util-btn battle-speed-btn ${speed === 2 ? 'battle-util-btn-active' : ''}`}
    >
      <span className="font-pixel battle-util-label tabular-nums">
        {isLimited ? '×2·1.25' : `×${speed}`}
      </span>
    </button>
  );
});

export interface PlaybackModeControlProps {
  mode: 'normal' | 'quick';
  onToggle: () => void;
}

export const PlaybackModeControl = memo(function PlaybackModeControl({
  mode,
  onToggle,
}: PlaybackModeControlProps) {
  const isQuick = mode === 'quick';
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isQuick}
      aria-label={`Animation playback ${isQuick ? 'Quick' : 'Normal'} mode`}
      title={
        isQuick
          ? 'Quick Mode active: condensed cinematics with 1.25× speed limiter when ×2 is enabled.'
          : 'Normal Mode active: full cinematic sequences at ×1 or ×2.'
      }
      data-playback-mode={mode}
      className={`battle-util-btn ${isQuick ? 'battle-util-btn-active' : ''}`}
    >
      <span className="font-pixel battle-util-label">
        {isQuick ? 'QUICK' : 'NORMAL'}
      </span>
    </button>
  );
});

// =============================================================================
// NON-CHIBI FULL ART PORTRAIT (HEAD-TO-CHEST NON-DESTRUCTIVE CROP)
// =============================================================================

export interface BattleCharacterPortraitProps {
  rider: RiderDefinition;
  accentColor: string;
  fullArtOverride?: string | null;
  isDefeated?: boolean;
}

/**
 * Renders the Non-Chibi Full Art head-to-chest portrait inside the Battle
 * Control unit using non-destructive CSS object-cover cropping.
 * Strictly NEVER renders Battle Chibi sprites here.
 */
export const BattleCharacterPortrait = memo(function BattleCharacterPortrait({
  rider,
  accentColor,
  fullArtOverride = null,
  isDefeated = false,
}: BattleCharacterPortraitProps) {
  const [failed, setFailed] = useState(false);
  const fullArtSrc = fullArtOverride ?? rider.assets.fullArt;
  const focus = FULL_ART_PORTRAIT_FOCUS[rider.id] ?? '50% 8%';

  useEffect(() => {
    setFailed(false);
  }, [fullArtSrc]);

  return (
    <div
      className={`battle-portrait-frame ${
        isDefeated ? 'battle-portrait-defeated' : ''
      }`}
      style={{ borderTopColor: isDefeated ? '#303642' : accentColor }}
    >
      {fullArtSrc && !failed ? (
        <img
          src={fullArtSrc}
          alt={rider.name}
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="battle-portrait-img"
          style={{ objectPosition: focus }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[#12151B] px-1 text-center">
          <span className="font-pixel text-[7px] text-[#9299A6]">
            {rider.name.toUpperCase()}
          </span>
        </div>
      )}
    </div>
  );
});

// =============================================================================
// COMPACT SKILL BUTTON (ACTIVE 'A' / ULTIMATE 'U' ONLY)
// =============================================================================

export interface BattleSkillButtonProps {
  teamSlotId: string;
  battleUnitId?: string;
  riderName: string;
  slotBadge: 'A' | 'U';
  skill: SkillDefinition | null;
  accentColor: string;
  visualState: BattleSkillVisualState;
  reservationOrder: number | null;
  /** Authoritative ceiling-rounded cooldown seconds remaining (0 when ready). */
  cooldownSeconds?: number;
  /** Authoritative normalized cooldown progress in [0, 1] (0 = fresh CD, 1 = ready). */
  cooldownProgress?: number;
  /** Independent authoritative flags from selectUnitLiveSkillHudSnapshot. */
  isExecuting?: boolean;
  isWaiting?: boolean;
  waitingReason?: ReservationWaitingReason;
  canToggleReserve?: boolean;
  onToggleReserve: (skill: SkillDefinition) => void;
  onInspect: (skill: SkillDefinition) => void;
}

export const BattleSkillButton = memo(function BattleSkillButton({
  teamSlotId,
  battleUnitId,
  riderName,
  slotBadge,
  skill,
  accentColor,
  visualState,
  reservationOrder,
  cooldownSeconds = 0,
  cooldownProgress = 1,
  isExecuting = false,
  isWaiting = false,
  waitingReason = null,
  canToggleReserve,
  onToggleReserve,
  onInspect,
}: BattleSkillButtonProps) {
  const longPressRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const clearLongPress = useCallback(() => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLongPress();
    };
  }, [clearLongPress]);

  const isUnavailable = !skill || visualState === 'unavailable';
  const isReserved = reservationOrder !== null || visualState === 'reserved';
  const isCooldown = cooldownSeconds > 0;
  const isSelected = visualState === 'selected';
  const isTapDisabled =
    isUnavailable ||
    isExecuting ||
    (typeof canToggleReserve === 'boolean'
      ? !canToggleReserve
      : visualState === 'disabled');

  const clampedProgress = Math.min(1, Math.max(0, cooldownProgress));
  const remainingPct = Math.round((1 - clampedProgress) * 100);

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!skill || event.button === 2) return;
    clearLongPress();
    suppressClickRef.current = false;
    longPressRef.current = window.setTimeout(() => {
      suppressClickRef.current = true;
      onInspect(skill);
      longPressRef.current = null;
    }, LONG_PRESS_MS);
  };

  const handleClick = () => {
    if (!skill) return;
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (isTapDisabled) return;
    onToggleReserve(skill);
  };

  const borderColor = isExecuting
    ? '#F5E6B8'
    : isReserved
      ? '#D4B477'
      : isSelected
        ? '#E8E9ED'
        : isUnavailable || (isTapDisabled && !isCooldown)
          ? '#303642'
          : isCooldown
            ? '#525A6B'
            : slotBadge === 'U'
              ? '#D4B477'
              : accentColor;

  const waitingBadgeText =
    !isExecuting && !isCooldown && isWaiting && waitingReason
      ? formatWaitingShortLabel(waitingReason, cooldownSeconds, false)
      : null;

  const stateTag = isExecuting
    ? 'EXECUTING'
    : isUnavailable || (isTapDisabled && !isCooldown && !isReserved)
      ? 'DISABLED'
      : isCooldown && isReserved
        ? 'COOLDOWN_RESERVED'
        : isCooldown
          ? 'COOLDOWN'
          : isReserved
            ? 'RESERVED'
            : isWaiting
              ? 'WAITING'
              : 'READY';

  return (
    <div
      className="battle-skill-wrap"
      data-skill-slot={`${teamSlotId}-${slotBadge}`}
      data-battle-unit-id={battleUnitId ?? undefined}
      data-skill-id={skill?.skillId ?? undefined}
    >
      <button
        type="button"
        disabled={isTapDisabled}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerUp={clearLongPress}
        onPointerLeave={clearLongPress}
        onPointerCancel={clearLongPress}
        onContextMenu={(e) => {
          if (!skill) return;
          e.preventDefault();
          suppressClickRef.current = true;
          clearLongPress();
          onInspect(skill);
        }}
        aria-pressed={isReserved}
        aria-label={
          skill
            ? `${riderName} ${slotBadge === 'A' ? 'Active' : 'Ultimate'} Skill: ${skill.skillName}${
                isExecuting ? ', Executing' : ''
              }${reservationOrder !== null ? `, Reserved ${reservationOrder}` : ''}${
                isCooldown ? `, Cooldown ${cooldownSeconds}s` : ''
              }${waitingBadgeText ? `, ${waitingBadgeText}` : ''}`
            : `${riderName} ${slotBadge === 'A' ? 'Active' : 'Ultimate'} Skill unavailable`
        }
        title={
          skill
            ? `${skill.skillName} (${slotBadge === 'A' ? 'Active' : 'Ultimate'})${
                isExecuting
                  ? ' — Executing'
                  : isCooldown
                    ? ` — Cooldown ${cooldownSeconds}s · Tap to ${isReserved ? 'cancel reservation' : 'reserve'}`
                    : isReserved
                      ? ` — Reserved #${reservationOrder} · Tap to cancel`
                      : ' — Tap to reserve'
              } · Hold / Right-click for details`
            : 'Skill unavailable'
        }
        data-visual-state={stateTag}
        data-on-cooldown={isCooldown ? 'true' : 'false'}
        data-reserved={isReserved ? 'true' : 'false'}
        data-executing={isExecuting ? 'true' : 'false'}
        style={{ borderColor }}
        className={`battle-skill-btn ${isExecuting ? 'battle-skill-executing' : ''} ${
          isReserved ? 'battle-skill-reserved' : ''
        } ${isCooldown && isReserved ? 'battle-skill-cooldown-reserved' : ''} ${
          isSelected ? 'battle-skill-selected' : ''
        } ${isTapDisabled && !isExecuting ? 'battle-skill-disabled' : ''} ${
          isCooldown && !isTapDisabled ? 'battle-skill-cooldown-reservable' : ''
        }`}
      >
        <SkillIcon
          skillId={skill?.skillId}
          skillType={slotBadge === 'U' ? 'ULTIMATE_SKILL' : 'ACTIVE_SKILL'}
          iconAsset={skill?.iconAsset}
          accentColor={isUnavailable ? '#4A5262' : slotBadge === 'U' ? '#D4B477' : accentColor}
          alt={skill?.skillName ?? `${slotBadge === 'A' ? 'Active' : 'Ultimate'} Skill`}
          className="h-full w-full"
        />

        {/* Compact A / U marker */}
        <span
          className={`battle-skill-tag ${
            slotBadge === 'U' ? 'text-[#D4B477]' : 'text-[#E8E9ED]'
          }`}
          aria-hidden="true"
        >
          {slotBadge}
        </span>

        {/* Authoritative cooldown overlay + pixel progress sweep (independent of reservation badge) */}
        {isCooldown && !isExecuting && (
          <span className="battle-skill-cooldown-overlay" aria-hidden="true">
            <span
              className="battle-skill-cd-fill"
              style={{ height: `${remainingPct}%` }}
            />
            <span className="battle-skill-cd-num font-pixel tabular-nums">
              {cooldownSeconds}
            </span>
          </span>
        )}

        {/* Active executing marker (never cancellable through pending controls) */}
        {isExecuting && (
          <span className="battle-skill-exec-badge font-pixel" aria-hidden="true">
            ACT
          </span>
        )}

        {/* Subtle waiting status badge when not on cooldown or executing */}
        {waitingBadgeText && waitingBadgeText !== 'WAIT' && waitingBadgeText !== 'PAUSE' && (
          <span className="battle-skill-wait-badge font-pixel" aria-hidden="true">
            {waitingBadgeText}
          </span>
        )}

        {/* Gold reservation sequence badge (1 / 2 / 3) — visible even while on cooldown */}
        {reservationOrder !== null && !isExecuting && (
          <span className="battle-reserve-badge" aria-hidden="true">
            {reservationOrder}
          </span>
        )}
      </button>

      {/* Subtle inspect button (never triggers reservation) */}
      {skill && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onInspect(skill);
          }}
          aria-label={`Inspect ${skill.skillName}`}
          title={`Details: ${skill.skillName}`}
          className="battle-skill-info-btn"
        >
          i
        </button>
      )}
    </div>
  );
});

// =============================================================================
// BOTTOM-RIGHT 7K BATTLE CONTROL + SKILL RESERVATION CONTROLLER
// =============================================================================

export interface BattleControlProps {
  teamSlots: readonly TeamFormationSlot[];
  /** Authoritative player Combat Units from CombatSession. */
  playerUnits?: readonly CombatUnit[];
  /** Authoritative combined HUD snapshot from selectBattleHudSnapshot. */
  battleHud: BattleHudSnapshot;
  reservations: readonly SkillReservationEntry[];
  maxReservations: number;
  selectedSkillKey: string | null;
  notice: string | null;
  onToggleReserve: (
    teamSlotId: string,
    battleUnitId: string,
    riderId: string,
    skill: SkillDefinition
  ) => void;
  onCancelReservation: (
    teamSlotId: string,
    skillId: string,
    reservationOrder: number
  ) => void;
  onResetReservations: () => void;
  onInspectSkill: (skill: SkillDefinition) => void;
  /** When true (victory/defeat/draw/opening), disables skill reservation controls. */
  isBattleFinished?: boolean;
}

/**
 * Compact 7K-inspired bottom-right floating Battle Control + Live 3-Slot FIFO Action Queue:
 *  - Driven strictly by authoritative CombatSession selectors (no demo HP or mock timers)
 *  - Only deployed members rendered, anchored bottom-right (1..3 Riders)
 *  - Each unit: Non-Chibi Full Art portrait + stacked A (upper) / U (lower) + live HP bar
 *  - Eligible skills may be reserved while on cooldown (displays both CD and queue badge)
 */
export const BattleControl = memo(function BattleControl({
  teamSlots,
  playerUnits,
  battleHud,
  reservations,
  maxReservations,
  selectedSkillKey,
  notice,
  onToggleReserve,
  onCancelReservation,
  onResetReservations,
  onInspectSkill,
  isBattleFinished = false,
}: BattleControlProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const isInteractive = battleHud.isInteractionEnabled && !isBattleFinished;
  const queueItems = battleHud.queue.items;
  const slotIndices = Array.from({ length: Math.min(3, Math.max(1, maxReservations)) }, (_, i) => i);

  return (
    <section
      className="battle-control-dock"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud }}
      aria-label="Battle control and live skill reservation queue"
      data-interaction-enabled={isInteractive ? 'true' : 'false'}
    >
      {/* Compact authoritative 3-slot FIFO Action Queue strip */}
      <div
        className="battle-control-bar"
        aria-label={`Skill reservation queue (${reservations.length} of ${maxReservations})`}
      >
        <div className="battle-live-queue" role="list" aria-label="Pending skill reservations">
          {slotIndices.map((idx) => {
            const item = queueItems[idx] ?? null;
            if (!item) {
              return (
                <div
                  key={`empty_${idx}`}
                  className="battle-queue-slot is-empty"
                  role="listitem"
                  aria-label={`Queue slot ${idx + 1} empty`}
                >
                  <span className="battle-queue-pos font-pixel">{idx + 1}</span>
                  <span className="battle-queue-empty-label">—</span>
                </div>
              );
            }
            const unit = item.battleUnitId
              ? playerUnits?.find((u) => u.battleUnitId === item.battleUnitId) ?? null
              : null;
            const rider = RIDER_BY_ID[item.entry.riderId];
            const casterShort = (unit?.displayName ?? rider?.name ?? item.entry.teamSlotId)
              .replace(/^Kamen Rider\s+/i, '');
            const skillDef =
              unit && item.skillSlot
                ? unit.resolvedSkillData?.[item.skillSlot]?.originalSkill ??
                  unit.skills[item.skillSlot].definition
                : null;
            const statusText = formatWaitingShortLabel(
              item.waitingReason,
              item.displayCooldownSeconds,
              item.isReady
            );
            const isSlotReady = item.isReady;

            return (
              <div
                key={`${item.entry.teamSlotId}_${item.entry.skillId}_${item.reservationOrder}`}
                className={`battle-queue-slot ${isSlotReady ? 'is-ready' : 'is-waiting'}`}
                role="listitem"
                data-queue-position={item.reservationOrder}
                data-queue-skill-id={item.entry.skillId}
                title={`${item.reservationOrder}. ${casterShort} — ${item.skillName ?? item.entry.skillId} (${item.waitingMessage ?? statusText})`}
              >
                <span className="battle-queue-pos font-pixel">{item.reservationOrder}</span>
                <div className="battle-queue-icon">
                  <SkillIcon
                    skillId={item.entry.skillId}
                    skillType={skillDef?.skillType ?? (item.skillSlot === 'ultimateSkill' ? 'ULTIMATE_SKILL' : 'ACTIVE_SKILL')}
                    iconAsset={skillDef?.iconAsset}
                    accentColor={item.skillSlot === 'ultimateSkill' ? '#D4B477' : '#E8E9ED'}
                    alt={item.skillName ?? item.entry.skillId}
                    className="h-full w-full"
                  />
                </div>
                <div className="battle-queue-meta">
                  <span className="battle-queue-skill truncate">
                    {item.skillName ?? casterShort}
                  </span>
                  <span className="battle-queue-sub truncate">
                    <span className="battle-queue-caster">{casterShort}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`battle-queue-status tabular-nums ${isSlotReady ? 'text-[#D4B477]' : 'text-[#9299A6]'}`}>
                      {statusText}
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!isInteractive}
                  onClick={() =>
                    onCancelReservation(
                      item.entry.teamSlotId,
                      item.entry.skillId,
                      item.reservationOrder
                    )
                  }
                  aria-label={`Cancel reservation ${item.reservationOrder}: ${item.skillName ?? item.entry.skillId}`}
                  title="Cancel pending reservation"
                  className="battle-queue-cancel-btn"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>

        <div className="battle-queue-actions">
          <div className="battle-reserve-status">
            {notice ? (
              <span className="battle-reserve-notice" role="status">{notice}</span>
            ) : (
              <span className="battle-reserve-count tabular-nums">
                {reservations.length}/{maxReservations}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onResetReservations}
            disabled={!isInteractive || reservations.length === 0}
            aria-label="Clear pending reserved skills"
            title="Clear pending reservations only"
            className="battle-reset-btn"
          >
            {t.reset}
          </button>
        </div>
      </div>

      {/* Deployed Rider units (1..3, anchored bottom-right) */}
      <div className="battle-control-units" role="group" aria-label="Team Rider battle skills">
        {teamSlots.slice(0, 3).map((slot) => {
          const combatUnit = playerUnits?.find((u) => u.slotId === slot.teamSlotId) ?? null;
          if (!combatUnit) return null;
          const rider = RIDER_BY_ID[combatUnit.riderId];
          if (!rider) return null;

          const activeForm =
            (combatUnit.formId
              ? RIDER_FORMS.find(
                  (f) =>
                    f.formId === combatUnit.formId &&
                    f.parentRiderId === rider.id
                )
              : undefined) ?? getRiderBaseForm(rider.id);
          const effective = activeForm
            ? resolveEffectiveFormTraits(rider, activeForm)
            : { attribute: rider.attribute, element: rider.attribute, fullArt: rider.assets.fullArt };
          const elemColor =
            ATTRIBUTES[combatUnit.attribute ?? combatUnit.element ?? effective.attribute].color;
          const isDefeated = combatUnit.lifeState === 'defeated' || combatUnit.currentHp <= 0;
          const currentHP = getUnitCurrentHp(combatUnit);
          const maxHP = getUnitMaxHp(combatUnit);

          const activeHud: LiveSkillSlotHudSnapshot | null =
            battleHud.skillStatesByUnitSlot[`${combatUnit.battleUnitId}:activeSkill`] ?? null;
          const ultimateHud: LiveSkillSlotHudSnapshot | null =
            battleHud.skillStatesByUnitSlot[`${combatUnit.battleUnitId}:ultimateSkill`] ?? null;

          const activeSkill = activeHud?.skillDef ?? combatUnit.skills.activeSkill.definition;
          const ultimateSkill = ultimateHud?.skillDef ?? combatUnit.skills.ultimateSkill.definition;

          const activeKey = activeSkill ? `${slot.teamSlotId}:${activeSkill.skillId}` : null;
          const ultimateKey = ultimateSkill ? `${slot.teamSlotId}:${ultimateSkill.skillId}` : null;

          const mapHudToVisualState = (
            snap: LiveSkillSlotHudSnapshot | null,
            skill: SkillDefinition | null,
            key: string | null
          ): BattleSkillVisualState => {
            if (!skill || !snap) return 'unavailable';
            if (snap.primaryState === 'EXECUTING') return 'executing';
            if (!isInteractive || snap.primaryState === 'DISABLED') return 'disabled';
            if (snap.primaryState === 'COOLDOWN') return 'cooldown';
            if (snap.primaryState === 'RESERVED') return 'reserved';
            if (snap.primaryState === 'WAITING') return 'waiting';
            if (key && selectedSkillKey === key) return 'selected';
            return 'ready';
          };

          return (
            <div
              key={combatUnit.battleUnitId}
              className={`battle-unit-card ${
                isDefeated ? 'battle-unit-card-defeated' : ''
              }`}
              data-control-slot={slot.teamSlotId}
              data-battle-unit-id={combatUnit.battleUnitId}
              data-life-state={isDefeated ? 'defeated' : combatUnit.lifeState}
            >
              <div className="battle-unit-top-row">
                {/* Non-Chibi Full Art Portrait + authoritative live HP bar */}
                <div className="battle-unit-portrait-col">
                  <BattleCharacterPortrait
                    rider={rider}
                    accentColor={elemColor}
                    fullArtOverride={combatUnit.assets.fullArt ?? effective.fullArt}
                    isDefeated={isDefeated}
                  />
                  <div className="battle-unit-hp-slot">
                    <PremiumPixelHPBar
                      label={combatUnit.displayName}
                      currentHP={currentHP}
                      maxHP={maxHP}
                      shieldAmount={getUnitCurrentShield(combatUnit)}
                      displayVariant="compact"
                    />
                  </div>
                </div>

                {/* Vertically stacked Active (A) upper & Ultimate (U) lower */}
                <div className="battle-unit-skill-col">
                  <BattleSkillButton
                    teamSlotId={slot.teamSlotId}
                    battleUnitId={combatUnit.battleUnitId}
                    riderName={combatUnit.displayName}
                    slotBadge="A"
                    skill={activeSkill}
                    accentColor={elemColor}
                    visualState={mapHudToVisualState(activeHud, activeSkill, activeKey)}
                    reservationOrder={activeHud?.reservationOrder ?? null}
                    cooldownSeconds={activeHud?.displayCooldownSeconds ?? 0}
                    cooldownProgress={activeHud?.cooldownProgress ?? 1}
                    isExecuting={activeHud?.isExecuting ?? false}
                    isWaiting={activeHud?.isWaiting ?? false}
                    waitingReason={activeHud?.waitingReason ?? null}
                    canToggleReserve={isInteractive && (activeHud?.canToggleReserve ?? false)}
                    onToggleReserve={(skill) =>
                      onToggleReserve(slot.teamSlotId, combatUnit.battleUnitId, rider.id, skill)
                    }
                    onInspect={onInspectSkill}
                  />
                  <BattleSkillButton
                    teamSlotId={slot.teamSlotId}
                    battleUnitId={combatUnit.battleUnitId}
                    riderName={combatUnit.displayName}
                    slotBadge="U"
                    skill={ultimateSkill}
                    accentColor="#D4B477"
                    visualState={mapHudToVisualState(ultimateHud, ultimateSkill, ultimateKey)}
                    reservationOrder={ultimateHud?.reservationOrder ?? null}
                    cooldownSeconds={ultimateHud?.displayCooldownSeconds ?? 0}
                    cooldownProgress={ultimateHud?.cooldownProgress ?? 1}
                    isExecuting={ultimateHud?.isExecuting ?? false}
                    isWaiting={ultimateHud?.isWaiting ?? false}
                    waitingReason={ultimateHud?.waitingReason ?? null}
                    canToggleReserve={isInteractive && (ultimateHud?.canToggleReserve ?? false)}
                    onToggleReserve={(skill) =>
                      onToggleReserve(slot.teamSlotId, combatUnit.battleUnitId, rider.id, skill)
                    }
                    onInspect={onInspectSkill}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});

// =============================================================================
// SKILL INFORMATION OVERLAY (STRICTLY FROM skillDatabase.ts)
// =============================================================================

export interface SkillInformationOverlayProps {
  skill: SkillDefinition;
  onClose: () => void;
}

export function SkillInformationOverlay({
  skill,
  onClose,
}: SkillInformationOverlayProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const rider = RIDER_BY_ID[skill.riderId];
  const accentColor =
    skill.skillType === 'ULTIMATE_SKILL'
      ? '#D4B477'
      : rider
        ? ATTRIBUTES[rider.attribute].color
        : '#D4B477';

  return (
    <div
      className="battle-modal-backdrop"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.overlayModal }}
      role="dialog"
      aria-modal="true"
      aria-label={`${skill.skillName} details`}
      onClick={onClose}
    >
      <div
        className="battle-info-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#303642] pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden border-2 bg-[#0C0E12]"
              style={{ borderColor: accentColor }}
            >
              <SkillIcon
                skillId={skill.skillId}
                skillType={skill.skillType}
                iconAsset={skill.iconAsset}
                accentColor={accentColor}
                alt={skill.skillName}
                className="h-full w-full"
              />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[#E8E9ED]">
                {skill.skillName}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-[#9299A6]">
                {rider && <span className="text-[#E8E9ED]">{rider.name}</span>}
                <span style={{ color: accentColor }}>
                  {skill.skillType === 'ACTIVE_SKILL'
                    ? lang === 'th'
                      ? SKILL_SLOT_LABELS_TH.activeSkill.label
                      : 'Active Skill'
                    : lang === 'th'
                      ? SKILL_SLOT_LABELS_TH.ultimateSkill.label
                      : 'Ultimate Skill'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {lang === 'th'
                    ? SKILL_TARGET_LABELS_TH[skill.targetType]
                    : SKILL_TARGET_LABELS[skill.targetType]}
                </span>
                {typeof skill.cooldownSeconds === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      CD {skill.cooldownSeconds}
                      {t.secondsSuffix}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="battle-modal-close-btn"
          >
            {t.close}
          </button>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[#E8E9ED]/92">
          {lang === 'th' && SKILL_DESCRIPTION_TH[skill.skillId]
            ? SKILL_DESCRIPTION_TH[skill.skillId]
            : skill.description}
        </p>

        <div className="mt-3 flex flex-wrap gap-1.5 text-[10px]">
          {skill.effects.map((eff, idx) => {
            const status = eff.statusEffectId
              ? STATUS_EFFECT_BY_ID[eff.statusEffectId]
              : null;
            return (
              <div
                key={`${eff.effectType}_${idx}`}
                className="inline-flex items-center gap-1.5 border border-[#303642] bg-[#12151B] px-2 py-1 text-[#9299A6]"
              >
                {status && (
                  <StatusIcon
                    category={status.statusCategory}
                    iconAsset={status.iconAsset}
                    alt={status.statusName}
                    className="h-3.5 w-3.5"
                  />
                )}
                <span className="text-[#E8E9ED]">
                  {lang === 'th'
                    ? SKILL_EFFECT_LABELS_TH[eff.effectType]
                    : SKILL_EFFECT_LABELS[eff.effectType]}
                </span>
                {eff.scalingStat && typeof eff.scalingMultiplier === 'number' && (
                  <span className="tabular-nums">
                    {Math.round(eff.scalingMultiplier * 100)}% {eff.scalingStat}
                  </span>
                )}
                {eff.hitCount && eff.hitCount > 1 && (
                  <span className="tabular-nums">×{eff.hitCount}</span>
                )}
                {status && (
                  <span>
                    {status.statusName}
                    {typeof eff.activationProbability === 'number' &&
                      eff.activationProbability < 100 &&
                      ` (${eff.activationProbability}%)`}
                    {typeof eff.durationSeconds === 'number' &&
                      ` · ${eff.durationSeconds}${t.secondsSuffix}`}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// LIGHTWEIGHT PROTOTYPE PAUSE OVERLAY
// =============================================================================

export interface BattlePauseOverlayProps {
  stageCode: string;
  stageName: string;
  debugMode?: boolean;
  onToggleDebug?: () => void;
  onResume: () => void;
  onExit: () => void;
}

export function BattlePauseOverlay({
  stageCode,
  stageName,
  debugMode = false,
  onToggleDebug,
  onResume,
  onExit,
}: BattlePauseOverlayProps) {
  return (
    <div
      className="battle-modal-backdrop"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.overlayModal }}
      role="dialog"
      aria-modal="true"
      aria-label="Paused"
      onClick={onResume}
    >
      <div
        className="battle-pause-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="font-pixel text-xs tracking-[0.08em] text-[#D4B477]">
          PAUSED
        </div>
        <div className="mt-1.5 text-xs text-[#9299A6]">
          {stageCode} · {stageName}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="battle-modal-primary-btn"
          >
            RESUME
          </button>
          {onToggleDebug && (
            <button
              type="button"
              onClick={onToggleDebug}
              aria-pressed={debugMode}
              className="battle-modal-secondary-btn"
            >
              {debugMode ? 'DEBUG OVERLAY: ON' : 'DEBUG OVERLAY: OFF'}
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="battle-modal-secondary-btn"
          >
            EXIT BATTLE
          </button>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// PHASE 04.3.3 — LIGHTWEIGHT PREMIUM METALLIC PIXEL "BATTLE START" BANNER
// =============================================================================

export const BattleOpeningBanner = memo(function BattleOpeningBanner() {
  return (
    <div
      className="battle-opening-overlay"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud + 2 }}
      aria-live="assertive"
      data-testid="battle-start-banner"
    >
      <div className="battle-opening-frame">
        <span className="battle-opening-line" aria-hidden="true" />
        <span className="font-pixel battle-opening-text">BATTLE START</span>
        <span className="battle-opening-line" aria-hidden="true" />
      </div>
    </div>
  );
});

// =============================================================================
// PHASE 04.3.3 — MINIMAL TERMINAL OUTCOME INDICATOR (NO RESULT SCREEN / REWARDS)
// =============================================================================

export interface BattleOutcomeIndicatorProps {
  outcome: 'victory' | 'defeat' | 'draw';
  stageCode?: string;
  stageName?: string;
  durationSeconds?: number;
  actionsCount?: number;
  survivingAllies?: number;
  totalAllies?: number;
  resultNotice?: string | null;
  onRestart: () => void;
  onExit: () => void;
  onReturnToLobby?: () => void;
}

export const BattleOutcomeIndicator = memo(function BattleOutcomeIndicator({
  outcome,
  stageCode,
  stageName,
  durationSeconds,
  actionsCount,
  survivingAllies,
  totalAllies,
  resultNotice,
  onRestart,
  onExit,
  onReturnToLobby,
}: BattleOutcomeIndicatorProps) {
  const label =
    outcome === 'victory'
      ? 'VICTORY'
      : outcome === 'defeat'
        ? 'DEFEAT'
        : 'DRAW';

  return (
    <div
      className="battle-outcome-overlay"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud + 4 }}
      role="status"
      aria-live="polite"
      data-battle-outcome={outcome}
    >
      <div className={`battle-outcome-card is-${outcome}`}>
        {(stageCode || stageName) && (
          <div className="mb-1 text-[10px] font-semibold tracking-wider text-[#9299A6]">
            {[stageCode, stageName].filter(Boolean).join(' · ')}
          </div>
        )}
        <div className="font-pixel battle-outcome-title">{label}</div>

        {(typeof durationSeconds === 'number' ||
          typeof actionsCount === 'number' ||
          (typeof survivingAllies === 'number' && typeof totalAllies === 'number')) && (
          <div className="mt-2.5 flex items-center justify-center gap-3 border-y border-[#303642]/80 py-2 text-[10px] text-[#C7D5E5] tabular-nums">
            {typeof durationSeconds === 'number' && (
              <span>TIME {durationSeconds.toFixed(1)}s</span>
            )}
            {typeof actionsCount === 'number' && (
              <span>ACTIONS {actionsCount}</span>
            )}
            {typeof survivingAllies === 'number' && typeof totalAllies === 'number' && (
              <span>
                ALLIES {survivingAllies}/{totalAllies}
              </span>
            )}
          </div>
        )}

        <div className="mt-2 text-[10px] leading-snug text-[#D4B477]">
          {resultNotice ??
            (outcome === 'victory'
              ? 'Stage cleared (Gold/EXP drop table not yet configured)'
              : 'No player progress or currency was deducted.')}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onRestart}
            className="battle-modal-primary-btn px-3 py-1.5"
          >
            RETRY
          </button>
          <button
            type="button"
            onClick={onExit}
            className="battle-modal-secondary-btn px-3 py-1.5"
          >
            TEAM
          </button>
          {onReturnToLobby && (
            <button
              type="button"
              onClick={onReturnToLobby}
              className="battle-modal-secondary-btn px-3 py-1.5"
            >
              LOBBY
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
