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
  resolveRiderSkills,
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
  DEFAULT_FORMATION_SLOTS,
  FULL_ART_PORTRAIT_FOCUS,
} from './battleData';
import type {
  BattleSkillVisualState,
  BattleSlotId,
  BattleSpeedMode,
} from './battleData';
import { getUnitCurrentHp, getUnitCurrentShield, getUnitMaxHp } from './combatState';
import type { CombatUnit } from './combatState';

const LONG_PRESS_MS = 450;

// =============================================================================
// TOP HUD — MINIMAL FLOATING BAR
// =============================================================================

export interface BattleTopHUDProps {
  stageCode: string;
  stageName: string;
  waveCurrent: number;
  waveTotal: number;
  onPause: () => void;
}

export const BattleTopHUD = memo(function BattleTopHUD({
  stageCode,
  stageName,
  waveCurrent,
  waveTotal,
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
        <div className="font-pixel battle-stage-code">{stageCode}</div>
        <div className="battle-stage-name">{stageName}</div>
      </div>

      {/* Top-center: Wave counter */}
      <div className="battle-top-center" aria-live="off">
        <span className="font-pixel battle-wave-text">
          WAVE {waveCurrent}/{waveTotal}
        </span>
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
  riderName: string;
  slotBadge: 'A' | 'U';
  skill: SkillDefinition | null;
  accentColor: string;
  visualState: BattleSkillVisualState;
  reservationOrder: number | null;
  /** Demo-only cooldown overlay value (never driven by real timers in Phase 04.1). */
  demoCooldownSeconds?: number | null;
  onToggleReserve: (skill: SkillDefinition) => void;
  onInspect: (skill: SkillDefinition) => void;
}

export const BattleSkillButton = memo(function BattleSkillButton({
  teamSlotId,
  riderName,
  slotBadge,
  skill,
  accentColor,
  visualState,
  reservationOrder,
  demoCooldownSeconds = null,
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
  const isDisabled = isUnavailable || visualState === 'disabled' || visualState === 'cooldown';
  const isReserved = reservationOrder !== null || visualState === 'reserved';
  const isSelected = visualState === 'selected';
  const isCooldown = visualState === 'cooldown' && typeof demoCooldownSeconds === 'number';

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
    if (isDisabled) return;
    onToggleReserve(skill);
  };

  const borderColor = isReserved
    ? '#D4B477'
    : isSelected
      ? '#E8E9ED'
      : isUnavailable || isDisabled
        ? '#303642'
        : slotBadge === 'U'
          ? '#D4B477'
          : accentColor;

  return (
    <div className="battle-skill-wrap" data-skill-slot={`${teamSlotId}-${slotBadge}`}>
      <button
        type="button"
        disabled={isUnavailable || visualState === 'disabled'}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerUp={clearLongPress}
        onPointerLeave={clearLongPress}
        onPointerCancel={clearLongPress}
        onContextMenu={(e) => {
          if (!skill) return;
          e.preventDefault();
          onInspect(skill);
        }}
        aria-pressed={isReserved}
        aria-label={
          skill
            ? `${riderName} ${slotBadge === 'A' ? 'Active' : 'Ultimate'} Skill: ${skill.skillName}${
                reservationOrder !== null ? `, Reserved ${reservationOrder}` : ''
              }${isCooldown ? `, Cooldown ${demoCooldownSeconds}s` : ''}`
            : `${riderName} ${slotBadge === 'A' ? 'Active' : 'Ultimate'} Skill unavailable`
        }
        title={
          skill
            ? `${skill.skillName} (${slotBadge === 'A' ? 'Active' : 'Ultimate'}) — Tap to reserve · Hold / Right-click for details`
            : 'Skill unavailable'
        }
        data-visual-state={isReserved ? 'reserved' : visualState}
        style={{ borderColor }}
        className={`battle-skill-btn ${
          isReserved ? 'battle-skill-reserved' : ''
        } ${isSelected ? 'battle-skill-selected' : ''} ${
          isDisabled ? 'battle-skill-disabled' : ''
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

        {/* Cooldown visual state overlay (inactive demo support only) */}
        {isCooldown && (
          <span className="battle-skill-cooldown-overlay" aria-hidden="true">
            <span className="font-pixel tabular-nums">{demoCooldownSeconds}</span>
          </span>
        )}

        {/* Gold reservation sequence badge (1 / 2 / 3) */}
        {reservationOrder !== null && (
          <span className="battle-reserve-badge" aria-hidden="true">
            {reservationOrder}
          </span>
        )}
      </button>

      {/* Subtle desktop inspect button (never triggers reservation) */}
      {skill && (
        <button
          type="button"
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
  /** Authoritative player Combat Units from CombatSession (overrides demo HP when provided). */
  playerUnits?: readonly CombatUnit[];
  reservations: readonly SkillReservationEntry[];
  maxReservations: number;
  selectedSkillKey: string | null;
  notice: string | null;
  onToggleReserve: (teamSlotId: string, riderId: string, skill: SkillDefinition) => void;
  onResetReservations: () => void;
  onInspectSkill: (skill: SkillDefinition) => void;
  /** Optional demo-only cooldown map keyed by skillId (empty by default). */
  demoCooldownBySkillId?: Readonly<Record<string, number>>;
  /** Live authoritative cooldowns (seconds remaining) keyed by `${battleUnitId}:${skillSlot}`. */
  skillCooldownsByUnitSlot?: Readonly<Record<string, number>>;
  /** When true (victory/defeat/draw), disables skill reservation controls. */
  isBattleFinished?: boolean;
}

/**
 * Compact 7K-inspired bottom-right floating Battle Control:
 *  - Only deployed members rendered, anchored bottom-right (1..3 Riders)
 *  - Each unit: Non-Chibi Full Art portrait + stacked A (upper) / U (lower) + compact HP bar
 *  - Reads authoritative HP & lifeState from CombatUnit when provided
 *  - Basic Attack and Passive Skill never occupy manual slots
 */
export const BattleControl = memo(function BattleControl({
  teamSlots,
  playerUnits,
  reservations,
  maxReservations,
  selectedSkillKey,
  notice,
  onToggleReserve,
  onResetReservations,
  onInspectSkill,
  demoCooldownBySkillId,
  skillCooldownsByUnitSlot,
  isBattleFinished = false,
}: BattleControlProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];

  const orderByKey = new Map<string, number>();
  for (const entry of reservations) {
    orderByKey.set(`${entry.teamSlotId}:${entry.skillId}`, entry.reservationOrder);
  }

  return (
    <section
      className="battle-control-dock"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud }}
      aria-label="Battle control and skill reservation"
    >
      {/* Compact inline reservation utility row */}
      <div className="battle-control-bar">
        <div className="battle-reserve-status">
          {notice ? (
            <span className="battle-reserve-notice">{notice}</span>
          ) : (
            <span className="battle-reserve-count tabular-nums">
              {reservations.length}/{maxReservations}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onResetReservations}
          disabled={reservations.length === 0}
          aria-label="Reset reserved skills"
          className="battle-reset-btn"
        >
          {t.reset}
        </button>
      </div>

      {/* Deployed Rider units (1..3, anchored bottom-right) */}
      <div className="battle-control-units" role="group" aria-label="Team Rider battle skills">
        {teamSlots.slice(0, 3).map((slot) => {
          const combatUnit = playerUnits?.find((u) => u.slotId === slot.teamSlotId) ?? null;
          const rider = combatUnit
            ? RIDER_BY_ID[combatUnit.riderId]
            : slot.riderId
              ? RIDER_BY_ID[slot.riderId]
              : undefined;
          if (!rider) return null;

          const activeForm =
            (combatUnit?.formId ?? slot.formId
              ? RIDER_FORMS.find(
                  (f) =>
                    f.formId === (combatUnit?.formId ?? slot.formId) &&
                    f.parentRiderId === rider.id
                )
              : undefined) ?? getRiderBaseForm(rider.id);
          const effective = activeForm
            ? resolveEffectiveFormTraits(rider, activeForm)
            : { attribute: rider.attribute, element: rider.attribute, fullArt: rider.assets.fullArt };
          const fallbackSkills = resolveRiderSkills(rider, activeForm);
          const activeSkill = combatUnit
            ? combatUnit.skills.activeSkill.definition
            : fallbackSkills.activeSkill;
          const ultimateSkill = combatUnit
            ? combatUnit.skills.ultimateSkill.definition
            : fallbackSkills.ultimateSkill;
          const elemColor =
            ATTRIBUTES[combatUnit?.attribute ?? combatUnit?.element ?? effective.attribute].color;
          const placement = DEFAULT_FORMATION_SLOTS[slot.teamSlotId as BattleSlotId];
          const isDefeated = combatUnit?.lifeState === 'defeated';
          const currentHP = combatUnit ? getUnitCurrentHp(combatUnit) : undefined;
          const maxHP = combatUnit ? getUnitMaxHp(combatUnit) : undefined;
          const fallbackDemoHp = combatUnit ? undefined : placement?.demoHpPercent ?? 100;

          const activeKey = activeSkill ? `${slot.teamSlotId}:${activeSkill.skillId}` : null;
          const ultimateKey = ultimateSkill ? `${slot.teamSlotId}:${ultimateSkill.skillId}` : null;

          const activeOrder = activeKey ? orderByKey.get(activeKey) ?? null : null;
          const ultimateOrder = ultimateKey ? orderByKey.get(ultimateKey) ?? null : null;

          const liveActiveCd = combatUnit
            ? skillCooldownsByUnitSlot?.[`${combatUnit.battleUnitId}:activeSkill`]
            : undefined;
          const liveUltimateCd = combatUnit
            ? skillCooldownsByUnitSlot?.[`${combatUnit.battleUnitId}:ultimateSkill`]
            : undefined;

          const activeCooldown =
            typeof liveActiveCd === 'number' && liveActiveCd > 0
              ? Math.ceil(liveActiveCd)
              : activeSkill
                ? demoCooldownBySkillId?.[activeSkill.skillId] ?? null
                : null;
          const ultimateCooldown =
            typeof liveUltimateCd === 'number' && liveUltimateCd > 0
              ? Math.ceil(liveUltimateCd)
              : ultimateSkill
                ? demoCooldownBySkillId?.[ultimateSkill.skillId] ?? null
                : null;

          const resolveState = (
            skill: SkillDefinition | null,
            key: string | null,
            order: number | null,
            cooldown: number | null
          ): BattleSkillVisualState => {
            if (!skill) return 'unavailable';
            if (isDefeated || isBattleFinished) return 'disabled';
            if (typeof cooldown === 'number' && cooldown > 0) return 'cooldown';
            if (order !== null) return 'reserved';
            if (key && selectedSkillKey === key) return 'selected';
            if (reservations.length >= maxReservations) return 'disabled';
            return 'available';
          };

          return (
            <div
              key={combatUnit?.battleUnitId ?? slot.teamSlotId}
              className={`battle-unit-card ${
                isDefeated ? 'battle-unit-card-defeated' : ''
              }`}
              data-control-slot={slot.teamSlotId}
              data-life-state={combatUnit?.lifeState ?? 'alive'}
            >
              <div className="battle-unit-top-row">
                {/* Non-Chibi Full Art Portrait + tiny HP bar */}
                <div className="battle-unit-portrait-col">
                  <BattleCharacterPortrait
                    rider={rider}
                    accentColor={elemColor}
                    fullArtOverride={combatUnit?.assets.fullArt ?? effective.fullArt}
                    isDefeated={isDefeated}
                  />
                  <div className="battle-unit-hp-slot">
                    <PremiumPixelHPBar
                      label={combatUnit?.displayName ?? rider.name}
                      currentHP={currentHP}
                      maxHP={maxHP}
                      shieldAmount={combatUnit ? getUnitCurrentShield(combatUnit) : 0}
                      hpPercentage={fallbackDemoHp}
                      displayVariant="compact"
                    />
                  </div>
                </div>

                {/* Vertically stacked Active (A) upper & Ultimate (U) lower */}
                <div className="battle-unit-skill-col">
                  <BattleSkillButton
                    teamSlotId={slot.teamSlotId}
                    riderName={rider.name}
                    slotBadge="A"
                    skill={activeSkill}
                    accentColor={elemColor}
                    visualState={resolveState(activeSkill, activeKey, activeOrder, activeCooldown)}
                    reservationOrder={activeOrder}
                    demoCooldownSeconds={activeCooldown}
                    onToggleReserve={(skill) => onToggleReserve(slot.teamSlotId, rider.id, skill)}
                    onInspect={onInspectSkill}
                  />
                  <BattleSkillButton
                    teamSlotId={slot.teamSlotId}
                    riderName={rider.name}
                    slotBadge="U"
                    skill={ultimateSkill}
                    accentColor="#D4B477"
                    visualState={resolveState(ultimateSkill, ultimateKey, ultimateOrder, ultimateCooldown)}
                    reservationOrder={ultimateOrder}
                    demoCooldownSeconds={ultimateCooldown}
                    onToggleReserve={(skill) => onToggleReserve(slot.teamSlotId, rider.id, skill)}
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
