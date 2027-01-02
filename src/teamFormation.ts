/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.2 Team Formation & Preset Management System
 *
 * Authoritative module for:
 *  - 5 independent Team Presets (references only — zero duplicated stats/artwork)
 *  - Canonical Rider Identity duplicate prevention (handles Shared & Independent Variants)
 *  - Player ownership & Hybrid Form unlock validation
 *  - Position assignment, replacement, swapping (preserving Form), removal & clear
 *  - Backward-compatible idempotent Auto Save + migration on localStorage
 *  - Immutable Battle Entry Snapshot creation (independent of later preset edits)
 *  - Descriptive Team Composition summary (no fabricated Team Power / synergy bonuses)
 *
 * Strictly reuses DEFAULT_FORMATION_SLOTS from battleData.ts as the single
 * source of truth for triangle coordinates & perspective scaling.
 */

import {
  DEFAULT_FORMATION_SLOTS,
  BURNING_CHURCH_STAGE,
} from './battleData';
import type { BattleSlotId } from './battleData';
import {
  ATTRIBUTE_ORDER,
  RIDER_BY_ID,
  RIDER_FORMS,
  getRiderBaseForm,
  getRiderById,
  getRiderForms,
  normalizeStarLevelValue,
  resolveCanonicalRiderId,
  resolveEffectiveFormTraits,
  resolveRiderBattleSprite,
  resolveRiderCurrentRarity,
  resolveRiderSkills,
} from './riderDatabase';
import type {
  ElementId,
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RarityId,
  RiderAttribute,
  RiderClassId,
  RiderDefinition,
  RiderFormDefinition,
  RiderStats,
} from './riderDatabase';
import {
  DEFAULT_MAX_SKILL_RESERVATIONS,
  SKILL_BY_ID,
  validateSkillReservations,
} from './skillDatabase';
import type {
  SkillDefinition,
  SkillReservationEntry,
  SkillSlotKey,
  TeamFormationSlot,
} from './skillDatabase';
import { resolveProgressionRiderId } from './progression/progressionConfig';
import { calculateCharacterStats } from './progression/statCalculator';
import { getAwakeningAbilitiesForRider } from './progression/awakeningDatabase';
import {
  getRiderEquipmentLoadout,
  resolveEquipmentLoadoutOwner,
} from './progression/equipmentDatabase';
import type { EquipmentSlot } from './progression/equipmentDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';

// =============================================================================
// TYPES & CONSTANTS
// =============================================================================

export type TeamPosition = Extract<BattleSlotId, 'P1' | 'P2' | 'P3'>;

export type TeamFormationMode = 'home' | 'prebattle';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export const TEAM_FORMATION_STORAGE_KEY = 'prh_team_presets_v1';
export const TEAM_PRESET_COUNT = 5;
export const MAX_TEAM_SIZE = 3;
export const MIN_BATTLE_TEAM_SIZE = 1;
export const MAX_PRESET_NAME_LENGTH = 20;

export const TEAM_POSITIONS: readonly TeamPosition[] = ['P1', 'P2', 'P3'];

/**
 * Display labels mapped directly onto Battlefield Standard V1.0 slots.
 * Coordinates and perspective scales always come from DEFAULT_FORMATION_SLOTS.
 */
export const TEAM_POSITION_META: Readonly<
  Record<
    TeamPosition,
    {
      readonly id: TeamPosition;
      readonly label: string;
      readonly shortLabel: string;
      readonly roleLabel: string;
    }
  >
> = {
  P1: { id: 'P1', label: 'P1 · FRONT', shortLabel: 'P1', roleLabel: 'FRONT' },
  P2: { id: 'P2', label: 'P2 · REAR UPPER', shortLabel: 'P2', roleLabel: 'REAR UPPER' },
  P3: { id: 'P3', label: 'P3 · REAR LOWER', shortLabel: 'P3', roleLabel: 'REAR LOWER' },
};

export interface TeamMemberReference {
  riderId: string;
  formId?: string | null;
}

export interface PresetSkillQueueEntry {
  readonly riderId: string;
  readonly skillId: string;
}

export interface TeamPreset {
  id: string;
  name: string;
  slots: Record<TeamPosition, TeamMemberReference | null>;
  /** Stable position-independent pre-battle Skill Queue (defaults to [] for older saves). */
  skillQueue?: PresetSkillQueueEntry[];
}

export interface TeamFormationState {
  version: 1;
  activePresetId: string;
  presets: TeamPreset[];
}

export interface SaveOperationResult {
  ok: boolean;
  error?: string;
}

export interface TeamValidationIssue {
  code:
    | 'EMPTY_TEAM'
    | 'TOO_MANY_MEMBERS'
    | 'INVALID_RIDER'
    | 'UNOWNED_RIDER'
    | 'INVALID_FORM'
    | 'LOCKED_FORM'
    | 'DUPLICATE_IDENTITY';
  position?: TeamPosition;
  riderId?: string;
  message: string;
}

export interface TeamValidationResult {
  valid: boolean;
  memberCount: number;
  issues: TeamValidationIssue[];
}

export interface TeamCompositionSummary {
  assignedCount: number;
  maxSlots: number;
  classCounts: Record<RiderClassId, number>;
  attributeCounts: Record<RiderAttribute, number>;
  activeAttributes: { attribute: RiderAttribute; count: number }[];
  /** Compatibility aliases synchronized with attributeCounts/activeAttributes. */
  elementCounts: Record<RiderAttribute, number>;
  activeElements: { element: RiderAttribute; count: number }[];
}

export interface DeployedBattleMember {
  readonly teamSlotId: TeamPosition;
  readonly riderId: string;
  readonly riderIdentityId: string;
  readonly formId: string | null;
  readonly formName: string;
  readonly level: number;
  readonly limitBreakStage?: number;
  readonly starLevel?: number;
  readonly originalRarity?: RarityId | null;
  readonly currentRarity?: RarityId | null;
  readonly resolvedStats: RiderStats;
  /** Resolved Phase 03.4.2-C Attribute snapshot for battle initialization. */
  readonly attribute?: RiderAttribute;
  /** Compatibility alias synchronized with `attribute`. */
  readonly element: ElementId;
  readonly riderClass: RiderClassId;
  readonly battleSpriteAsset: string | null;
  readonly fullArtAsset: string | null;
  readonly portraitAsset: string | null;
  readonly skillIds: {
    readonly basicAttack: string | null;
    readonly activeSkill: string | null;
    readonly ultimateSkill: string | null;
    readonly passiveSkill: string | null;
  };
  /** Phase 04.4-F immutable snapshot of Skill Levels (1..10) captured at battle entry. */
  readonly skillLevels?: Readonly<Partial<Record<SkillSlotKey, number>>>;
  /** Phase 04.4-F immutable list of unlocked Awakening IDs (requiredStar <= starLevel, ascending order). */
  readonly unlockedAwakeningIds?: readonly string[];
  /** Phase 04.4-F snapshot of equipped standard slot item instance IDs (zero inventory lookup in combat). */
  readonly equippedItemIds?: Readonly<Partial<Record<EquipmentSlot, string | null>>>;
  /** Phase 04.4-F snapshot of active Equipment Set IDs resolved once at battle entry. */
  readonly activeEquipmentSetIds?: readonly string[];
  /** Phase 04.4-F resolved Penetration (defIgnore) and Immortal (lifesteal) decimal ratios. */
  readonly equipmentSetCombatModifiers?: Readonly<{
    readonly defIgnore: number;
    readonly lifesteal: number;
  }>;
  /** Batch 04-R1/R2/R2-B/R2-C: Immutable battle-entry Card snapshot (prevents mid-battle mutation). */
  readonly signatureCardSnapshot?: Readonly<{
    readonly instanceId: string;
    readonly cardId: string;
    readonly level: number;
    readonly rank: number;
    readonly isSignatureActive: boolean;
    readonly basicAttackDmgPercent?: number;
    readonly lowHpDmgReductionPercent?: number;
    readonly highHpTargetDmgPercent?: number;
    readonly risingForceActiveDmgPercent?: number;
    readonly highHpDmgReductionPercent?: number;
    readonly onDamagedDefUpPercent?: number;
    readonly lowHpOutgoingHealPercent?: number;
    readonly tacticalLinkAllyDefUpPercent?: number;
    readonly lowHpTargetDmgPercent?: number;
    readonly firstAttackDmgReductionPercent?: number;
    readonly activeSkillSelfDefUpPercent?: number;
    readonly lowHpHealAllyDefUpPercent?: number;
    readonly battleSymphonyAllyAtkUpPercent?: number;
  }> | null;
  readonly demoHpPercent: number;
}

/**
 * Immutable battle-entry snapshot captured when clicking Start Battle.
 * Later edits to Team Presets cannot mutate an active battle session.
 */
export interface BattleEntrySnapshot {
  readonly stageId: string;
  readonly presetId: string;
  readonly presetName: string;
  readonly createdAt: number;
  readonly members: readonly DeployedBattleMember[];
  readonly teamSlots: readonly TeamFormationSlot[];
  /** Validated pre-battle Skill Queue snapshot transferred exactly once at combat init. */
  readonly initialReservations?: readonly SkillReservationEntry[];
}

export interface AssignMemberOptions {
  /** Explicitly replace an existing member with the same canonical Rider identity. */
  replaceDuplicateIdentity?: boolean;
  /** Optional custom forms registry (for isolated tests without touching production data). */
  forms?: readonly RiderFormDefinition[];
  /** Optional explicit identity map override (for isolated tests). */
  identityMap?: Readonly<Record<string, string>>;
}

export type AssignMemberResult =
  | { status: 'ASSIGNED'; preset: TeamPreset }
  | { status: 'SWAPPED'; preset: TeamPreset; swappedWith: TeamPosition }
  | { status: 'MOVED'; preset: TeamPreset; fromPosition: TeamPosition }
  | { status: 'REPLACED'; preset: TeamPreset; replacedPosition?: TeamPosition }
  | {
      status: 'DUPLICATE_IDENTITY';
      preset: TeamPreset;
      conflictPosition: TeamPosition;
      conflictRiderId: string;
      identityId: string;
      message: string;
    }
  | { status: 'UNOWNED'; preset: TeamPreset; message: string }
  | { status: 'INVALID_RIDER'; preset: TeamPreset; message: string }
  | { status: 'INVALID_FORM'; preset: TeamPreset; message: string }
  | { status: 'LOCKED_FORM'; preset: TeamPreset; message: string };

// =============================================================================
// PRESET FACTORY & HELPERS
// =============================================================================

export function getDefaultPresetName(indexZeroBased: number): string {
  return `Team ${String(indexZeroBased + 1).padStart(2, '0')}`;
}

export function getDefaultPresetId(indexZeroBased: number): string {
  return `team_${String(indexZeroBased + 1).padStart(2, '0')}`;
}

export function createEmptySlots(): Record<TeamPosition, TeamMemberReference | null> {
  return {
    P1: null,
    P2: null,
    P3: null,
  };
}

export function createEmptyPreset(indexZeroBased: number): TeamPreset {
  return {
    id: getDefaultPresetId(indexZeroBased),
    name: getDefaultPresetName(indexZeroBased),
    slots: createEmptySlots(),
    skillQueue: [],
  };
}

export function createDefaultTeamFormationState(): TeamFormationState {
  const presets = Array.from({ length: TEAM_PRESET_COUNT }, (_, idx) =>
    createEmptyPreset(idx)
  );
  return {
    version: 1,
    activePresetId: presets[0].id,
    presets,
  };
}

export function sanitizePresetName(rawName: string, fallbackName: string): string {
  const collapsed = rawName.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return fallbackName;
  }
  return collapsed.slice(0, MAX_PRESET_NAME_LENGTH);
}

export function getActivePreset(state: TeamFormationState): TeamPreset {
  return (
    state.presets.find((p) => p.id === state.activePresetId) ?? state.presets[0]
  );
}

export function countPresetMembers(preset: TeamPreset): number {
  let count = 0;
  for (const pos of TEAM_POSITIONS) {
    if (preset.slots[pos]) count++;
  }
  return count;
}

export function presetToBattleSlots(preset: TeamPreset): TeamFormationSlot[] {
  const list: TeamFormationSlot[] = [];
  for (const pos of TEAM_POSITIONS) {
    const member = preset.slots[pos];
    if (!member) continue;
    list.push({
      teamSlotId: pos,
      riderId: member.riderId,
      formId: member.formId ?? null,
    });
  }
  return list;
}

/**
 * Resolves a preset's position-independent `skillQueue` into authoritative
 * `SkillReservationEntry[]` bound to each Rider's current slot (`P1`/`P2`/`P3`).
 * Reuses `validateSkillReservations` from `skillDatabase.ts` so:
 *  - Only Active & Ultimate skills belonging to the Rider's active Form are valid
 *  - Duplicate skillId reservations are rejected
 *  - Maximum queue capacity (default 3) is enforced
 *  - Moving/swapping a Rider across P1/P2/P3 preserves its reservations
 *  - Removing a Rider or switching to a Form without that skill drops invalid entries
 */
export function resolvePresetSkillQueue(
  preset: TeamPreset,
  options?: {
    forms?: readonly RiderFormDefinition[];
    maxReservations?: number;
  }
): SkillReservationEntry[] {
  const rawQueue = Array.isArray(preset.skillQueue) ? preset.skillQueue : [];
  if (rawQueue.length === 0) {
    return [];
  }
  const forms = options?.forms ?? RIDER_FORMS;
  const maxReservations = options?.maxReservations ?? DEFAULT_MAX_SKILL_RESERVATIONS;
  const teamSlots = presetToBattleSlots(preset);

  const slotByRiderId = new Map<string, TeamFormationSlot>();
  const allowedSkillIdsBySlot: Record<string, ReadonlySet<string>> = {};
  const skillsById: Record<string, SkillDefinition> = { ...SKILL_BY_ID };

  for (const slot of teamSlots) {
    if (!slot.riderId) continue;
    const rider = getRiderById(slot.riderId);
    if (!rider) continue;
    slotByRiderId.set(rider.id, slot);
    const form = resolveMemberForm(rider.id, slot.formId, forms);
    const resolvedSkills = resolveRiderSkills(rider, form);
    const allowed = new Set<string>();
    if (resolvedSkills.activeSkill) {
      allowed.add(resolvedSkills.activeSkill.skillId);
      skillsById[resolvedSkills.activeSkill.skillId] = resolvedSkills.activeSkill;
    }
    if (resolvedSkills.ultimateSkill) {
      allowed.add(resolvedSkills.ultimateSkill.skillId);
      skillsById[resolvedSkills.ultimateSkill.skillId] = resolvedSkills.ultimateSkill;
    }
    allowedSkillIdsBySlot[slot.teamSlotId] = allowed;
  }

  const candidateEntries: SkillReservationEntry[] = [];
  rawQueue.forEach((entry, idx) => {
    if (
      !entry ||
      typeof entry.riderId !== 'string' ||
      typeof entry.skillId !== 'string'
    ) {
      return;
    }
    const slot = slotByRiderId.get(entry.riderId);
    if (!slot) {
      return;
    }
    candidateEntries.push({
      teamSlotId: slot.teamSlotId,
      riderId: entry.riderId,
      skillId: entry.skillId,
      reservationOrder: idx + 1,
    });
  });

  return validateSkillReservations(
    candidateEntries,
    teamSlots,
    maxReservations,
    skillsById,
    allowedSkillIdsBySlot
  ).sanitized;
}

/**
 * Returns sanitized position-independent `{ riderId, skillId }[]` entries
 * valid for the given preset's current team composition and Forms.
 */
export function sanitizePresetSkillQueue(
  preset: TeamPreset,
  entries: readonly { readonly riderId: string; readonly skillId: string }[],
  options?: {
    forms?: readonly RiderFormDefinition[];
    maxReservations?: number;
  }
): PresetSkillQueueEntry[] {
  const tempPreset: TeamPreset = {
    ...preset,
    skillQueue: entries.map((e) => ({ riderId: e.riderId, skillId: e.skillId })),
  };
  return resolvePresetSkillQueue(tempPreset, options).map((entry) => ({
    riderId: entry.riderId,
    skillId: entry.skillId,
  }));
}

/**
 * Updates a preset's saved pre-battle Skill Queue with authoritative validation.
 */
export function updatePresetSkillQueue(
  preset: TeamPreset,
  entries: readonly { readonly riderId: string; readonly skillId: string }[],
  options?: {
    forms?: readonly RiderFormDefinition[];
    maxReservations?: number;
  }
): TeamPreset {
  return {
    ...preset,
    skillQueue: sanitizePresetSkillQueue(preset, entries, options),
  };
}

export function findMemberPosition(
  preset: TeamPreset,
  riderId: string
): TeamPosition | null {
  for (const pos of TEAM_POSITIONS) {
    if (preset.slots[pos]?.riderId === riderId) {
      return pos;
    }
  }
  return null;
}

// =============================================================================
// CANONICAL RIDER IDENTITY RESOLUTION (CRITICAL DUPLICATE GUARD)
// =============================================================================

/**
 * Resolves the canonical Rider Identity ID for a collectible Rider ID.
 * Never infers identity from display names.
 *
 *  - Independent collectible variants (e.g. linked via RIDER_FORMS
 *    formType === 'INDEPENDENT_VARIANT') walk back to their root parentRiderId.
 *  - Shared Unlockable Forms share the parent Rider ID directly.
 *  - Cycle-safe traversal ensures corrupted links cannot loop infinitely.
 */
export function resolveRiderIdentityId(
  riderId: string,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS,
  identityMap?: Readonly<Record<string, string>>
): string {
  const canonicalId = resolveCanonicalRiderId(riderId);
  if (identityMap && identityMap[canonicalId]) {
    return identityMap[canonicalId];
  }

  // Build reverse lookup: independentRiderId -> parentRiderId
  const parentByVariant = new Map<string, string>();
  for (const form of forms) {
    if (
      form.formType === 'INDEPENDENT_VARIANT' &&
      form.independentRiderId &&
      form.parentRiderId
    ) {
      parentByVariant.set(form.independentRiderId, form.parentRiderId);
    }
  }

  let current = canonicalId;
  const visited = new Set<string>([current]);
  while (parentByVariant.has(current)) {
    const parent = parentByVariant.get(current)!;
    if (visited.has(parent)) {
      break;
    }
    visited.add(parent);
    current = parent;
  }

  return identityMap?.[current] ?? current;
}

// =============================================================================
// OWNERSHIP & HYBRID FORM VALIDATION
// =============================================================================

export function isRiderOwned(
  riderId: string,
  roster: PlayerRosterSaveData
): boolean {
  const record = roster.ownedRiders[riderId];
  return record?.ownershipStatus === 'OWNED';
}

export function getOwnedRiderRecord(
  riderId: string,
  roster: PlayerRosterSaveData
): PlayerRiderRecord | null {
  const record = roster.ownedRiders[riderId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return null;
  }
  return record;
}

export function isFormUnlockedForPlayer(
  form: RiderFormDefinition,
  roster: PlayerRosterSaveData
): boolean {
  if (form.formType === 'BASE_FORM') {
    return isRiderOwned(form.parentRiderId, roster);
  }

  if (form.formType === 'INDEPENDENT_VARIANT') {
    if (!form.independentRiderId) return false;
    return isRiderOwned(form.independentRiderId, roster);
  }

  // UNLOCKABLE_FORM shares parent ownership and requires explicit unlock record
  if (
    form.availabilityStatus === 'COMING_SOON' ||
    form.availabilityStatus === 'LOCKED'
  ) {
    return false;
  }
  const parentRecord = getOwnedRiderRecord(form.parentRiderId, roster);
  if (!parentRecord || !Array.isArray(parentRecord.unlockedForms)) {
    return false;
  }
  return (
    parentRecord.unlockedForms.includes(form.formId) ||
    parentRecord.unlockedForms.includes(form.formName)
  );
}

export function resolveMemberForm(
  riderId: string,
  formId: string | null | undefined,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): RiderFormDefinition | null {
  if (formId) {
    const matched = forms.find(
      (f) => f.formId === formId && f.parentRiderId === riderId
    );
    if (matched) return matched;
  }
  return getRiderBaseForm(riderId, forms) ?? null;
}

export function resolveFormStats(
  rider: RiderDefinition,
  form: RiderFormDefinition | null
): RiderStats {
  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : rider;

  if (!form?.statOverrides) {
    return { ...sourceRider.baseStats };
  }
  return {
    ...sourceRider.baseStats,
    ...form.statOverrides,
  };
}

// =============================================================================
// TEAM VALIDATION
// =============================================================================

export function validateTeamPreset(
  preset: TeamPreset,
  roster: PlayerRosterSaveData,
  options?: {
    forms?: readonly RiderFormDefinition[];
    identityMap?: Readonly<Record<string, string>>;
    requireMinOne?: boolean;
  }
): TeamValidationResult {
  const forms = options?.forms ?? RIDER_FORMS;
  const requireMinOne = options?.requireMinOne ?? true;
  const issues: TeamValidationIssue[] = [];
  const seenIdentities = new Map<string, TeamPosition>();
  let memberCount = 0;

  for (const pos of TEAM_POSITIONS) {
    const member = preset.slots[pos];
    if (!member) continue;
    memberCount++;

    const rider = getRiderById(member.riderId);
    if (!rider) {
      issues.push({
        code: 'INVALID_RIDER',
        position: pos,
        riderId: member.riderId,
        message: `${pos}: Rider "${member.riderId}" no longer exists.`,
      });
      continue;
    }

    if (!isRiderOwned(rider.id, roster)) {
      issues.push({
        code: 'UNOWNED_RIDER',
        position: pos,
        riderId: rider.id,
        message: `${pos}: ${rider.name} is not owned.`,
      });
      continue;
    }

    if (member.formId) {
      const explicitForm = forms.find(
        (f) => f.formId === member.formId && f.parentRiderId === rider.id
      );
      if (!explicitForm) {
        issues.push({
          code: 'INVALID_FORM',
          position: pos,
          riderId: rider.id,
          message: `${pos}: Selected Form is invalid for ${rider.name}.`,
        });
      } else if (!isFormUnlockedForPlayer(explicitForm, roster)) {
        issues.push({
          code: 'LOCKED_FORM',
          position: pos,
          riderId: rider.id,
          message: `${pos}: ${explicitForm.formName} is locked.`,
        });
      }
    }

    const identityId = resolveRiderIdentityId(
      rider.id,
      forms,
      options?.identityMap
    );
    const existingPos = seenIdentities.get(identityId);
    if (existingPos) {
      issues.push({
        code: 'DUPLICATE_IDENTITY',
        position: pos,
        riderId: rider.id,
        message: `${rider.name} shares the same Rider identity as ${existingPos}.`,
      });
    } else {
      seenIdentities.set(identityId, pos);
    }
  }

  if (requireMinOne && memberCount < MIN_BATTLE_TEAM_SIZE) {
    issues.push({
      code: 'EMPTY_TEAM',
      message: 'Assign at least 1 owned Rider to start battle.',
    });
  }

  if (memberCount > MAX_TEAM_SIZE) {
    issues.push({
      code: 'TOO_MANY_MEMBERS',
      message: `Maximum ${MAX_TEAM_SIZE} Riders allowed per team.`,
    });
  }

  return {
    valid: issues.length === 0,
    memberCount,
    issues,
  };
}

// =============================================================================
// PURE TEAM OPERATIONS (ASSIGN / SWAP / MOVE / FORM / REMOVE / RENAME / CLEAR)
// =============================================================================

export function assignMemberToSlot(
  preset: TeamPreset,
  targetPosition: TeamPosition,
  riderId: string,
  formId: string | null | undefined,
  roster: PlayerRosterSaveData,
  options?: AssignMemberOptions
): AssignMemberResult {
  const forms = options?.forms ?? RIDER_FORMS;
  const rider = getRiderById(riderId);
  if (!rider) {
    return {
      status: 'INVALID_RIDER',
      preset,
      message: 'Rider not found in database.',
    };
  }

  if (!isRiderOwned(rider.id, roster)) {
    return {
      status: 'UNOWNED',
      preset,
      message: `${rider.name} is locked and cannot be assigned.`,
    };
  }

  const resolvedForm = resolveMemberForm(rider.id, formId, forms);
  if (formId && !forms.some((f) => f.formId === formId && f.parentRiderId === rider.id)) {
    return {
      status: 'INVALID_FORM',
      preset,
      message: `Selected Form is not valid for ${rider.name}.`,
    };
  }

  if (resolvedForm && !isFormUnlockedForPlayer(resolvedForm, roster)) {
    return {
      status: 'LOCKED_FORM',
      preset,
      message: `${resolvedForm.formName} is currently locked.`,
    };
  }

  const normalizedFormId = resolvedForm?.formId ?? null;
  const existingExactPos = findMemberPosition(preset, rider.id);

  // If the exact same Rider ID is already placed in another slot -> Move or Swap cleanly!
  if (existingExactPos && existingExactPos !== targetPosition) {
    const movingMember = preset.slots[existingExactPos]!;
    const destinationMember = preset.slots[targetPosition];
    const nextSlots: Record<TeamPosition, TeamMemberReference | null> = {
      ...preset.slots,
      [targetPosition]: {
        riderId: movingMember.riderId,
        // Preserve existing Form unless caller explicitly requested a different one
        formId: formId !== undefined ? normalizedFormId : (movingMember.formId ?? normalizedFormId),
      },
      [existingExactPos]: destinationMember ? { ...destinationMember } : null,
    };
    const nextPreset: TeamPreset = { ...preset, slots: nextSlots };
    const validatedPreset = {
      ...nextPreset,
      skillQueue: sanitizePresetSkillQueue(nextPreset, nextPreset.skillQueue ?? [], { forms }),
    };
    return destinationMember
      ? { status: 'SWAPPED', preset: validatedPreset, swappedWith: existingExactPos }
      : { status: 'MOVED', preset: validatedPreset, fromPosition: existingExactPos };
  }

  // Canonical identity duplicate check against all OTHER positions
  const incomingIdentity = resolveRiderIdentityId(
    rider.id,
    forms,
    options?.identityMap
  );
  for (const pos of TEAM_POSITIONS) {
    if (pos === targetPosition) continue;
    const other = preset.slots[pos];
    if (!other) continue;
    const otherIdentity = resolveRiderIdentityId(
      other.riderId,
      forms,
      options?.identityMap
    );
    if (otherIdentity === incomingIdentity) {
      if (!options?.replaceDuplicateIdentity) {
        const conflictRider = getRiderById(other.riderId);
        return {
          status: 'DUPLICATE_IDENTITY',
          preset,
          conflictPosition: pos,
          conflictRiderId: other.riderId,
          identityId: incomingIdentity,
          message: `${conflictRider?.name ?? other.riderId} is already assigned at ${pos}. Same Rider identity cannot occupy two slots.`,
        };
      }
      // Explicit replacement: clear conflicting slot and place new member at target
      const nextSlots: Record<TeamPosition, TeamMemberReference | null> = {
        ...preset.slots,
        [pos]: null,
        [targetPosition]: {
          riderId: rider.id,
          formId: normalizedFormId,
        },
      };
      const nextReplacedPreset: TeamPreset = { ...preset, slots: nextSlots };
      return {
        status: 'REPLACED',
        preset: {
          ...nextReplacedPreset,
          skillQueue: sanitizePresetSkillQueue(
            nextReplacedPreset,
            nextReplacedPreset.skillQueue ?? [],
            { forms }
          ),
        },
        replacedPosition: pos,
      };
    }
  }

  const hadPrevious = preset.slots[targetPosition] !== null;
  const nextSlots: Record<TeamPosition, TeamMemberReference | null> = {
    ...preset.slots,
    [targetPosition]: {
      riderId: rider.id,
      formId: normalizedFormId,
    },
  };
  const nextPreset: TeamPreset = { ...preset, slots: nextSlots };
  return {
    status: hadPrevious ? 'REPLACED' : 'ASSIGNED',
    preset: {
      ...nextPreset,
      skillQueue: sanitizePresetSkillQueue(nextPreset, nextPreset.skillQueue ?? [], { forms }),
    },
  };
}

export function changeSlotForm(
  preset: TeamPreset,
  position: TeamPosition,
  formId: string,
  roster: PlayerRosterSaveData,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): { ok: boolean; preset: TeamPreset; error?: string } {
  const member = preset.slots[position];
  if (!member) {
    return { ok: false, preset, error: 'Position is empty.' };
  }
  const form = forms.find(
    (f) => f.formId === formId && f.parentRiderId === member.riderId
  );
  if (!form) {
    return { ok: false, preset, error: 'Form does not belong to this Rider.' };
  }
  if (!isFormUnlockedForPlayer(form, roster)) {
    return { ok: false, preset, error: `${form.formName} is locked.` };
  }
  const nextPreset: TeamPreset = {
    ...preset,
    slots: {
      ...preset.slots,
      [position]: {
        ...member,
        formId: form.formId,
      },
    },
  };
  return {
    ok: true,
    preset: {
      ...nextPreset,
      skillQueue: sanitizePresetSkillQueue(nextPreset, nextPreset.skillQueue ?? [], { forms }),
    },
  };
}

export function removeMemberFromSlot(
  preset: TeamPreset,
  position: TeamPosition
): TeamPreset {
  if (!preset.slots[position]) {
    return preset;
  }
  const nextPreset: TeamPreset = {
    ...preset,
    slots: {
      ...preset.slots,
      [position]: null,
    },
  };
  return {
    ...nextPreset,
    skillQueue: sanitizePresetSkillQueue(nextPreset, nextPreset.skillQueue ?? []),
  };
}

export function clearTeamPreset(preset: TeamPreset): TeamPreset {
  return {
    ...preset,
    slots: createEmptySlots(),
    skillQueue: [],
  };
}

export function renameTeamPreset(
  preset: TeamPreset,
  newName: string,
  presetIndex: number
): TeamPreset {
  return {
    ...preset,
    name: sanitizePresetName(newName, getDefaultPresetName(presetIndex)),
  };
}

export function updatePresetInState(
  state: TeamFormationState,
  updatedPreset: TeamPreset
): TeamFormationState {
  return {
    ...state,
    presets: state.presets.map((p) =>
      p.id === updatedPreset.id ? updatedPreset : p
    ),
  };
}

// =============================================================================
// TEAM COMPOSITION SUMMARY (DESCRIPTIVE ONLY — NO TEAM POWER / SYNERGY)
// =============================================================================

export function computeTeamComposition(
  preset: TeamPreset,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): TeamCompositionSummary {
  const classCounts: Record<RiderClassId, number> = {
    DPS: 0,
    TANK: 0,
    SUPPORT: 0,
  };
  const attributeCounts: Record<RiderAttribute, number> = {
    FORCE: 0,
    TECH: 0,
    NATURE: 0,
    COSMIC: 0,
    MYSTIC: 0,
  };
  let assignedCount = 0;

  for (const pos of TEAM_POSITIONS) {
    const member = preset.slots[pos];
    if (!member) continue;
    const rider = getRiderById(member.riderId);
    if (!rider) continue;

    assignedCount++;
    const form = resolveMemberForm(rider.id, member.formId, forms);
    const effective = form
      ? resolveEffectiveFormTraits(rider, form)
      : { attribute: rider.attribute, element: rider.attribute, riderClass: rider.class };

    classCounts[effective.riderClass]++;
    attributeCounts[effective.attribute]++;
  }

  const activeAttributes = ATTRIBUTE_ORDER.filter((attr) => attributeCounts[attr] > 0).map(
    (attribute) => ({ attribute, count: attributeCounts[attribute] })
  );
  const activeElements = activeAttributes.map((entry) => ({
    element: entry.attribute,
    count: entry.count,
  }));

  return {
    assignedCount,
    maxSlots: MAX_TEAM_SIZE,
    classCounts,
    attributeCounts,
    activeAttributes,
    elementCounts: attributeCounts,
    activeElements,
  };
}

// =============================================================================
// AUTO SAVE & IDEMPOTENT BACKWARD-COMPATIBLE MIGRATION
// =============================================================================

function normalizeMemberRef(
  raw: unknown,
  roster: PlayerRosterSaveData,
  forms: readonly RiderFormDefinition[]
): TeamMemberReference | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as { riderId?: unknown; formId?: unknown };
  if (typeof obj.riderId !== 'string' || !obj.riderId.trim()) {
    return null;
  }
  const canonicalId = resolveCanonicalRiderId(obj.riderId);
  if (!RIDER_BY_ID[canonicalId]) {
    return null;
  }
  // Never keep unowned Riders silently active after migration
  if (!isRiderOwned(canonicalId, roster)) {
    return null;
  }
  const rawFormId = typeof obj.formId === 'string' && obj.formId.trim() ? obj.formId : null;
  const resolvedForm = resolveMemberForm(canonicalId, rawFormId, forms);
  const safeFormId =
    resolvedForm && isFormUnlockedForPlayer(resolvedForm, roster)
      ? resolvedForm.formId
      : getRiderBaseForm(canonicalId, forms)?.formId ?? null;

  return {
    riderId: canonicalId,
    formId: safeFormId,
  };
}

/**
 * Pure migration helper (testable independently of window.localStorage).
 * Accepts raw parsed JSON (or null/older shape) and returns a valid
 * TeamFormationState containing exactly 5 independent presets.
 *
 * Strictly does NOT auto-grant Riders or invent default Kuuga/Agito/Ryuki teams.
 */
export function migrateTeamFormationData(
  raw: unknown,
  roster: PlayerRosterSaveData,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): TeamFormationState {
  const defaults = createDefaultTeamFormationState();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const parsed = raw as {
    activePresetId?: unknown;
    presets?: unknown;
    legacyTeam?: unknown;
  };

  // Case 1: Existing v1 presets array (idempotent preservation)
  if (Array.isArray(parsed.presets)) {
    const rawPresets: unknown[] = parsed.presets;
    const presets: TeamPreset[] = defaults.presets.map((defaultPreset, idx) => {
      const candidate = rawPresets[idx] as
        | {
            id?: unknown;
            name?: unknown;
            slots?: Record<string, unknown>;
            skillQueue?: unknown;
          }
        | undefined;

      if (!candidate || typeof candidate !== 'object') {
        return defaultPreset;
      }

      const id =
        typeof candidate.id === 'string' && candidate.id.trim()
          ? candidate.id
          : defaultPreset.id;
      const name =
        typeof candidate.name === 'string'
          ? sanitizePresetName(candidate.name, defaultPreset.name)
          : defaultPreset.name;

      const slots = createEmptySlots();
      const seenIdentities = new Set<string>();
      const rawSlots = candidate.slots && typeof candidate.slots === 'object' ? candidate.slots : {};

      // Support both P1/P2/P3 and conceptual front/rearUpper/rearLower keys
      const keyMap: Record<TeamPosition, string[]> = {
        P1: ['P1', 'front'],
        P2: ['P2', 'rearUpper'],
        P3: ['P3', 'rearLower'],
      };

      for (const pos of TEAM_POSITIONS) {
        const rawEntry = keyMap[pos]
          .map((k) => (rawSlots as Record<string, unknown>)[k])
          .find((v) => v !== undefined);
        const normalized = normalizeMemberRef(rawEntry, roster, forms);
        if (!normalized) continue;

        const identityId = resolveRiderIdentityId(normalized.riderId, forms);
        if (seenIdentities.has(identityId)) continue;
        seenIdentities.add(identityId);
        slots[pos] = normalized;
      }

      const rawQueue = Array.isArray(candidate.skillQueue)
        ? candidate.skillQueue.filter(
            (q): q is { riderId: string; skillId: string } =>
              Boolean(q) &&
              typeof q === 'object' &&
              typeof (q as { riderId?: unknown }).riderId === 'string' &&
              typeof (q as { skillId?: unknown }).skillId === 'string'
          )
        : [];
      const basePreset: TeamPreset = { id, name, slots, skillQueue: [] };
      const skillQueue = sanitizePresetSkillQueue(basePreset, rawQueue, { forms });

      return { id, name, slots, skillQueue };
    });

    const activeExists = presets.some((p) => p.id === parsed.activePresetId);
    return {
      version: 1,
      activePresetId: activeExists ? (parsed.activePresetId as string) : presets[0].id,
      presets,
    };
  }

  // Case 2: Optional older save with a single legacy team array
  if (Array.isArray(parsed.legacyTeam)) {
    const first = createEmptyPreset(0);
    const seenIdentities = new Set<string>();
    parsed.legacyTeam.slice(0, MAX_TEAM_SIZE).forEach((item, idx) => {
      const pos = TEAM_POSITIONS[idx];
      if (!pos) return;
      const normalized = normalizeMemberRef(item, roster, forms);
      if (!normalized) return;
      const identityId = resolveRiderIdentityId(normalized.riderId, forms);
      if (seenIdentities.has(identityId)) return;
      seenIdentities.add(identityId);
      first.slots[pos] = normalized;
    });
    const presets = defaults.presets.map((p, i) => (i === 0 ? first : p));
    return {
      version: 1,
      activePresetId: presets[0].id,
      presets,
    };
  }

  return defaults;
}

export function loadTeamFormationState(
  roster: PlayerRosterSaveData
): TeamFormationState {
  if (typeof window === 'undefined') {
    return createDefaultTeamFormationState();
  }
  try {
    const raw = window.localStorage.getItem(TEAM_FORMATION_STORAGE_KEY);
    if (!raw) {
      return createDefaultTeamFormationState();
    }
    return migrateTeamFormationData(JSON.parse(raw), roster);
  } catch {
    return createDefaultTeamFormationState();
  }
}

export function saveTeamFormationState(
  state: TeamFormationState
): SaveOperationResult {
  if (typeof window === 'undefined') {
    return { ok: true };
  }
  try {
    const payload: TeamFormationState = {
      version: 1,
      activePresetId: state.activePresetId,
      presets: state.presets.slice(0, TEAM_PRESET_COUNT),
    };
    window.localStorage.setItem(
      TEAM_FORMATION_STORAGE_KEY,
      JSON.stringify(payload)
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to write save data.',
    };
  }
}

// =============================================================================
// BATTLE ENTRY SNAPSHOT RESOLVER
// =============================================================================

export interface BuildSnapshotResult {
  ok: boolean;
  snapshot?: BattleEntrySnapshot;
  validation: TeamValidationResult;
}

/**
 * Validates the active Team Preset and constructs an immutable BattleEntrySnapshot
 * using authoritative Rider, Ownership, Form, and Skill databases.
 */
export function buildBattleEntrySnapshot(
  preset: TeamPreset,
  roster: PlayerRosterSaveData,
  options?: {
    stageId?: string;
    forms?: readonly RiderFormDefinition[];
    identityMap?: Readonly<Record<string, string>>;
    inventory?: Pick<PlayerInventoryState, 'equipmentInstances' | 'signatureCardInstances'> | null;
  }
): BuildSnapshotResult {
  const forms = options?.forms ?? RIDER_FORMS;
  const validation = validateTeamPreset(preset, roster, {
    forms,
    identityMap: options?.identityMap,
    requireMinOne: true,
  });

  if (!validation.valid) {
    return { ok: false, validation };
  }

  const members: DeployedBattleMember[] = [];
  const teamSlots: TeamFormationSlot[] = [];

  for (const pos of TEAM_POSITIONS) {
    const ref = preset.slots[pos];
    if (!ref) continue;
    const rider = getRiderById(ref.riderId);
    const record = getOwnedRiderRecord(ref.riderId, roster);
    if (!rider || !record) continue;

    const form = resolveMemberForm(rider.id, ref.formId, forms);
    const effective = form
      ? resolveEffectiveFormTraits(rider, form)
      : {
          attribute: rider.attribute,
          element: rider.attribute,
          riderClass: rider.class,
          fullArt: rider.assets.fullArt,
          portrait: rider.assets.portrait,
        };
    const progressionRiderId = resolveProgressionRiderId(rider.id, form, forms);
    const progressionRecord = roster.ownedRiders[progressionRiderId] ?? record;
    const sourceRider =
      form?.formType === 'INDEPENDENT_VARIANT' &&
      form.independentRiderId &&
      RIDER_BY_ID[form.independentRiderId]
        ? RIDER_BY_ID[form.independentRiderId]
        : rider;
    const originalRarity = sourceRider.rarity;
    const currentRarity = resolveRiderCurrentRarity(rider, roster, form);
    const starLevel = normalizeStarLevelValue(progressionRecord.starLevel);
    const equipmentOwner = options?.inventory
      ? resolveEquipmentLoadoutOwner(rider.id, form?.formId ?? null)
      : null;
    const equipmentLoadout = options?.inventory
      ? getRiderEquipmentLoadout(roster, rider.id, form?.formId ?? null)
      : null;
    const statCalc = calculateCharacterStats(rider, {
      form,
      level: progressionRecord.level,
      limitBreakStage: progressionRecord.limitBreakStage,
      originalRarity,
      currentRarity,
      starLevel,
      equipmentLoadout,
      inventory: options?.inventory ?? null,
      collectibleId: equipmentOwner?.collectibleId ?? progressionRiderId,
    });
    const resolvedStats: RiderStats = { ...statCalc.finalStats };
    const resolvedSkills = resolveRiderSkills(rider, form);
    const sprite = resolveRiderBattleSprite(rider.id, form?.formId ?? null, 'idle');
    const placement = DEFAULT_FORMATION_SLOTS[pos];

    const resolvedSkillLevels: Readonly<Partial<Record<SkillSlotKey, number>>> = Object.freeze({
      basicAttack:
        typeof progressionRecord.skillLevels?.basicAttack === 'number' &&
        Number.isFinite(progressionRecord.skillLevels.basicAttack) &&
        progressionRecord.skillLevels.basicAttack >= 1
          ? Math.min(10, Math.floor(progressionRecord.skillLevels.basicAttack))
          : 1,
      activeSkill:
        typeof progressionRecord.skillLevels?.activeSkill === 'number' &&
        Number.isFinite(progressionRecord.skillLevels.activeSkill) &&
        progressionRecord.skillLevels.activeSkill >= 1
          ? Math.min(10, Math.floor(progressionRecord.skillLevels.activeSkill))
          : 1,
      ultimateSkill:
        typeof progressionRecord.skillLevels?.ultimateSkill === 'number' &&
        Number.isFinite(progressionRecord.skillLevels.ultimateSkill) &&
        progressionRecord.skillLevels.ultimateSkill >= 1
          ? Math.min(10, Math.floor(progressionRecord.skillLevels.ultimateSkill))
          : 1,
      passiveSkill:
        typeof progressionRecord.skillLevels?.passiveSkill === 'number' &&
        Number.isFinite(progressionRecord.skillLevels.passiveSkill) &&
        progressionRecord.skillLevels.passiveSkill >= 1
          ? Math.min(10, Math.floor(progressionRecord.skillLevels.passiveSkill))
          : 1,
    });
    const unlockedAwakeningIds: readonly string[] = Object.freeze(
      getAwakeningAbilitiesForRider(
        equipmentOwner?.collectibleId ?? progressionRiderId,
        undefined,
        form?.formId ?? null
      )
        .filter((def) => def.requiredStar <= starLevel)
        .slice()
        .sort((a, b) => a.requiredStar - b.requiredStar || a.awakeningTier - b.awakeningTier)
        .map((def) => def.awakeningId)
    );
    const equippedItemIds: Readonly<Partial<Record<EquipmentSlot, string | null>>> | undefined =
      equipmentLoadout
        ? Object.freeze({
            weapon: equipmentLoadout.weapon ?? null,
            armor: equipmentLoadout.armor ?? null,
            accessory: equipmentLoadout.accessory ?? null,
            boots: equipmentLoadout.boots ?? null,
          })
        : undefined;
    const activeEquipmentSetIds: readonly string[] | undefined =
      statCalc.layers.equipmentSetResolution
        ? Object.freeze(
            statCalc.layers.equipmentSetResolution.activeSets.map((s) => s.setId)
          )
        : undefined;
    const equipmentSetCombatModifiers = Object.freeze({
      defIgnore: statCalc.layers.equipmentSetCombatModifiers.defIgnore,
      lifesteal: statCalc.layers.equipmentSetCombatModifiers.lifesteal,
    });

    members.push({
      teamSlotId: pos,
      riderId: rider.id,
      riderIdentityId: resolveRiderIdentityId(rider.id, forms, options?.identityMap),
      formId: form?.formId ?? null,
      formName: form?.formName ?? rider.baseForm,
      level: statCalc.level,
      limitBreakStage: statCalc.limitBreakStage,
      starLevel: statCalc.starLevel,
      originalRarity: statCalc.originalRarity,
      currentRarity: statCalc.currentRarity,
      resolvedStats,
      attribute: effective.attribute,
      element: effective.attribute,
      riderClass: effective.riderClass,
      battleSpriteAsset: sprite?.assetPath ?? null,
      fullArtAsset: effective.fullArt ?? null,
      portraitAsset: effective.portrait ?? effective.fullArt ?? null,
      skillIds: {
        basicAttack: resolvedSkills.basicAttack?.skillId ?? null,
        activeSkill: resolvedSkills.activeSkill?.skillId ?? null,
        ultimateSkill: resolvedSkills.ultimateSkill?.skillId ?? null,
        passiveSkill: resolvedSkills.passiveSkill?.skillId ?? null,
      },
      skillLevels: resolvedSkillLevels,
      unlockedAwakeningIds,
      equippedItemIds,
      activeEquipmentSetIds,
      equipmentSetCombatModifiers,
      signatureCardSnapshot: statCalc.layers.signatureCardEffect
        ? Object.freeze({
            instanceId: statCalc.layers.signatureCardEffect.instanceId,
            cardId: statCalc.layers.signatureCardEffect.cardId,
            level: statCalc.layers.signatureCardEffect.level,
            rank: statCalc.layers.signatureCardEffect.rank,
            isSignatureActive: statCalc.layers.signatureCardEffect.isSignatureActive,
            basicAttackDmgPercent: statCalc.layers.signatureCardEffect.totalModifiers.basicAttackDmgPercent ?? 0,
            lowHpDmgReductionPercent: statCalc.layers.signatureCardEffect.totalModifiers.lowHpDmgReductionPercent ?? 0,
            highHpTargetDmgPercent: statCalc.layers.signatureCardEffect.totalModifiers.highHpTargetDmgPercent ?? 0,
            risingForceActiveDmgPercent: statCalc.layers.signatureCardEffect.totalModifiers.risingForceActiveDmgPercent ?? 0,
            highHpDmgReductionPercent: statCalc.layers.signatureCardEffect.totalModifiers.highHpDmgReductionPercent ?? 0,
            onDamagedDefUpPercent: statCalc.layers.signatureCardEffect.totalModifiers.onDamagedDefUpPercent ?? 0,
            lowHpOutgoingHealPercent: statCalc.layers.signatureCardEffect.totalModifiers.lowHpOutgoingHealPercent ?? 0,
            tacticalLinkAllyDefUpPercent: statCalc.layers.signatureCardEffect.totalModifiers.tacticalLinkAllyDefUpPercent ?? 0,
            lowHpTargetDmgPercent: statCalc.layers.signatureCardEffect.totalModifiers.lowHpTargetDmgPercent ?? 0,
            firstAttackDmgReductionPercent: statCalc.layers.signatureCardEffect.totalModifiers.firstAttackDmgReductionPercent ?? 0,
            activeSkillSelfDefUpPercent: statCalc.layers.signatureCardEffect.totalModifiers.activeSkillSelfDefUpPercent ?? 0,
            lowHpHealAllyDefUpPercent: statCalc.layers.signatureCardEffect.totalModifiers.lowHpHealAllyDefUpPercent ?? 0,
            battleSymphonyAllyAtkUpPercent: statCalc.layers.signatureCardEffect.totalModifiers.battleSymphonyAllyAtkUpPercent ?? 0,
          })
        : null,
      // Demonstration visual HP state only — never written back to progression
      demoHpPercent: placement.demoHpPercent,
    });

    teamSlots.push({
      teamSlotId: pos,
      riderId: rider.id,
      formId: form?.formId ?? null,
    });
  }

  const initialReservations = Object.freeze(
    resolvePresetSkillQueue(preset, { forms })
  );

  return {
    ok: true,
    validation,
    snapshot: {
      stageId: options?.stageId ?? BURNING_CHURCH_STAGE.stageId,
      presetId: preset.id,
      presetName: preset.name,
      createdAt: Date.now(),
      members,
      teamSlots,
      initialReservations,
    },
  };
}

/** Convenience helper returning resolved selectable forms for a Rider slot */
export function getSlotAvailableForms(
  riderId: string,
  roster: PlayerRosterSaveData,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): { form: RiderFormDefinition; unlocked: boolean }[] {
  return getRiderForms(riderId, forms).map((form) => ({
    form,
    unlocked: isFormUnlockedForPlayer(form, roster),
  }));
}

/** Re-export helpful types for callers */
export type { SkillDefinition };
