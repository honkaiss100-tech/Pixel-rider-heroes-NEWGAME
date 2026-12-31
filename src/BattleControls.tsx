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
  OverheadStatusSlotData,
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
      return 'BUSY';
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
// BOTTOM-LEFT UTILITY CONTROLS (AUTHORITATIVE AUTO ON/OFF & SPEED x1/x2)
// =============================================================================

export interface AutoBattleControlProps {
  enabled: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

export const AutoBattleControl = memo(function AutoBattleControl({
  enabled,
  disabled = false,
  onToggle,
}: AutoBattleControlProps) {
  const mode = enabled ? 'AUTO' : 'MANUAL';
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      aria-pressed={enabled}
      aria-label={
        enabled
          ? 'Auto battle ON — Intelligent automated control active (manual reservations take priority)'
          : 'Auto battle OFF — Manual control mode (basic attacks remain automatic)'
      }
      title={
        disabled
          ? 'Auto battle unavailable after battle end'
          : enabled
            ? 'AUTO ON: Intelligent skill selection active. Manual reservations always take priority.'
            : 'AUTO OFF: Manual control mode. Reserve Active/Ultimate skills manually; Basic Attacks are automatic.'
      }
      data-control-mode={mode}
      className={`battle-util-btn battle-auto-btn ${enabled ? 'battle-util-btn-active' : ''}`}
    >
      <span className="battle-util-dot" aria-hidden="true" />
      <span className="font-pixel battle-util-label">
        AUTO {enabled ? 'ON' : 'OFF'}
      </span>
    </button>
  );
});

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
  waitingMessage?: string | null;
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
  waitingMessage = null,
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

  const lockReason = isExecuting
    ? 'EXECUTING'
    : !skill
      ? 'INVALID_SKILL'
      : isCooldown && isReserved
        ? 'RESERVED_ON_COOLDOWN'
        : isCooldown
          ? 'COOLDOWN'
          : isReserved
            ? 'RESERVED'
            : waitingReason === 'WAITING_FOR_ACTION_LOCK'
              ? 'ACTION_IN_PROGRESS'
              : waitingReason === 'WAITING_FOR_TURN' || waitingReason === 'WAITING_FOR_FIFO_ORDER'
                ? 'WAITING_TURN'
                : waitingReason === 'CASTER_RESTRICTED' || waitingReason === 'CASTER_SILENCED'
                  ? 'STATUS_RESTRICTED'
                  : waitingReason === 'NO_VALID_TARGET'
                    ? 'INVALID_TARGET'
                    : waitingReason === 'BATTLE_PAUSED'
                      ? 'PAUSED'
                      : isUnavailable || (isTapDisabled && !isCooldown && !isReserved)
                        ? 'UNAVAILABLE'
                        : 'READY';

  const stateTag = isExecuting
    ? 'EXECUTING'
    : isUnavailable || (isTapDisabled && !isCooldown && !isReserved)
      ? lockReason === 'INVALID_SKILL'
        ? 'INVALID_SKILL'
        : 'DISABLED'
      : isCooldown && isReserved
        ? 'COOLDOWN_RESERVED'
        : isCooldown
          ? 'COOLDOWN'
          : isReserved
            ? 'RESERVED'
            : waitingReason === 'WAITING_FOR_ACTION_LOCK'
              ? 'ACTION_IN_PROGRESS'
              : isWaiting
                ? 'WAITING'
                : 'READY';

  const tooltipReason = isExecuting
    ? ' — Executing'
    : isCooldown
      ? ` — Cooldown ${cooldownSeconds}s · Tap to ${isReserved ? 'cancel reservation' : 'reserve'}`
      : isReserved
        ? ` — Reserved #${reservationOrder} · Tap to cancel`
        : waitingMessage
          ? ` — ${waitingMessage}${canToggleReserve ? ' · Tap to reserve' : ''}`
          : ' — Tap to reserve';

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
            ? `${skill.skillName} (${slotBadge === 'A' ? 'Active' : 'Ultimate'})${tooltipReason} · Hold / Right-click for details`
            : 'Skill unavailable'
        }
        data-visual-state={stateTag}
        data-lock-reason={lockReason}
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
                    waitingMessage={activeHud?.waitingMessage ?? null}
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
                    waitingMessage={ultimateHud?.waitingMessage ?? null}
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
// PHASE 04.8-D — PREMIUM PIXEL BATTLE RESULT SCREEN (VICTORY / DEFEAT / DRAW / ABANDONED)
// =============================================================================

export interface BattleResultDetailsData {
  readonly totalDamageDealt: number;
  readonly totalActualHpLossDealt: number;
  readonly totalDamageTaken: number;
  readonly totalHealingPerformed: number;
  readonly totalShieldApplied: number;
  readonly totalShieldAbsorbed: number;
  readonly skillsCommitted: number;
  readonly criticalHits: number;
  readonly enemiesDefeated: number;
  readonly totalEnemies: number;
  readonly survivingAllies: number;
  readonly totalAllies: number;
  readonly perUnit: readonly {
    readonly battleUnitId: string;
    readonly displayName: string;
    readonly side: 'player' | 'enemy';
    readonly damageDealt: number;
    readonly healingPerformed: number;
    readonly shieldsApplied: number;
    readonly criticalHits: number;
    readonly skillsCommitted: number;
  }[];
}

export interface BattleResultProgressionRow {
  readonly riderId: string;
  readonly displayName: string;
  readonly previousLevel: number;
  readonly newLevel: number;
  readonly grantedExp: number;
  readonly remainingExp: number;
  readonly addedPendingBattleExp: number;
  readonly atMaxLevel: boolean;
  readonly leveledUp: boolean;
}

export interface BattleOutcomeIndicatorProps {
  outcome: 'victory' | 'defeat' | 'draw' | 'abandoned';
  stageCode?: string;
  stageName?: string;
  durationSeconds?: number;
  actionsCount?: number;
  survivingAllies?: number;
  totalAllies?: number;
  resultNotice?: string | null;
  settlementStatus?: 'PENDING' | 'PROCESSING' | 'SAVED' | 'SAVE_FAILED';
  settlementError?: string | null;
  isFirstClear?: boolean | null;
  rewardConfigStatus?: 'configured' | 'unconfigured' | null;
  goldGranted?: number;
  expGranted?: number;
  itemsGranted?: readonly { readonly itemId: string; readonly quantity: number }[];
  dungeonUnlocksCount?: number;
  characterProgressions?: readonly BattleResultProgressionRow[];
  controlModeLabel?: 'MANUAL' | 'AUTO';
  nextDestinationLabel?: string | null;
  battleDetails?: BattleResultDetailsData | null;
  onRetrySave?: () => void;
  onNextStage?: () => void;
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
  settlementStatus = 'SAVED',
  settlementError,
  isFirstClear = null,
  rewardConfigStatus = null,
  goldGranted = 0,
  expGranted = 0,
  itemsGranted = [],
  dungeonUnlocksCount = 0,
  characterProgressions = [],
  controlModeLabel,
  nextDestinationLabel = null,
  battleDetails = null,
  onRetrySave,
  onNextStage,
  onRestart,
  onExit,
  onReturnToLobby,
}: BattleOutcomeIndicatorProps) {
  const [activeTab, setActiveTab] = useState<'summary' | 'details'>('summary');

  const label =
    outcome === 'victory'
      ? 'VICTORY'
      : outcome === 'defeat'
        ? 'DEFEAT'
        : outcome === 'abandoned'
          ? 'ABANDONED'
          : 'DRAW';

  const isSaveFailed = settlementStatus === 'SAVE_FAILED';
  const isSettling = settlementStatus === 'PENDING' || settlementStatus === 'PROCESSING';
  const navBlocked = isSaveFailed || isSettling;

  const settlementBadgeText =
    settlementStatus === 'SAVED'
      ? 'SAVED'
      : settlementStatus === 'PROCESSING'
        ? 'SAVING...'
        : settlementStatus === 'PENDING'
          ? 'PENDING'
          : 'SAVE FAILED';

  const hasConcreteRewards =
    goldGranted > 0 || expGranted > 0 || itemsGranted.length > 0 || dungeonUnlocksCount > 0;

  return (
    <div
      className={`battle-outcome-overlay is-${outcome}`}
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud + 4 }}
      role="dialog"
      aria-modal="true"
      aria-label={`${label} battle result`}
      data-battle-outcome={outcome}
      data-settlement-status={settlementStatus}
    >
      <div className={`battle-outcome-card is-${outcome}`}>
        {/* Restrained golden pixel particles on Victory only */}
        {outcome === 'victory' && (
          <div className="battle-outcome-particles" aria-hidden="true">
            <span className="battle-outcome-spark s1" />
            <span className="battle-outcome-spark s2" />
            <span className="battle-outcome-spark s3" />
            <span className="battle-outcome-spark s4" />
            <span className="battle-outcome-spark s5" />
            <span className="battle-outcome-spark s6" />
          </div>
        )}

        {/* Header Row */}
        <div className="relative z-10 flex items-center justify-between gap-2 text-[9px] font-semibold tracking-wider text-[#9299A6]">
          <span className="truncate">
            {[stageCode, stageName].filter(Boolean).join(' · ') || 'BATTLE RESULT'}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {outcome === 'victory' && isFirstClear !== null && (
              <span
                className={`battle-result-tag ${isFirstClear ? 'is-gold' : 'is-slate'}`}
                data-clear-type={isFirstClear ? 'FIRST_CLEAR' : 'REPEAT_CLEAR'}
              >
                {isFirstClear ? 'FIRST CLEAR' : 'REPEAT CLEAR'}
              </span>
            )}
            <span
              className={`battle-result-tag is-status-${settlementStatus.toLowerCase()}`}
              data-testid="settlement-status-badge"
            >
              {settlementBadgeText}
            </span>
          </div>
        </div>

        {/* Title */}
        <div className="relative z-10 mt-1.5 font-pixel battle-outcome-title">{label}</div>

        {/* Key Metrics Bar */}
        {(typeof durationSeconds === 'number' ||
          typeof actionsCount === 'number' ||
          (typeof survivingAllies === 'number' && typeof totalAllies === 'number')) && (
          <div className="relative z-10 mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-y border-[#303642]/85 py-1.5 text-[10px] text-[#C7D5E5] tabular-nums">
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
            {controlModeLabel && <span>{controlModeLabel}</span>}
          </div>
        )}

        {/* Tab Switcher when Battle Details are available */}
        {battleDetails && (
          <div className="relative z-10 mt-2 flex justify-center gap-1.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'summary'}
              onClick={() => setActiveTab('summary')}
              className={`battle-result-tab ${activeTab === 'summary' ? 'is-active' : ''}`}
            >
              SUMMARY
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'details'}
              onClick={() => setActiveTab('details')}
              className={`battle-result-tab ${activeTab === 'details' ? 'is-active' : ''}`}
            >
              BATTLE DETAILS
            </button>
          </div>
        )}

        {/* Main Content */}
        {activeTab === 'summary' ? (
          <div className="relative z-10 mt-2.5 space-y-2 text-left">
            {/* SAVE FAILED recovery banner */}
            {isSaveFailed && (
              <div
                className="border border-[#B84A4A] bg-[#241315]/95 px-2.5 py-2 text-[10px] text-[#FCA5A5]"
                role="alert"
              >
                <div className="font-bold tracking-wider text-[#EF4444]">
                  SETTLEMENT SAVE FAILED
                </div>
                <div className="mt-0.5 text-[#E5B8B8]">
                  {settlementError ?? resultNotice ?? 'Unable to persist battle rewards safely.'}
                </div>
                {onRetrySave && (
                  <button
                    type="button"
                    onClick={onRetrySave}
                    className="battle-modal-primary-btn mt-2 px-3 py-1 text-[10px]"
                  >
                    RETRY SAVE
                  </button>
                )}
              </div>
            )}

            {/* Rewards & Unlocks Box */}
            {!isSaveFailed && (
              <div className="border border-[#303642]/90 bg-[#0C0E12]/75 px-2.5 py-2">
                <div className="text-[9px] font-bold tracking-wider text-[#9299A6]">
                  {outcome === 'victory' ? 'REWARDS & PROGRESSION' : 'SETTLEMENT'}
                </div>

                {hasConcreteRewards ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] tabular-nums">
                    {dungeonUnlocksCount > 0 && (
                      <span className="battle-reward-chip is-gold">
                        +{dungeonUnlocksCount} RESOURCE DUNGEONS (EASY)
                      </span>
                    )}
                    {goldGranted > 0 && (
                      <span className="battle-reward-chip is-gold">
                        +{goldGranted.toLocaleString()} GOLD
                      </span>
                    )}
                    {expGranted > 0 && (
                      <span className="battle-reward-chip is-slate">
                        +{expGranted.toLocaleString()} EXP
                      </span>
                    )}
                    {itemsGranted.map((item) => (
                      <span key={item.itemId} className="battle-reward-chip is-slate">
                        +{item.quantity} {item.itemId.replace(/_/g, ' ').toUpperCase()}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div
                  className={`text-[10px] leading-snug ${
                    hasConcreteRewards ? 'mt-1.5 text-[#C7D5E5]' : 'mt-1 text-[#D4B477]'
                  }`}
                >
                  {resultNotice ??
                    (outcome === 'victory'
                      ? rewardConfigStatus === 'unconfigured'
                        ? 'Stage 1-1 Gold/EXP drop table not yet configured.'
                        : 'Stage cleared and saved.'
                      : 'No player progress or currency was deducted.')}
                </div>
              </div>
            )}

            {/* Actual Character Progression Rows (only rendered when EXP was actually processed) */}
            {characterProgressions.length > 0 && (
              <div className="border border-[#303642]/90 bg-[#0C0E12]/75 px-2.5 py-2">
                <div className="mb-1 text-[9px] font-bold tracking-wider text-[#9299A6]">
                  RIDER EXP
                </div>
                <div className="space-y-1">
                  {characterProgressions.map((row) => (
                    <div
                      key={row.riderId}
                      className="flex items-center justify-between gap-2 text-[10px] tabular-nums"
                    >
                      <span className="truncate font-semibold text-[#E8E9ED]">
                        {row.displayName.replace(/^Kamen Rider\s+/i, '')}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-[#C7D5E5]">
                          LV.{row.previousLevel}
                          {row.leveledUp ? ` → ${row.newLevel}` : ''}
                        </span>
                        {row.leveledUp && (
                          <span className="battle-result-tag is-gold">LEVEL UP</span>
                        )}
                        {row.atMaxLevel && (
                          <span className="battle-result-tag is-slate">MAX</span>
                        )}
                        {!row.atMaxLevel && row.grantedExp > 0 && (
                          <span className="text-[#D4B477]">+{row.grantedExp}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : battleDetails ? (
          <div className="relative z-10 mt-2.5 space-y-2 text-left" data-testid="battle-details-panel">
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 border border-[#303642]/90 bg-[#0C0E12]/75 px-2.5 py-2 text-[10px] tabular-nums sm:grid-cols-3">
              <div>
                <div className="text-[8px] text-[#9299A6]">DMG DEALT</div>
                <div className="font-semibold text-[#E8E9ED]">
                  {battleDetails.totalDamageDealt.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">HP LOSS INFLICTED</div>
                <div className="font-semibold text-[#D4B477]">
                  {battleDetails.totalActualHpLossDealt.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">DMG TAKEN</div>
                <div className="font-semibold text-[#E5B8B8]">
                  {battleDetails.totalDamageTaken.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">HEALING DONE</div>
                <div className="font-semibold text-[#86EFAC]">
                  {battleDetails.totalHealingPerformed.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">SHIELDS APPLIED</div>
                <div className="font-semibold text-[#93C5FD]">
                  {battleDetails.totalShieldApplied.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">SKILLS / CRITS</div>
                <div className="font-semibold text-[#E8E9ED]">
                  {battleDetails.skillsCommitted} / {battleDetails.criticalHits}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">DEFEATED</div>
                <div className="font-semibold text-[#E8E9ED]">
                  {battleDetails.enemiesDefeated}/{battleDetails.totalEnemies}
                </div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">SHIELD ABSORBED</div>
                <div className="font-semibold text-[#93C5FD]">
                  {battleDetails.totalShieldAbsorbed.toLocaleString()}
                </div>
              </div>
            </div>

            {battleDetails.perUnit.length > 0 && (
              <div className="max-h-28 overflow-y-auto border border-[#303642]/90 bg-[#0C0E12]/75 px-2.5 py-1.5 text-[9px] tabular-nums">
                {battleDetails.perUnit
                  .filter((u) => u.side === 'player')
                  .map((u) => (
                    <div
                      key={u.battleUnitId}
                      className="flex items-center justify-between gap-2 border-b border-[#303642]/45 py-1 last:border-b-0"
                    >
                      <span className="truncate font-semibold text-[#E8E9ED]">
                        {u.displayName.replace(/^Kamen Rider\s+/i, '')}
                      </span>
                      <span className="shrink-0 text-[#C7D5E5]">
                        DMG {u.damageDealt.toLocaleString()}
                        {u.healingPerformed > 0 ? ` · HEAL ${u.healingPerformed}` : ''}
                        {u.shieldsApplied > 0 ? ` · SHD ${u.shieldsApplied}` : ''}
                        {u.criticalHits > 0 ? ` · CRIT ${u.criticalHits}` : ''}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Navigation Actions */}
        <div className="relative z-10 mt-3 flex flex-wrap items-center justify-center gap-2">
          {outcome === 'victory' && nextDestinationLabel && onNextStage && !navBlocked && (
            <button
              type="button"
              onClick={onNextStage}
              className="battle-modal-primary-btn px-3 py-1.5"
            >
              NEXT: {nextDestinationLabel}
            </button>
          )}
          <button
            type="button"
            disabled={navBlocked}
            onClick={onRestart}
            className={`${
              outcome === 'victory' && nextDestinationLabel && onNextStage && !navBlocked
                ? 'battle-modal-secondary-btn'
                : 'battle-modal-primary-btn'
            } px-3 py-1.5`}
          >
            RETRY
          </button>
          <button
            type="button"
            disabled={isSettling}
            onClick={onExit}
            className="battle-modal-secondary-btn px-3 py-1.5"
          >
            TEAM
          </button>
          {onReturnToLobby && (
            <button
              type="button"
              disabled={isSettling}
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

export interface BattleBossHPBarProps {
  name: string;
  title?: string;
  portraitAsset?: string | null;
  currentHP: number;
  maxHP: number;
  shieldAmount?: number;
  phaseCurrent?: number;
  phaseTotal?: number;
  statuses?: readonly OverheadStatusSlotData[];
}

export const BattleBossHPBar = memo(function BattleBossHPBar({
  name,
  title,
  portraitAsset = null,
  currentHP,
  maxHP,
  shieldAmount = 0,
  phaseCurrent,
  phaseTotal,
  statuses = [],
}: BattleBossHPBarProps) {
  const [failedPortrait, setFailedPortrait] = useState<string | null>(null);
  const safeMax = Math.max(1, Math.round(maxHP));
  const safeCurrent = Math.max(0, Math.min(safeMax, Math.round(currentHP)));
  const hpPct = (safeCurrent / safeMax) * 100;
  const shieldPct = Math.min(100, (Math.max(0, shieldAmount) / safeMax) * 100);
  const showPhase =
    typeof phaseTotal === 'number' &&
    phaseTotal > 1 &&
    typeof phaseCurrent === 'number' &&
    phaseCurrent >= 1;
  const showPortrait = Boolean(portraitAsset && failedPortrait !== portraitAsset);

  return (
    <div
      className="pointer-events-none fixed top-12 left-1/2 z-30 w-[min(92vw,420px)] -translate-x-1/2"
      data-boss-hud="true"
    >
      <div className="flex items-center gap-2 rounded border border-[#D97706]/85 bg-[#0D0B0A]/92 px-3 py-1.5 shadow-[0_6px_22px_rgba(0,0,0,0.65)] backdrop-blur-sm">
        {showPortrait && portraitAsset && (
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-sm border border-[#F59E0B]/70 bg-[#1A1210]">
            <img
              src={portraitAsset}
              alt={name}
              draggable={false}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailedPortrait(portraitAsset)}
              className="pixel-art h-full w-full object-contain"
            />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 rounded border border-[#F59E0B]/90 bg-[#3E1C0C] px-1.5 py-0.5 font-mono text-[9px] font-black tracking-[0.16em] text-[#FCD34D] uppercase">
                BOSS
              </span>
              <span className="truncate font-mono text-xs font-black tracking-wide text-[#F9EFE0]">
                {name}
              </span>
              {showPhase && (
                <span className="shrink-0 rounded border border-[#C89B3C]/60 bg-[#231B0E] px-1 py-0.5 font-mono text-[9px] font-bold text-[#F3D27A]">
                  P{phaseCurrent}/{phaseTotal}
                </span>
              )}
            </div>
            <span className="shrink-0 font-mono text-[10px] font-bold text-[#F6E4C5] tabular-nums">
              {safeCurrent.toLocaleString()} / {safeMax.toLocaleString()}
              {shieldAmount > 0 ? ` (+${Math.round(shieldAmount)})` : ''}
            </span>
          </div>

          {title && (
            <div className="mt-0.5 truncate font-mono text-[9px] tracking-wider text-[#B89D7A] uppercase">
              {title}
            </div>
          )}

          <div className="relative mt-1 h-2.5 w-full overflow-hidden rounded-sm border border-[#4A2E1A] bg-[#1D120F]">
          <div
            className="h-full bg-gradient-to-r from-[#991B1B] via-[#DC2626] to-[#F59E0B] transition-[width] duration-150 ease-out"
            style={{ width: `${hpPct}%` }}
          />
          {shieldAmount > 0 && (
            <div
              className="absolute inset-y-0 right-0 bg-[#93C5FD]/55"
              style={{ width: `${shieldPct}%` }}
            />
          )}
        </div>

        {statuses.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {statuses.slice(0, 6).map((st, idx) => (
              <span
                key={st.instanceId ?? `${st.statusId}_${idx}`}
                className={`rounded border px-1 py-0.2 font-mono text-[8px] font-bold uppercase ${
                  st.category === 'DEBUFF' || st.category === 'CONTROL'
                    ? 'border-[#B91C1C]/70 bg-[#2E1111] text-[#FCA5A5]'
                    : st.category === 'SHIELD'
                      ? 'border-[#60A5FA]/70 bg-[#112033] text-[#BFDBFE]'
                      : 'border-[#34D399]/70 bg-[#0F2A20] text-[#A7F3D0]'
                }`}
              >
                {st.displayName ?? st.statusId}
                {st.stacks && st.stacks > 1 ? ` ×${st.stacks}` : ''}
              </span>
            ))}
          </div>
        )}
        </div>
      </div>
    </div>
  );
});

export interface BattleWaveTransitionBannerProps {
  completedLabel?: string | null;
  nextLabel?: string | null;
}

export const BattleWaveTransitionBanner = memo(function BattleWaveTransitionBanner({
  completedLabel,
  nextLabel,
}: BattleWaveTransitionBannerProps) {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#06070A]/35"
      data-wave-transition="true"
    >
      <div className="flex min-w-[260px] flex-col items-center gap-1 rounded-md border border-[#C89B3C]/90 bg-gradient-to-b from-[#171921]/95 to-[#0D0F14]/95 px-7 py-4 text-center shadow-[0_12px_40px_rgba(0,0,0,0.75)]">
        {completedLabel && (
          <span className="font-mono text-[10px] font-black tracking-[0.2em] text-[#6EE7A8] uppercase">
            {completedLabel}
          </span>
        )}
        <span className="font-mono text-lg font-black tracking-[0.16em] text-[#F7DC8C] uppercase sm:text-xl">
          {nextLabel ?? 'NEXT WAVE'}
        </span>
      </div>
    </div>
  );
});
