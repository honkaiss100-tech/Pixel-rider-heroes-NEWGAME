/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import {
  ATTRIBUTES,
  RIDER_BY_ID,
  resolveRiderSkills,
} from './riderDatabase';
import type { PlayerRosterSaveData } from './riderDatabase';
import {
  DEFAULT_MAX_SKILL_RESERVATIONS,
  MAX_TEAM_SIZE,
  SKILL_BY_ID,
  SKILL_EFFECT_LABELS,
  SKILL_TARGET_LABELS,
  STATUS_EFFECT_BY_ID,
  getSkillById,
  normalizeReservationOrders,
  validateSkillReservations,
} from './skillDatabase';
import type {
  SkillDefinition,
  SkillReservationEntry,
  TeamFormationSlot,
} from './skillDatabase';
import { resolveMemberForm } from './teamFormation';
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
  /** Optional preset name shown in header (e.g., "Team 01"). */
  presetName?: string;
  /** When true, edits stay local until Apply is clicked; Cancel/Close discards edits. */
  draftMode?: boolean;
  onChangeReservations: (next: SkillReservationEntry[]) => void;
  onApply?: (next: SkillReservationEntry[]) => void;
  onClose: () => void;
}

/**
 * Authoritative Pre-Battle Skill Queue & Skill Reservation Modal.
 *
 * Reuses the exact `validateSkillReservations` / `SkillReservationEntry` contract
 * from `skillDatabase.ts` (no competing queue):
 *  - Shows actual Rider portraits assigned to the selected team
 *  - Shows Active & Ultimate Skill icons + names only (never Basic or Passive)
 *  - Displays 3 numbered FIFO reservation slots (1, 2, 3) with touch-friendly reorder & remove
 *  - Supports advance reservation of skills even if they start on cooldown or require Ultimate charge
 *  - Supports Reset Queue, Apply, Cancel/Close (in draftMode), and long-press/i/right-click inspect
 */
export default function SkillReservationModal({
  teamSlots,
  roster,
  reservations,
  maxReservations = DEFAULT_MAX_SKILL_RESERVATIONS,
  presetName,
  draftMode = false,
  onChangeReservations,
  onApply,
  onClose,
}: SkillReservationModalProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [helpOpen, setHelpOpen] = useState(false);
  const [inspectedSkill, setInspectedSkill] = useState<SkillDefinition | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailures, setImgFailures] = useState<Record<string, boolean>>({});
  const [draftReservations, setDraftReservations] = useState<SkillReservationEntry[]>(() =>
    normalizeReservationOrders(reservations)
  );

  // Sync draft when modal opens for a different preset or external update in non-draft mode
  useEffect(() => {
    setDraftReservations(normalizeReservationOrders(reservations));
  }, [reservations, presetName]);

  const workingReservations = draftMode ? draftReservations : reservations;

  const commitReservations = useCallback(
    (next: SkillReservationEntry[]) => {
      const normalized = normalizeReservationOrders(next);
      if (draftMode) {
        setDraftReservations(normalized);
      } else {
        onChangeReservations(normalized);
      }
    },
    [draftMode, onChangeReservations]
  );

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

  /** Authoritative validation context derived from each Rider's active Form skills. */
  const validationContext = useMemo(() => {
    const allowedSkillIdsBySlot: Record<string, ReadonlySet<string>> = {};
    const skillsById: Record<string, SkillDefinition> = { ...SKILL_BY_ID };

    for (const slot of normalizedSlots) {
      if (!slot.riderId) continue;
      const rider = RIDER_BY_ID[slot.riderId];
      if (!rider) continue;
      const activeForm = resolveMemberForm(rider.id, slot.formId);
      const resolved = resolveRiderSkills(rider, activeForm);
      const allowed = new Set<string>();
      if (resolved.activeSkill) {
        allowed.add(resolved.activeSkill.skillId);
        skillsById[resolved.activeSkill.skillId] = resolved.activeSkill;
      }
      if (resolved.ultimateSkill) {
        allowed.add(resolved.ultimateSkill.skillId);
        skillsById[resolved.ultimateSkill.skillId] = resolved.ultimateSkill;
      }
      allowedSkillIdsBySlot[slot.teamSlotId] = allowed;
    }

    return { allowedSkillIdsBySlot, skillsById };
  }, [normalizedSlots]);

  const orderByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of workingReservations) {
      map.set(`${entry.teamSlotId}:${entry.skillId}`, entry.reservationOrder);
    }
    return map;
  }, [workingReservations]);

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

      const existingIdx = workingReservations.findIndex(
        (entry) => entry.teamSlotId === teamSlotId && entry.skillId === skill.skillId
      );
      if (existingIdx >= 0) {
        const remaining = workingReservations.filter((_, idx) => idx !== existingIdx);
        commitReservations(remaining);
        return;
      }

      if (workingReservations.length >= maxReservations) {
        setNotice(
          lang === 'th'
            ? `จองได้สูงสุด ${maxReservations} สกิล`
            : `Maximum ${maxReservations} skills can be reserved.`
        );
        return;
      }

      const candidate: SkillReservationEntry = {
        teamSlotId,
        riderId,
        skillId: skill.skillId,
        reservationOrder: workingReservations.length + 1,
      };
      const check = validateSkillReservations(
        [...workingReservations, candidate],
        normalizedSlots,
        maxReservations,
        validationContext.skillsById,
        validationContext.allowedSkillIdsBySlot
      );
      if (!check.valid) {
        setNotice(check.errors[0] ?? 'Invalid reservation.');
        return;
      }
      commitReservations(check.sanitized);
    },
    [
      commitReservations,
      lang,
      maxReservations,
      normalizedSlots,
      t.skillDataUnderDev,
      validationContext,
      workingReservations,
    ]
  );

  const handleMoveSlot = useCallback(
    (fromIndex: number, direction: -1 | 1) => {
      const toIndex = fromIndex + direction;
      if (toIndex < 0 || toIndex >= workingReservations.length) return;
      const next = workingReservations.slice();
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setNotice(null);
      commitReservations(next);
    },
    [commitReservations, workingReservations]
  );

  const handleRemoveAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= workingReservations.length) return;
      const next = workingReservations.filter((_, idx) => idx !== index);
      setNotice(null);
      commitReservations(next);
    },
    [commitReservations, workingReservations]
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
    commitReservations([]);
  }, [commitReservations]);

  const handleApply = useCallback(() => {
    const validated = validateSkillReservations(
      workingReservations,
      normalizedSlots,
      maxReservations,
      validationContext.skillsById,
      validationContext.allowedSkillIdsBySlot
    ).sanitized;
    if (onApply) {
      onApply(validated);
    } else {
      onChangeReservations(validated);
    }
    onClose();
  }, [
    maxReservations,
    normalizedSlots,
    onApply,
    onChangeReservations,
    onClose,
    validationContext,
    workingReservations,
  ]);

  const inspectedElement = useMemo(() => {
    if (!inspectedSkill) return '#C9A353';
    const r = RIDER_BY_ID[inspectedSkill.riderId];
    return r ? ATTRIBUTES[r.attribute].color : '#C9A353';
  }, [inspectedSkill]);

  const queueSlots = useMemo(
    () =>
      Array.from({ length: maxReservations }, (_, idx) => workingReservations[idx] ?? null),
    [maxReservations, workingReservations]
  );

  return (
    <div
      className="home-modal-backdrop reservation-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.skillQueueTitle}
      data-modal="skill-queue"
      onClick={onClose}
    >
      <div
        className="prh-pixel-panel-gold max-h-[calc(100dvh-16px)] w-[min(820px,calc(100vw-20px))] overflow-y-auto p-3 sm:p-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: Title + Preset Tag + Help (?) + Count + Close */}
        <div className="flex items-center justify-between gap-2 border-b-2 border-[#303641] pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="font-pixel truncate text-[10px] tracking-[0.06em] text-[#F3E6C9] sm:text-xs">
              {draftMode ? t.skillQueueTitle : t.skillReservation}
            </h2>
            {presetName && (
              <span className="hidden shrink-0 border border-[#C9A353]/75 bg-[#261E10] px-1.5 py-0.5 font-pixel text-[8px] text-[#C9A353] sm:inline">
                {presetName.toUpperCase()}
              </span>
            )}
            <button
              type="button"
              onClick={() => setHelpOpen((v) => !v)}
              aria-expanded={helpOpen}
              aria-label="How Skill Queue works"
              title="Help"
              className={`reservation-help-btn ${helpOpen ? 'reservation-help-btn-active' : ''}`}
            >
              ?
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className="border border-[#C9A353]/70 bg-[#0C0E12] px-2 py-0.5 font-pixel text-[9px] text-[#C9A353] tabular-nums"
              data-testid="skill-queue-count"
            >
              {workingReservations.length}/{maxReservations}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="prh-pixel-btn flex h-7 w-7 cursor-pointer items-center justify-center text-[#F3E6C9]"
              aria-label={t.close}
              title={t.close}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Optional concise help panel */}
        {helpOpen && (
          <div className="mt-2 border border-[#303641] bg-[#181C24] px-2.5 py-2 text-[11px] leading-relaxed text-[#C2C8D4]">
            {t.reservationHelp.replace('{max}', String(maxReservations))}
          </div>
        )}

        {/* Three Numbered FIFO Reservation Slots (1, 2, 3) with Touch-Friendly Reorder & Remove */}
        <div className="mt-2.5 border-2 border-[#303641] bg-[#0C0E12] p-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-pixel text-[8px] tracking-[0.06em] text-[#C9A353]">
              FIFO · 1 → 2 → 3
            </span>
            <button
              type="button"
              onClick={handleReset}
              disabled={workingReservations.length === 0}
              className="inline-flex cursor-pointer items-center gap-1 border border-[#303641] bg-[#181C24] px-2 py-1 font-pixel text-[7px] text-[#F3E6C9] hover:border-[#C9A353] hover:text-[#C9A353] disabled:cursor-not-allowed disabled:opacity-45"
              data-testid="skill-queue-reset"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>{t.resetQueue}</span>
            </button>
          </div>

          <div
            className="grid grid-cols-3 gap-1.5 sm:gap-2"
            role="list"
            aria-label="Reserved Skill Queue slots"
          >
            {queueSlots.map((entry, idx) => {
              const skill = entry
                ? validationContext.skillsById[entry.skillId] ?? getSkillById(entry.skillId)
                : null;
              const rider = entry ? RIDER_BY_ID[entry.riderId] : undefined;
              const accentColor =
                skill?.skillType === 'ULTIMATE_SKILL'
                  ? '#C9A353'
                  : rider
                    ? ATTRIBUTES[rider.attribute].color
                    : '#303641';
              const portraitSrc = rider ? rider.assets.portrait ?? rider.assets.fullArt : null;
              const isUlt = skill?.skillType === 'ULTIMATE_SKILL';

              return (
                <div
                  key={`queue_slot_${idx + 1}`}
                  role="listitem"
                  data-queue-slot={idx + 1}
                  className={`flex min-w-0 flex-col gap-1 border-2 p-1.5 sm:p-2 ${
                    entry
                      ? 'border-[#C9A353] bg-[#1A1814]'
                      : 'border-dashed border-[#303641] bg-[#12151B]'
                  }`}
                >
                  <div className="flex min-w-0 items-center justify-between gap-1">
                    <span
                      className={`inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center font-pixel text-[8px] ${
                        entry
                          ? 'bg-[#C9A353] text-[#12151B]'
                          : 'border border-[#303641] bg-[#0C0E12] text-[#6B7280]'
                      }`}
                    >
                      {idx + 1}
                    </span>

                    {entry && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveSlot(idx, -1)}
                          disabled={idx === 0}
                          aria-label={t.moveEarlier}
                          title={t.moveEarlier}
                          data-queue-move-earlier={idx + 1}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center border border-[#303641] bg-[#12151B] text-[#F3E6C9] hover:border-[#C9A353] disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ChevronLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveSlot(idx, 1)}
                          disabled={idx >= workingReservations.length - 1}
                          aria-label={t.moveLater}
                          title={t.moveLater}
                          data-queue-move-later={idx + 1}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center border border-[#303641] bg-[#12151B] text-[#F3E6C9] hover:border-[#C9A353] disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ChevronRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAt(idx)}
                          aria-label={t.removeFromQueue}
                          title={t.removeFromQueue}
                          data-queue-remove={idx + 1}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center border border-[#8F3138] bg-[#241215] text-[#F3E6C9] hover:bg-[#8F3138]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  {entry && skill ? (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <div className="relative h-8 w-8 shrink-0 overflow-hidden border border-[#303641] bg-[#0C0E12]">
                        <SkillIcon
                          skillId={skill.skillId}
                          skillType={skill.skillType}
                          iconAsset={skill.iconAsset}
                          accentColor={accentColor}
                          alt={skill.skillName}
                          className="h-full w-full"
                        />
                        {portraitSrc && rider && !imgFailures[rider.id] && (
                          <img
                            src={portraitSrc}
                            alt=""
                            aria-hidden="true"
                            referrerPolicy="no-referrer"
                            className="pixel-art absolute right-0 bottom-0 h-4 w-4 border-t border-l border-[#C9A353] bg-[#0C0E12] object-cover object-top"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="truncate text-[10px] font-bold text-[#F3E6C9]">
                          {skill.skillName}
                        </div>
                        <div
                          className="truncate text-[9px] font-semibold"
                          style={{ color: isUlt ? '#C9A353' : accentColor }}
                        >
                          {rider?.name ?? entry.riderId} · {isUlt ? 'ULT' : 'ACT'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-8 items-center text-[10px] text-[#6B7280]">
                      {t.emptyQueueSlot}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Status / Notice Line */}
        <div className="mt-2 min-h-[16px] text-[10px] text-[#9AA1AD]">
          {notice ? (
            <span className="font-semibold text-[#C9A353]">{notice}</span>
          ) : (
            <span>{t.queueLimitNote}</span>
          )}
        </div>

        {/* Horizontal Strip: Up to 3 Assigned Riders with Active & Ultimate Skills + Names */}
        <div
          className="mt-1.5 grid grid-cols-3 gap-2 border-2 border-[#303641] bg-[#181C24] p-2 sm:p-2.5"
          role="group"
          aria-label="Team Rider skill reservation slots"
        >
          {normalizedSlots.map((slot, index) => {
            const rider = slot.riderId ? RIDER_BY_ID[slot.riderId] : undefined;
            const isOwned = rider
              ? roster.ownedRiders[rider.id]?.ownershipStatus === 'OWNED'
              : false;
            const activeForm = rider ? resolveMemberForm(rider.id, slot.formId) : null;
            const resolvedSkills = rider ? resolveRiderSkills(rider, activeForm) : null;
            const activeSkill = resolvedSkills?.activeSkill ?? null;
            const ultimateSkill = resolvedSkills?.ultimateSkill ?? null;
            const elemColor = rider ? ATTRIBUTES[rider.attribute].color : '#303641';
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
                className="flex min-w-0 flex-col gap-1.5 border border-[#303641] bg-[#12151B] p-1.5 sm:p-2"
                data-team-slot={slot.teamSlotId}
              >
                {/* Rider Portrait + Name */}
                <div className="flex min-w-0 items-center gap-1.5">
                  <div
                    className="relative h-12 w-10 shrink-0 overflow-hidden border-2 bg-[#0C0E12] sm:h-14 sm:w-12"
                    style={{ borderColor: rider ? elemColor : '#303641' }}
                  >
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
                        <div className="flex h-full w-full items-center justify-center px-0.5 text-center font-pixel text-[6px] text-[#9AA1AD]">
                          {rider.name.toUpperCase()}
                        </div>
                      )
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center text-center">
                        <span className="font-pixel text-[6px] text-[#555D6D]">
                          P{index + 1}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="font-pixel text-[7px] text-[#C9A353]">
                      {slot.teamSlotId}
                    </div>
                    <div className="truncate text-xs font-bold text-[#F3E6C9]">
                      {rider ? rider.name : t.emptySlot}
                    </div>
                    {activeForm && (
                      <div className="truncate text-[9px] text-[#9AA1AD]">
                        {activeForm.formName}
                      </div>
                    )}
                  </div>
                </div>

                {/* Stacked Active & Ultimate Skill Buttons (with names & order badges) */}
                <div className="flex flex-col gap-1.5">
                  {[
                    {
                      skill: activeSkill,
                      order: activeOrder,
                      slotType: 'ACTIVE_SKILL' as const,
                      tag: 'ACT',
                      border: elemColor,
                    },
                    {
                      skill: ultimateSkill,
                      order: ultimateOrder,
                      slotType: 'ULTIMATE_SKILL' as const,
                      tag: 'ULT',
                      border: '#C9A353',
                    },
                  ].map(({ skill, order, slotType, tag, border }) => {
                    const isReserved = order !== null;
                    return (
                      <div key={`${slot.teamSlotId}_${slotType}`} className="relative flex min-w-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={!rider || !skill}
                          onClick={() =>
                            rider && handleToggleSkill(slot.teamSlotId, rider.id, skill)
                          }
                          onPointerDown={(e) => handlePointerDown(e, slot.teamSlotId, skill)}
                          onPointerUp={clearLongPress}
                          onPointerLeave={clearLongPress}
                          onPointerCancel={clearLongPress}
                          onContextMenu={(e) => {
                            if (!skill) return;
                            e.preventDefault();
                            setInspectedSkill(skill);
                          }}
                          aria-pressed={isReserved}
                          data-skill-btn={skill?.skillId ?? `${slot.teamSlotId}_${tag}_empty`}
                          aria-label={
                            skill
                              ? `${rider?.name ?? ''} ${tag}: ${skill.skillName}${
                                  isReserved ? `, Reserved #${order}` : ''
                                }`
                              : `${tag} unavailable`
                          }
                          style={{
                            borderColor: isReserved ? '#C9A353' : rider ? border : '#303641',
                          }}
                          className={`relative flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-2 px-1.5 py-1 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                            isReserved
                              ? 'bg-[#282217] shadow-[inset_0_0_0_1px_rgba(201,163,83,0.55)]'
                              : 'bg-[#181C24] hover:bg-[#222731]'
                          }`}
                        >
                          <div className="relative h-8 w-8 shrink-0 bg-[#0C0E12]">
                            <SkillIcon
                              skillId={skill?.skillId}
                              skillType={slotType}
                              iconAsset={skill?.iconAsset}
                              accentColor={rider ? border : '#4A5262'}
                              alt={skill?.skillName ?? tag}
                              className="h-full w-full"
                            />
                            {isReserved && (
                              <span
                                className="absolute -top-1.5 -left-1.5 inline-flex h-4.5 w-4.5 items-center justify-center border border-[#12151B] bg-[#C9A353] font-pixel text-[8px] text-[#12151B]"
                                data-reservation-order={order}
                              >
                                {order}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 leading-tight">
                            <div
                              className="font-pixel text-[6px]"
                              style={{ color: rider ? border : '#6B7280' }}
                            >
                              {tag}
                            </div>
                            <div className="truncate text-[10px] font-semibold text-[#F3E6C9]">
                              {skill ? skill.skillName : '—'}
                            </div>
                          </div>
                        </button>
                        {skill && (
                          <button
                            type="button"
                            onClick={() => setInspectedSkill(skill)}
                            aria-label={`Inspect ${skill.skillName}`}
                            title={`Inspect ${skill.skillName}`}
                            className="flex h-6 w-5 shrink-0 cursor-pointer items-center justify-center border border-[#303641] bg-[#0C0E12] text-[10px] font-bold text-[#9AA1AD] hover:border-[#C9A353] hover:text-[#C9A353]"
                          >
                            i
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Short interaction instruction */}
        <p className="mt-2 text-center text-[10px] text-[#9AA1AD]">
          {t.reservationInstruction}
        </p>

        {/* Footer Actions: Cancel/Close + Apply (draftMode) OR Done (legacy) */}
        <div className="mt-2.5 flex items-center justify-end gap-2 border-t-2 border-[#303641] pt-2.5">
          {draftMode ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="prh-pixel-btn cursor-pointer px-4 py-2 font-pixel text-[8px] text-[#F3E6C9]"
                data-testid="skill-queue-cancel"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="prh-pixel-btn-gold cursor-pointer px-5 py-2 font-pixel text-[8px]"
                data-testid="skill-queue-apply"
              >
                {t.apply}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleApply}
              className="prh-pixel-btn-gold cursor-pointer px-5 py-2 font-pixel text-[8px]"
            >
              {t.done}
            </button>
          )}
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
                        ? '#C9A353'
                        : inspectedElement,
                  }}
                >
                  <SkillIcon
                    skillId={inspectedSkill.skillId}
                    skillType={inspectedSkill.skillType}
                    iconAsset={inspectedSkill.iconAsset}
                    accentColor={
                      inspectedSkill.skillType === 'ULTIMATE_SKILL'
                        ? '#C9A353'
                        : inspectedElement
                    }
                    alt={inspectedSkill.skillName}
                    className="h-full w-full"
                  />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#F3E6C9]">
                    {inspectedSkill.skillName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-[#9AA1AD]">
                    <span
                      style={{
                        color:
                          inspectedSkill.skillType === 'ULTIMATE_SKILL'
                            ? '#C9A353'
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
                        <span className="text-[#F3E6C9] tabular-nums">
                          CD {inspectedSkill.cooldownSeconds}
                          {t.secondsSuffix}
                        </span>
                      </>
                    )}
                    {inspectedSkill.developmentStatus === 'PROVISIONAL' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#C9A353]">{t.provisional}</span>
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

            <p className="mt-2 text-[11px] leading-relaxed text-[#F3E6C9]/90">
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
                    className="inline-flex items-center gap-1.5 border border-[#303641] bg-[#12151B] px-2 py-1 text-[#9AA1AD]"
                  >
                    {status && (
                      <StatusIcon
                        category={status.statusCategory}
                        iconAsset={status.iconAsset}
                        alt={status.statusName}
                        className="h-3.5 w-3.5"
                      />
                    )}
                    <span className="text-[#F3E6C9]">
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
