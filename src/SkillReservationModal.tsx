/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ATTRIBUTES,
  RIDER_BY_ID,
  getRiderBaseForm,
  resolveRiderSkills,
} from './riderDatabase';
import type { PlayerRosterSaveData } from './riderDatabase';
import {
  DEFAULT_MAX_SKILL_RESERVATIONS,
  MAX_TEAM_SIZE,
  SKILL_EFFECT_LABELS,
  SKILL_TARGET_LABELS,
  STATUS_EFFECT_BY_ID,
  getSkillById,
  toggleSkillReservation,
} from './skillDatabase';
import type {
  SkillDefinition,
  SkillReservationEntry,
  TeamFormationSlot,
} from './skillDatabase';
import { SkillIcon, StatusIcon } from './SkillIcon';
import {
  SKILL_DESCRIPTION_TH,
  SKILL_EFFECT_LABELS_TH,
  SKILL_SLOT_LABELS_TH,
  SKILL_TARGET_LABELS_TH,
  UI_STRINGS,
  useLanguage,
} from './i18n';

const LONG_PRESS_MS = 450;

export interface SkillReservationModalProps {
  /** Configured team slots (maximum of 3 Riders). */
  teamSlots: readonly TeamFormationSlot[];
  roster: PlayerRosterSaveData;
  reservations: readonly SkillReservationEntry[];
  maxReservations?: number;
  onChangeReservations: (next: SkillReservationEntry[]) => void;
  onClose: () => void;
}

/**
 * Phase 03.4.1 — SKILL RESERVATION (Static Dark Premium Pixel RPG Modal)
 *
 * Functional layout inspired by compact portrait + dual-skill arrangement:
 *  - Horizontal strip of up to 3 Riders
 *  - Two vertically stacked skill icons beside each portrait:
 *      Upper = Active Skill (Element accent)
 *      Lower = Ultimate Skill (Metallic Gold)
 *  - Basic Attack and Passive Skill never appear here
 *  - No Priority Queue panel, no 10-slot queue, no Loop Queue
 *  - Gold order badge (1, 2, 3) placed directly on reserved skill icon
 *  - Long-press (touch) or right-click / info button (desktop) inspects without reserving
 *  - Strictly static artwork — zero animations
 */
export default function SkillReservationModal({
  teamSlots,
  roster,
  reservations,
  maxReservations = DEFAULT_MAX_SKILL_RESERVATIONS,
  onChangeReservations,
  onClose,
}: SkillReservationModalProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [helpOpen, setHelpOpen] = useState(false);
  const [inspectedSkill, setInspectedSkill] = useState<SkillDefinition | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailures, setImgFailures] = useState<Record<string, boolean>>({});

  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef<string | null>(null);

  const normalizedSlots = useMemo(() => {
    const out: TeamFormationSlot[] = [];
    for (let i = 0; i < MAX_TEAM_SIZE; i++) {
      out.push(
        teamSlots[i] ?? {
          teamSlotId: `team_slot_${i + 1}`,
          riderId: null,
          formId: null,
        }
      );
    }
    return out;
  }, [teamSlots]);

  const orderByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of reservations) {
      map.set(`${entry.teamSlotId}:${entry.skillId}`, entry.reservationOrder);
    }
    return map;
  }, [reservations]);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLongPress();
    };
  }, [clearLongPress]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (inspectedSkill) {
          setInspectedSkill(null);
        } else if (helpOpen) {
          setHelpOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen, inspectedSkill, onClose]);

  const handleToggleSkill = useCallback(
    (teamSlotId: string, riderId: string, skill: SkillDefinition | null) => {
      if (!skill) {
        setNotice(t.skillDataUnderDev);
        return;
      }
      const key = `${teamSlotId}:${skill.skillId}`;
      if (suppressNextClickRef.current === key) {
        suppressNextClickRef.current = null;
        return;
      }
      setNotice(null);
      const result = toggleSkillReservation(
        reservations,
        { teamSlotId, riderId, skillId: skill.skillId },
        normalizedSlots,
        maxReservations
      );
      if (result.status === 'ADDED' || result.status === 'REMOVED') {
        onChangeReservations(result.next);
      } else if (result.reason) {
        setNotice(result.reason);
      }
    },
    [maxReservations, normalizedSlots, onChangeReservations, reservations, t.skillDataUnderDev]
  );

  const handlePointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      teamSlotId: string,
      skill: SkillDefinition | null
    ) => {
      if (!skill || event.button === 2) return;
      clearLongPress();
      const key = `${teamSlotId}:${skill.skillId}`;
      longPressTimerRef.current = window.setTimeout(() => {
        suppressNextClickRef.current = key;
        setInspectedSkill(skill);
        longPressTimerRef.current = null;
      }, LONG_PRESS_MS);
    },
    [clearLongPress]
  );

  const handleReset = useCallback(() => {
    setNotice(null);
    setInspectedSkill(null);
    onChangeReservations([]);
  }, [onChangeReservations]);

  const inspectedElement = useMemo(() => {
    if (!inspectedSkill) return '#D4B477';
    const r = RIDER_BY_ID[inspectedSkill.riderId];
    return r ? ATTRIBUTES[r.attribute].color : '#D4B477';
  }, [inspectedSkill]);

  return (
    <div
      className="home-modal-backdrop reservation-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Skill Reservation"
      onClick={onClose}
    >
      <div
        className="reservation-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: Title + Help (?) + Close */}
        <div className="reservation-header">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="font-pixel truncate text-[11px] tracking-[0.06em] text-[#E8E9ED] sm:text-xs">
              {t.skillReservation}
            </h2>
            <button
              type="button"
              onClick={() => setHelpOpen((v) => !v)}
              aria-expanded={helpOpen}
              aria-label="How Skill Reservation works"
              title="Help"
              className={`reservation-help-btn ${helpOpen ? 'reservation-help-btn-active' : ''}`}
            >
              ?
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="text-[11px] font-semibold text-[#D4B477] tabular-nums">
              {reservations.length}/{maxReservations}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="archive-icon-btn"
              aria-label={t.close}
              title={t.close}
            >
              <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
                <rect x="3" y="3" width="2" height="2" fill="currentColor" />
                <rect x="11" y="3" width="2" height="2" fill="currentColor" />
                <rect x="5" y="5" width="2" height="2" fill="currentColor" />
                <rect x="9" y="5" width="2" height="2" fill="currentColor" />
                <rect x="7" y="7" width="2" height="2" fill="currentColor" />
                <rect x="5" y="9" width="2" height="2" fill="currentColor" />
                <rect x="9" y="9" width="2" height="2" fill="currentColor" />
                <rect x="3" y="11" width="2" height="2" fill="currentColor" />
                <rect x="11" y="11" width="2" height="2" fill="currentColor" />
              </svg>
            </button>
          </div>
        </div>

        {/* Optional concise help panel */}
        {helpOpen && (
          <div className="reservation-help-box">
            {t.reservationHelp.replace('{max}', String(maxReservations))}
          </div>
        )}

        {/* Right-aligned Reset button above the strip (matching functional reference) */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="text-[11px] text-[#9299A6]">
            {notice ? (
              <span className="text-[#D4B477]">{notice}</span>
            ) : (
              <span>{t.reservationSubtitle}</span>
            )}
          </div>
          <button
            type="button"
            onClick={handleReset}
            disabled={reservations.length === 0}
            className="reservation-reset-btn"
          >
            {t.reset}
          </button>
        </div>

        {/* Horizontal strip: 3 Rider portraits with stacked Active (top) & Ultimate (bottom) */}
        <div className="reservation-strip" role="group" aria-label="Team Rider skill reservation slots">
          {normalizedSlots.map((slot, index) => {
            const rider = slot.riderId ? RIDER_BY_ID[slot.riderId] : undefined;
            const isOwned = rider
              ? roster.ownedRiders[rider.id]?.ownershipStatus === 'OWNED'
              : false;
            const activeForm = rider ? getRiderBaseForm(rider.id) : undefined;
            const resolvedSkills = rider ? resolveRiderSkills(rider, activeForm) : null;
            const activeSkill = resolvedSkills?.activeSkill ?? null;
            const ultimateSkill = resolvedSkills?.ultimateSkill ?? null;
            const elemColor = rider ? ATTRIBUTES[rider.attribute].color : '#303642';
            const portraitSrc = rider ? rider.assets.portrait ?? rider.assets.fullArt : null;
            const showPortrait = Boolean(portraitSrc && rider && !imgFailures[rider.id]);

            const activeOrder = activeSkill
              ? orderByKey.get(`${slot.teamSlotId}:${activeSkill.skillId}`) ?? null
              : null;
            const ultimateOrder = ultimateSkill
              ? orderByKey.get(`${slot.teamSlotId}:${ultimateSkill.skillId}`) ?? null
              : null;

            return (
              <div
                key={slot.teamSlotId}
                className="reservation-rider-unit"
                data-team-slot={slot.teamSlotId}
              >
                {/* Static Rider portrait frame */}
                <div className="reservation-portrait-box" style={{ borderColor: rider ? elemColor : '#303642' }}>
                  {rider ? (
                    showPortrait && portraitSrc ? (
                      <img
                        src={portraitSrc}
                        alt={rider.name}
                        draggable={false}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setImgFailures((prev) => ({ ...prev, [rider.id]: true }))
                        }
                        className={`pixel-art h-full w-full object-contain object-bottom pt-0.5 ${
                          !isOwned ? 'brightness-[0.65] saturate-[0.7]' : ''
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-[#12151B] px-1 text-center">
                        <span className="font-pixel text-[8px] text-[#9299A6]">
                          {rider.name.toUpperCase()}
                        </span>
                      </div>
                    )
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-[#0F1218] px-1 text-center">
                      <span className="font-pixel text-[7px] text-[#555D6D]">
                        SLOT {index + 1}
                      </span>
                      <span className="mt-1 text-[9px] text-[#666F80]">{t.emptySlot}</span>
                    </div>
                  )}
                  {rider && (
                    <span className="reservation-portrait-label">{rider.name}</span>
                  )}
                </div>

                {/* Two vertically stacked selectable skills: Active (top), Ultimate (bottom) */}
                <div className="reservation-skill-col">
                  {/* Upper: Active Skill */}
                  <div className="reservation-skill-wrap">
                    <button
                      type="button"
                      disabled={!rider || !activeSkill}
                      onClick={() => rider && handleToggleSkill(slot.teamSlotId, rider.id, activeSkill)}
                      onPointerDown={(e) => handlePointerDown(e, slot.teamSlotId, activeSkill)}
                      onPointerUp={clearLongPress}
                      onPointerLeave={clearLongPress}
                      onPointerCancel={clearLongPress}
                      onContextMenu={(e) => {
                        if (!activeSkill) return;
                        e.preventDefault();
                        setInspectedSkill(activeSkill);
                      }}
                      aria-pressed={activeOrder !== null}
                      aria-label={
                        activeSkill
                          ? `${rider?.name ?? ''} Active Skill: ${activeSkill.skillName}${
                              activeOrder !== null ? `, Reserved #${activeOrder}` : ''
                            }`
                          : 'Active Skill unavailable'
                      }
                      title={
                        activeSkill
                          ? `${activeSkill.skillName} (Active) — Click to reserve, right-click or hold to inspect`
                          : 'SKILL DATA UNDER DEVELOPMENT'
                      }
                      style={{
                        borderColor: activeOrder !== null ? '#D4B477' : rider ? elemColor : '#303642',
                      }}
                      className={`reservation-skill-btn ${
                        activeOrder !== null ? 'reservation-skill-btn-reserved' : ''
                      }`}
                    >
                      <SkillIcon
                        skillId={activeSkill?.skillId}
                        skillType="ACTIVE_SKILL"
                        iconAsset={activeSkill?.iconAsset}
                        accentColor={rider ? elemColor : '#4A5262'}
                        alt={activeSkill?.skillName ?? 'Active Skill'}
                        className="h-7 w-7 sm:h-8 sm:w-8"
                      />
                      <span className="reservation-slot-tag" style={{ color: rider ? elemColor : '#666F80' }}>
                        ACT
                      </span>
                      {activeOrder !== null && (
                        <span className="reservation-order-badge" aria-hidden="true">
                          {activeOrder}
                        </span>
                      )}
                    </button>
                    {activeSkill && (
                      <button
                        type="button"
                        onClick={() => setInspectedSkill(activeSkill)}
                        aria-label={`Inspect ${activeSkill.skillName}`}
                        title={`Inspect ${activeSkill.skillName}`}
                        className="reservation-inspect-btn"
                      >
                        i
                      </button>
                    )}
                  </div>

                  {/* Lower: Ultimate Skill */}
                  <div className="reservation-skill-wrap">
                    <button
                      type="button"
                      disabled={!rider || !ultimateSkill}
                      onClick={() => rider && handleToggleSkill(slot.teamSlotId, rider.id, ultimateSkill)}
                      onPointerDown={(e) => handlePointerDown(e, slot.teamSlotId, ultimateSkill)}
                      onPointerUp={clearLongPress}
                      onPointerLeave={clearLongPress}
                      onPointerCancel={clearLongPress}
                      onContextMenu={(e) => {
                        if (!ultimateSkill) return;
                        e.preventDefault();
                        setInspectedSkill(ultimateSkill);
                      }}
                      aria-pressed={ultimateOrder !== null}
                      aria-label={
                        ultimateSkill
                          ? `${rider?.name ?? ''} Ultimate Skill: ${ultimateSkill.skillName}${
                              ultimateOrder !== null ? `, Reserved #${ultimateOrder}` : ''
                            }`
                          : 'Ultimate Skill unavailable'
                      }
                      title={
                        ultimateSkill
                          ? `${ultimateSkill.skillName} (Ultimate) — Click to reserve, right-click or hold to inspect`
                          : 'SKILL DATA UNDER DEVELOPMENT'
                      }
                      style={{
                        borderColor: rider ? '#D4B477' : '#303642',
                      }}
                      className={`reservation-skill-btn ${
                        ultimateOrder !== null ? 'reservation-skill-btn-reserved' : ''
                      }`}
                    >
                      <SkillIcon
                        skillId={ultimateSkill?.skillId}
                        skillType="ULTIMATE_SKILL"
                        iconAsset={ultimateSkill?.iconAsset}
                        accentColor={rider ? '#D4B477' : '#4A5262'}
                        alt={ultimateSkill?.skillName ?? 'Ultimate Skill'}
                        className="h-7 w-7 sm:h-8 sm:w-8"
                      />
                      <span className="reservation-slot-tag text-[#D4B477]">
                        ULT
                      </span>
                      {ultimateOrder !== null && (
                        <span className="reservation-order-badge" aria-hidden="true">
                          {ultimateOrder}
                        </span>
                      )}
                    </button>
                    {ultimateSkill && (
                      <button
                        type="button"
                        onClick={() => setInspectedSkill(ultimateSkill)}
                        aria-label={`Inspect ${ultimateSkill.skillName}`}
                        title={`Inspect ${ultimateSkill.skillName}`}
                        className="reservation-inspect-btn"
                      >
                        i
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Short interaction instruction */}
        <p className="mt-2.5 text-center text-[11px] text-[#9299A6]">
          {t.reservationInstruction}
        </p>

        {/* Confirm / Done action */}
        <div className="mt-3 flex items-center justify-end border-t border-[#303642] pt-2.5">
          <button
            type="button"
            onClick={onClose}
            className="reservation-done-btn"
          >
            {t.done}
          </button>
        </div>

        {/* Static inline Skill Inspector panel (does NOT reserve on open) */}
        {inspectedSkill && (
          <div
            className="reservation-inspector"
            role="region"
            aria-label={`Skill details for ${inspectedSkill.skillName}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden border-2 bg-[#0C0E12]"
                  style={{
                    borderColor:
                      inspectedSkill.skillType === 'ULTIMATE_SKILL'
                        ? '#D4B477'
                        : inspectedElement,
                  }}
                >
                  <SkillIcon
                    skillId={inspectedSkill.skillId}
                    skillType={inspectedSkill.skillType}
                    iconAsset={inspectedSkill.iconAsset}
                    accentColor={
                      inspectedSkill.skillType === 'ULTIMATE_SKILL'
                        ? '#D4B477'
                        : inspectedElement
                    }
                    alt={inspectedSkill.skillName}
                    className="h-full w-full"
                  />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#E8E9ED]">
                    {inspectedSkill.skillName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-[#9299A6]">
                    <span
                      style={{
                        color:
                          inspectedSkill.skillType === 'ULTIMATE_SKILL'
                            ? '#D4B477'
                            : inspectedElement,
                      }}
                    >
                      {inspectedSkill.skillType === 'ACTIVE_SKILL'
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
                        ? SKILL_TARGET_LABELS_TH[inspectedSkill.targetType]
                        : SKILL_TARGET_LABELS[inspectedSkill.targetType]}
                    </span>
                    {typeof inspectedSkill.cooldownSeconds === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums text-[#E8E9ED]">
                          CD {inspectedSkill.cooldownSeconds}{t.secondsSuffix}
                        </span>
                      </>
                    )}
                    {inspectedSkill.developmentStatus === 'PROVISIONAL' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#D4B477]">{t.provisional}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSkill(null)}
                className="archive-seg-btn"
              >
                {t.close}
              </button>
            </div>

            <p className="mt-2 text-[11px] leading-relaxed text-[#E8E9ED]/90">
              {lang === 'th' && SKILL_DESCRIPTION_TH[inspectedSkill.skillId]
                ? SKILL_DESCRIPTION_TH[inspectedSkill.skillId]
                : inspectedSkill.description}
            </p>

            <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
              {inspectedSkill.effects.map((eff, i) => {
                const status = eff.statusEffectId
                  ? STATUS_EFFECT_BY_ID[eff.statusEffectId]
                  : null;
                return (
                  <div
                    key={`${eff.effectType}_${i}`}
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
        )}
      </div>
    </div>
  );
}

/** Convenience helper validating whether a reservation references an existing skill */
export function countValidReservations(
  entries: readonly SkillReservationEntry[]
): number {
  return entries.filter((e) => Boolean(getSkillById(e.skillId))).length;
}
