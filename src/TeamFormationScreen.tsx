/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTRIBUTES,
  ATTRIBUTE_ORDER,
  CLASS_ORDER,
  RARITIES,
  RARITY_ORDER,
  RIDER_BY_ID,
  RIDER_CLASSES,
  RIDER_DATABASE,
  getRaritySortPriority,
  getRiderById,
  migrateAttributeFilter,
  resolveEffectiveFormTraits,
  resolveRiderCurrentRarity,
  resolveRiderStarLevel,
} from './riderDatabase';
import type {
  PlayerRosterSaveData,
  RarityId,
  RiderAttribute,
  RiderClassId,
  RiderDefinition,
} from './riderDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import {
  BURNING_CHURCH_STAGE,
  DEFAULT_FORMATION_SLOTS,
  PLAYER_SLOT_ORDER,
  resolveGroundAnchor,
} from './battleData';
import { BattleSprite } from './BattleSprite';
import { RarityFrame } from './RarityFrame';
import { AttributeIcon } from './AttributeIcon';
import { PixelClassIcon, PixelLockIcon } from './RiderCard';
import { StarRatingRow } from './StarEnhancementModal';
import SkillReservationModal from './SkillReservationModal';
import { DEFAULT_MAX_SKILL_RESERVATIONS } from './skillDatabase';
import type { SkillReservationEntry } from './skillDatabase';
import { UI_STRINGS, useLanguage } from './i18n';
import {
  MAX_PRESET_NAME_LENGTH,
  TEAM_POSITION_META,
  assignMemberToSlot,
  buildBattleEntrySnapshot,
  changeSlotForm,
  clearTeamPreset,
  computeTeamComposition,
  countPresetMembers,
  findMemberPosition,
  getActivePreset,
  getDefaultPresetName,
  getOwnedRiderRecord,
  getSlotAvailableForms,
  isRiderOwned,
  presetToBattleSlots,
  removeMemberFromSlot,
  renameTeamPreset,
  resolveMemberForm,
  resolvePresetSkillQueue,
  updatePresetInState,
  updatePresetSkillQueue,
  validateTeamPreset,
} from './teamFormation';
import type {
  AutoSaveStatus,
  BattleEntrySnapshot,
  TeamFormationMode,
  TeamFormationState,
  TeamPosition,
  TeamPreset,
} from './teamFormation';

export interface TeamFormationScreenProps {
  mode: TeamFormationMode;
  stageId?: string;
  stageCode?: string;
  stageName?: string;
  roster: PlayerRosterSaveData;
  inventory?: Pick<PlayerInventoryState, 'equipmentInstances'> | null;
  teamState: TeamFormationState;
  saveStatus: AutoSaveStatus;
  saveError: string | null;
  onUpdateTeamState: (next: TeamFormationState) => void;
  onRetrySave: () => void;
  onBack: () => void;
  onStartBattle: (snapshot: BattleEntrySnapshot) => void;
}

type OwnershipFilter = 'OWNED' | 'ALL';

interface DuplicateConflictState {
  targetPosition: TeamPosition;
  incomingRiderId: string;
  conflictPosition: TeamPosition;
  conflictRiderId: string;
  message: string;
}

/** Ordered left-to-right to reflect rear-to-front visual depth cleanly. */
const SLOT_DISPLAY_ORDER: readonly TeamPosition[] = ['P2', 'P1', 'P3'];

// =============================================================================
// REUSABLE SUB-COMPONENTS
// =============================================================================

function FullArtSlotSilhouette() {
  return (
    <svg
      viewBox="0 0 64 112"
      className="h-[60%] w-auto opacity-55"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="22" y="8" width="4" height="10" fill="#303642" />
      <rect x="38" y="8" width="4" height="10" fill="#303642" />
      <rect x="20" y="18" width="24" height="22" fill="#222731" />
      <rect x="23" y="25" width="7" height="6" fill="#303642" />
      <rect x="34" y="25" width="7" height="6" fill="#303642" />
      <rect x="14" y="42" width="36" height="26" fill="#1C212B" />
      <rect x="22" y="68" width="8" height="30" fill="#181C24" />
      <rect x="34" y="68" width="8" height="30" fill="#181C24" />
    </svg>
  );
}

const TeamFullArtSlot = memo(function TeamFullArtSlot({
  position,
  preset,
  roster,
  selected,
  onSelect,
  onRemove,
  onOpenFormSelector,
}: {
  position: TeamPosition;
  preset: TeamPreset;
  roster: PlayerRosterSaveData;
  selected: boolean;
  onSelect: (pos: TeamPosition) => void;
  onRemove: (pos: TeamPosition) => void;
  onOpenFormSelector: (pos: TeamPosition) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const member = preset.slots[position];
  const meta = TEAM_POSITION_META[position];
  const rider = member ? getRiderById(member.riderId) : undefined;
  const record = member ? getOwnedRiderRecord(member.riderId, roster) : null;
  const form = rider ? resolveMemberForm(rider.id, member?.formId) : null;
  const effective = rider && form ? resolveEffectiveFormTraits(rider, form) : null;
  const availableForms = rider ? getSlotAvailableForms(rider.id, roster) : [];
  const artSrc = effective?.fullArt ?? rider?.assets.fullArt ?? null;

  useEffect(() => {
    setImgFailed(false);
  }, [artSrc]);

  const attributeMeta = effective ? ATTRIBUTES[effective.attribute] : null;
  const classMeta = effective ? RIDER_CLASSES[effective.riderClass] : null;
  const currentRarity = rider
    ? resolveRiderCurrentRarity(rider, roster, form)
    : null;
  const rarityMeta = currentRarity ? RARITIES[currentRarity] : null;
  const isInvalid = Boolean(member && (!rider || !record));

  return (
    <div
      className={`tf-slot-card ${selected ? 'tf-slot-card-selected' : ''} ${
        !member ? 'tf-slot-card-empty' : ''
      }`}
      data-tf-slot={position}
      data-selected={selected ? 'true' : 'false'}
      data-occupied={member ? 'true' : 'false'}
      onClick={() => onSelect(position)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(position);
        }
      }}
      aria-label={
        rider && record
          ? `${meta.label}: ${rider.name}, ${form?.formName ?? rider.baseForm}, Level ${record.level}`
          : `${meta.label}: Empty slot. Select Rider.`
      }
      aria-pressed={selected}
    >
      {/* Subtle attribute-tinted background accent (occupied only) */}
      {attributeMeta && (
        <div
          className="tf-slot-element-bg"
          style={{
            backgroundImage: `radial-gradient(ellipse 85% 60% at 50% 35%, ${attributeMeta.color}28 0%, transparent 74%)`,
          }}
          aria-hidden="true"
        />
      )}

      {/* Top row: Position label & optional Remove button */}
      <div className="tf-slot-header">
        <span className={`tf-slot-pos-tag ${selected ? 'tf-slot-pos-tag-active' : ''}`}>
          {meta.shortLabel} · {meta.roleLabel}
        </span>

        {member && (
          <button
            type="button"
            className="tf-slot-remove-btn"
            aria-label={`Remove ${rider?.name ?? 'Rider'} from ${meta.shortLabel}`}
            title="Remove from team"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(position);
            }}
          >
            ×
          </button>
        )}
      </div>

      {/* Main content */}
      {member && rider && effective && attributeMeta && classMeta && record ? (
        <>
          <div className="tf-slot-art-wrap">
            {artSrc && !imgFailed ? (
              <img
                src={artSrc}
                alt={`${rider.fullName} — ${form?.formName ?? rider.baseForm}`}
                draggable={false}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="pixel-art tf-slot-full-art"
              />
            ) : (
              <FullArtSlotSilhouette />
            )}
          </div>

          {/* Grounded bottom metadata strip */}
          <div className="tf-slot-footer">
            <div className="flex items-center justify-between gap-1">
              <div className="flex min-w-0 items-center gap-1">
                <span
                  className="tf-meta-chip"
                  style={{ borderColor: `${attributeMeta.color}88` }}
                  title={attributeMeta.displayName}
                >
                  <AttributeIcon attribute={effective.attribute} size="xs" />
                </span>
                <span className="tf-meta-chip" title={classMeta.displayName}>
                  <PixelClassIcon riderClass={effective.riderClass} className="h-3 w-3" />
                </span>
                {rarityMeta && (
                  <span
                    className="tf-rarity-badge font-pixel"
                    style={{
                      color: rarityMeta.highlightColor,
                      borderColor: rarityMeta.primaryColor,
                      backgroundColor: rarityMeta.shadowColor,
                    }}
                  >
                    {rarityMeta.displayName}
                  </span>
                )}
              </div>
              <span className="font-pixel text-[9px] text-[#E8E9ED] tabular-nums">
                <span className="text-[#D4B477]">LV</span>
                {record.level}
              </span>
            </div>

            <div className="mt-0.5 flex items-center justify-end">
              <StarRatingRow
                starLevel={resolveRiderStarLevel(rider, roster, form)}
                size="xs"
              />
            </div>

            <div className="mt-1 flex items-baseline justify-between gap-1">
              <span className="truncate text-[11px] font-bold leading-tight text-[#E8E9ED]">
                {rider.name}
              </span>
              {availableForms.length > 1 ? (
                <button
                  type="button"
                  className="tf-form-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenFormSelector(position);
                  }}
                  title="Select Form"
                >
                  FORM ▾
                </button>
              ) : (
                <span className="truncate text-[9px] text-[#9299A6]">
                  {form?.formName ?? rider.baseForm}
                </span>
              )}
            </div>
            {availableForms.length > 1 && (
              <div className="truncate text-[9px] text-[#9299A6]">
                {form?.formName ?? rider.baseForm}
              </div>
            )}
          </div>
        </>
      ) : isInvalid ? (
        <div className="tf-slot-empty-body">
          <span className="font-pixel text-[9px] text-[#EF4444]">INVALID UNIT</span>
          <span className="mt-1 text-[10px] text-[#9299A6]">
            {member?.riderId}
          </span>
        </div>
      ) : (
        <div className="tf-slot-empty-body">
          <FullArtSlotSilhouette />
          <div className="tf-empty-plus" aria-hidden="true">
            +
          </div>
          <span className="font-pixel mt-1 text-[8px] tracking-[0.06em] text-[#9299A6]">
            SELECT RIDER
          </span>
        </div>
      )}
    </div>
  );
});

// =============================================================================
// AREA C: STATIC BATTLE CHIBI TRIANGLE FORMATION PREVIEW
// =============================================================================

const FormationPreviewPanel = memo(function FormationPreviewPanel({
  preset,
  selectedPosition,
  onSelectPosition,
}: {
  preset: TeamPreset;
  selectedPosition: TeamPosition;
  onSelectPosition: (pos: TeamPosition) => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 260, height: 150 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const composition = useMemo(() => computeTeamComposition(preset), [preset]);

  // Map authoritative P1/P2/P3 battle coordinates onto compact left-side preview canvas
  const projectPreviewPoint = useCallback(
    (pos: TeamPosition) => {
      const placement = DEFAULT_FORMATION_SLOTS[pos];
      // Authoritative player X spans ~0.195..0.385, Y spans ~0.625..0.79
      const normX = (placement.x - 0.1) / 0.38;
      const normY = (placement.y - 0.56) / 0.3;
      return {
        x: Math.max(0.14, Math.min(0.86, normX)) * size.width,
        y: Math.max(0.42, Math.min(0.9, normY)) * size.height,
        scale: placement.perspectiveScale,
        renderDepth: placement.renderDepth,
      };
    },
    [size.height, size.width]
  );

  const baseSpritePx = Math.round(
    Math.max(54, Math.min(86, size.height * 0.48))
  );

  const sortedPositions = useMemo(
    () =>
      [...PLAYER_SLOT_ORDER].sort(
        (a, b) =>
          DEFAULT_FORMATION_SLOTS[a].renderDepth -
          DEFAULT_FORMATION_SLOTS[b].renderDepth
      ) as TeamPosition[],
    []
  );

  return (
    <aside className="tf-preview-panel" aria-label="Formation preview and summary">
      <div className="tf-panel-heading">
        <span className="font-pixel text-[9px] tracking-[0.06em] text-[#D4B477]">
          FORMATION
        </span>
        <span className="text-[9px] text-[#9299A6]">TRIANGLE · 3V3</span>
      </div>

      {/* Static dark battlefield floor with real ground anchors & contact shadows */}
      <div ref={stageRef} className="tf-preview-stage">
        <div className="tf-preview-floor-grid" aria-hidden="true" />

        {sortedPositions.map((pos, idx) => {
          const member = preset.slots[pos];
          const rider = member ? getRiderById(member.riderId) : undefined;
          const pt = projectPreviewPoint(pos);
          const isSelected = selectedPosition === pos;
          const spritePx = Math.round(baseSpritePx * pt.scale);
          const anchor = resolveGroundAnchor(rider?.id ?? null, 'right');
          const shadowW = Math.round(spritePx * Math.max(0.46, anchor.stanceWidth * 1.12));
          const shadowH = Math.max(6, Math.round(shadowW * 0.18));

          return (
            <button
              key={pos}
              type="button"
              onClick={() => onSelectPosition(pos)}
              aria-label={`Select formation position ${TEAM_POSITION_META[pos].label}`}
              aria-pressed={isSelected}
              className={`tf-preview-marker-btn ${
                isSelected ? 'tf-preview-marker-selected' : ''
              }`}
              style={{
                left: `${pt.x}px`,
                top: `${pt.y}px`,
                zIndex: idx + 2,
              }}
            >
              {/* Static contact shadow / empty floor pad */}
              <span
                className={`tf-preview-pad ${
                  member ? 'tf-preview-pad-occupied' : 'tf-preview-pad-empty'
                } ${isSelected ? 'tf-preview-pad-active' : ''}`}
                style={{
                  width: `${shadowW}px`,
                  height: `${shadowH}px`,
                }}
                aria-hidden="true"
              />

              {/* Static Battle Chibi Sprite anchored exactly to ground contact */}
              {member && rider ? (
                <div
                  className="pointer-events-none absolute"
                  style={{
                    left: 0,
                    top: 0,
                    width: `${spritePx}px`,
                    height: `${spritePx}px`,
                    transform: `translate(-${anchor.anchorX * 100}%, -${anchor.anchorY * 100}%)`,
                  }}
                >
                  <BattleSprite
                    riderId={rider.id}
                    formId={member.formId ?? null}
                    animationState="idle"
                    facing="right"
                    baseSize={spritePx}
                    scale={1}
                  />
                </div>
              ) : (
                <span className="tf-preview-empty-dot" aria-hidden="true">
                  +
                </span>
              )}

              <span
                className={`tf-preview-slot-label ${
                  isSelected ? 'tf-preview-slot-label-active' : ''
                }`}
              >
                {pos}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact Descriptive Team Composition Summary (no Team Power / synergy bonuses) */}
      <div className="tf-composition-box" aria-label="Team composition summary">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-[#9299A6]">RIDERS</span>
          <span className="font-pixel text-[9px] text-[#E8E9ED] tabular-nums">
            {composition.assignedCount}/{composition.maxSlots}
          </span>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-1 text-[9px] text-[#E8E9ED]">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <PixelClassIcon riderClass="DPS" className="h-3 w-3" />
            {composition.classCounts.DPS}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <PixelClassIcon riderClass="TANK" className="h-3 w-3" />
            {composition.classCounts.TANK}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <PixelClassIcon riderClass="SUPPORT" className="h-3 w-3" />
            {composition.classCounts.SUPPORT}
          </span>
        </div>

        <div className="mt-1.5 flex min-h-[16px] flex-wrap items-center gap-1.5 border-t border-[#303642]/70 pt-1.5">
          {composition.activeAttributes.length > 0 ? (
            composition.activeAttributes.map(({ attribute, count }) => (
              <span
                key={attribute}
                className="inline-flex items-center gap-0.5 text-[9px] text-[#E8E9ED] tabular-nums"
                title={ATTRIBUTES[attribute].displayName}
              >
                <AttributeIcon attribute={attribute} size="xs" />×{count}
              </span>
            ))
          ) : (
            <span className="text-[9px] text-[#9299A6]">No Riders assigned</span>
          )}
        </div>
      </div>
    </aside>
  );
});

// =============================================================================
// AREA D: COMPACT RIDER COLLECTION CARD
// =============================================================================

const CollectionRiderTile = memo(function CollectionRiderTile({
  rider,
  roster,
  assignedPos,
  onSelect,
}: {
  rider: RiderDefinition;
  roster: PlayerRosterSaveData;
  assignedPos: TeamPosition | null;
  onSelect: (riderId: string) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const owned = isRiderOwned(rider.id, roster);
  const record = owned ? getOwnedRiderRecord(rider.id, roster) : null;
  const portraitSrc = rider.assets.portrait ?? rider.assets.fullArt;
  const attrColor = ATTRIBUTES[rider.attribute].color;

  return (
    <button
      type="button"
      disabled={!owned}
      onClick={() => onSelect(rider.id)}
      data-collection-rider={rider.id}
      data-owned={owned ? 'true' : 'false'}
      data-assigned-slot={assignedPos ?? undefined}
      className={`tf-coll-tile ${assignedPos ? 'tf-coll-tile-assigned' : ''} ${
        !owned ? 'tf-coll-tile-locked' : ''
      }`}
      aria-label={`${rider.name}, ${ATTRIBUTES[rider.attribute].displayName}, ${
        RIDER_CLASSES[rider.class].displayName
      }${owned && record ? `, Level ${record.level}` : ', Locked'}${
        assignedPos ? `, Assigned at ${assignedPos}` : ''
      }`}
    >
      <RarityFrame
        rarity={owned ? resolveRiderCurrentRarity(rider, roster) : rider.rarity}
        size="compact"
        animated={false}
        owned={owned}
        className="h-full w-full"
      >
        <div
          className="tf-coll-bg"
          style={{
            backgroundImage: `radial-gradient(ellipse 90% 60% at 50% 25%, ${attrColor}22 0%, transparent 72%)`,
          }}
          aria-hidden="true"
        />
        <div className={`tf-coll-portrait ${!owned ? 'opacity-35 grayscale' : ''}`}>
          {portraitSrc && !imgFailed ? (
            <img
              src={portraitSrc}
              alt={rider.name}
              draggable={false}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="pixel-art block h-full w-full object-cover object-top"
            />
          ) : (
            <span className="font-pixel text-[6px] text-[#9299A6]">
              {rider.name.slice(0, 4).toUpperCase()}
            </span>
          )}
        </div>

        {/* Attribute & Class micro icons */}
        <span className="tf-coll-el-icon">
          <AttributeIcon attribute={rider.attribute} size="xs" />
        </span>
        <span className="tf-coll-cls-icon">
          <PixelClassIcon riderClass={rider.class} className="h-2.5 w-2.5" />
        </span>

        {/* Assigned position indicator */}
        {assignedPos && (
          <span className="tf-coll-assigned-badge font-pixel">{assignedPos}</span>
        )}

        {/* Lock indicator when unowned */}
        {!owned && (
          <span className="tf-coll-lock" aria-hidden="true">
            <PixelLockIcon className="h-3.5 w-3.5" />
          </span>
        )}

        <div className="tf-coll-footer flex-col items-stretch gap-0.5">
          {owned && record && (
            <div className="flex justify-end">
              <StarRatingRow
                starLevel={resolveRiderStarLevel(rider, roster)}
                size="xs"
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-1">
            <span className="truncate text-[9px] font-semibold leading-none text-[#E8E9ED]">
              {rider.name}
            </span>
            {owned && record ? (
              <span className="font-pixel text-[7px] text-[#D4B477] tabular-nums">
                {record.level}
              </span>
            ) : (
              <span className="text-[7px] text-[#9299A6]">LOCK</span>
            )}
          </div>
        </div>
      </RarityFrame>
    </button>
  );
});

// =============================================================================
// MAIN HYBRID TEAM FORMATION SCREEN
// =============================================================================

export default function TeamFormationScreen({
  mode,
  stageId = BURNING_CHURCH_STAGE.stageId,
  stageCode = BURNING_CHURCH_STAGE.stageCode,
  stageName = BURNING_CHURCH_STAGE.stageName,
  roster,
  inventory = null,
  teamState,
  saveStatus,
  saveError,
  onUpdateTeamState,
  onRetrySave,
  onBack,
  onStartBattle,
}: TeamFormationScreenProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [selectedPosition, setSelectedPosition] = useState<TeamPosition>('P1');
  const [attributeFilter, setAttributeFilter] = useState<'ALL' | RiderAttribute>('ALL');
  const [classFilter, setClassFilter] = useState<'ALL' | RiderClassId>('ALL');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | RarityId>('ALL');
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>('OWNED');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modals
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [skillQueueOpen, setSkillQueueOpen] = useState(false);
  const [formSelectorPos, setFormSelectorPos] = useState<TeamPosition | null>(null);
  const [duplicateConflict, setDuplicateConflict] =
    useState<DuplicateConflictState | null>(null);

  const activePreset = getActivePreset(teamState);
  const activePresetIndex = Math.max(
    0,
    teamState.presets.findIndex((p) => p.id === activePreset.id)
  );
  const activeSkillQueue = useMemo(
    () => resolvePresetSkillQueue(activePreset),
    [activePreset]
  );
  const activeTeamSlots = useMemo(
    () => presetToBattleSlots(activePreset),
    [activePreset]
  );

  const validation = useMemo(
    () => validateTeamPreset(activePreset, roster, { requireMinOne: true }),
    [activePreset, roster]
  );

  const hasAnyOwnedRider = useMemo(
    () => RIDER_DATABASE.some((r) => isRiderOwned(r.id, roster)),
    [roster]
  );

  // Filtered Rider collection (never mutates saved team)
  const filteredRiders = useMemo(() => {
    return RIDER_DATABASE.filter((rider) => {
      const owned = isRiderOwned(rider.id, roster);
      if (ownershipFilter === 'OWNED' && !owned) return false;
      const normalizedAttrFilter = migrateAttributeFilter(attributeFilter);
      if (normalizedAttrFilter !== 'ALL' && rider.attribute !== normalizedAttrFilter) return false;
      if (classFilter !== 'ALL' && rider.class !== classFilter) return false;
      const displayRarity = owned
        ? resolveRiderCurrentRarity(rider, roster)
        : rider.rarity;
      if (rarityFilter !== 'ALL' && displayRarity !== rarityFilter) return false;
      return true;
    }).sort((a, b) => {
      const ownA = isRiderOwned(a.id, roster);
      const ownB = isRiderOwned(b.id, roster);
      if (ownA !== ownB) return ownA ? -1 : 1;
      const rarA = ownA ? resolveRiderCurrentRarity(a, roster) : a.rarity;
      const rarB = ownB ? resolveRiderCurrentRarity(b, roster) : b.rarity;
      const rarDiff =
        getRaritySortPriority(rarB) - getRaritySortPriority(rarA);
      if (rarDiff !== 0) return rarDiff;
      return a.eraIndex - b.eraIndex;
    });
  }, [attributeFilter, classFilter, ownershipFilter, rarityFilter, roster]);

  // Brief auto-clearing status toast
  useEffect(() => {
    if (!feedback) return;
    const id = window.setTimeout(() => setFeedback(null), 2800);
    return () => window.clearTimeout(id);
  }, [feedback]);

  // Keyboard Escape closes open dialogs or returns
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (duplicateConflict) setDuplicateConflict(null);
      else if (formSelectorPos) setFormSelectorPos(null);
      else if (clearConfirmOpen) setClearConfirmOpen(false);
      else if (renameOpen) setRenameOpen(false);
      else onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearConfirmOpen, duplicateConflict, formSelectorPos, onBack, renameOpen]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      if (presetId === teamState.activePresetId) return;
      setFeedback(null);
      onUpdateTeamState({ ...teamState, activePresetId: presetId });
    },
    [onUpdateTeamState, teamState]
  );

  const handlePickRider = useCallback(
    (riderId: string) => {
      setFeedback(null);
      const result = assignMemberToSlot(
        activePreset,
        selectedPosition,
        riderId,
        undefined,
        roster
      );

      if (result.status === 'DUPLICATE_IDENTITY') {
        setDuplicateConflict({
          targetPosition: selectedPosition,
          incomingRiderId: riderId,
          conflictPosition: result.conflictPosition,
          conflictRiderId: result.conflictRiderId,
          message: result.message,
        });
        return;
      }

      if (
        result.status === 'UNOWNED' ||
        result.status === 'INVALID_RIDER' ||
        result.status === 'INVALID_FORM' ||
        result.status === 'LOCKED_FORM'
      ) {
        setFeedback(result.message);
        return;
      }

      const nextState = updatePresetInState(teamState, result.preset);
      onUpdateTeamState(nextState);

      if (result.status === 'SWAPPED') {
        setFeedback(`Swapped ${selectedPosition} ↔ ${result.swappedWith}`);
      } else if (result.status === 'MOVED') {
        setFeedback(`Moved ${result.fromPosition} → ${selectedPosition}`);
      }
    },
    [activePreset, onUpdateTeamState, roster, selectedPosition, teamState]
  );

  const handleConfirmReplaceDuplicate = useCallback(() => {
    if (!duplicateConflict) return;
    const result = assignMemberToSlot(
      activePreset,
      duplicateConflict.targetPosition,
      duplicateConflict.incomingRiderId,
      undefined,
      roster,
      { replaceDuplicateIdentity: true }
    );
    if (result.status === 'REPLACED' || result.status === 'ASSIGNED') {
      onUpdateTeamState(updatePresetInState(teamState, result.preset));
      setFeedback('Replaced duplicate Rider identity.');
    }
    setDuplicateConflict(null);
  }, [activePreset, duplicateConflict, onUpdateTeamState, roster, teamState]);

  const handleRemoveSlot = useCallback(
    (pos: TeamPosition) => {
      const nextPreset = removeMemberFromSlot(activePreset, pos);
      if (nextPreset === activePreset) return;
      onUpdateTeamState(updatePresetInState(teamState, nextPreset));
      setFeedback(`Removed Rider from ${pos}`);
    },
    [activePreset, onUpdateTeamState, teamState]
  );

  const handleConfirmClear = useCallback(() => {
    const nextPreset = clearTeamPreset(activePreset);
    onUpdateTeamState(updatePresetInState(teamState, nextPreset));
    setClearConfirmOpen(false);
    setFeedback('Team cleared.');
  }, [activePreset, onUpdateTeamState, teamState]);

  const handleOpenRename = useCallback(() => {
    setRenameDraft(activePreset.name);
    setRenameOpen(true);
  }, [activePreset.name]);

  const handleSaveRename = useCallback(() => {
    const nextPreset = renameTeamPreset(
      activePreset,
      renameDraft,
      activePresetIndex
    );
    onUpdateTeamState(updatePresetInState(teamState, nextPreset));
    setRenameOpen(false);
  }, [activePreset, activePresetIndex, onUpdateTeamState, renameDraft, teamState]);

  const handleChangeForm = useCallback(
    (pos: TeamPosition, formId: string) => {
      const res = changeSlotForm(activePreset, pos, formId, roster);
      if (!res.ok) {
        setFeedback(res.error ?? 'Unable to switch Form.');
        return;
      }
      onUpdateTeamState(updatePresetInState(teamState, res.preset));
      setFormSelectorPos(null);
      setFeedback('Form updated.');
    },
    [activePreset, onUpdateTeamState, roster, teamState]
  );

  const handleApplySkillQueue = useCallback(
    (next: SkillReservationEntry[]) => {
      const nextPreset = updatePresetSkillQueue(activePreset, next);
      onUpdateTeamState(updatePresetInState(teamState, nextPreset));
      setFeedback(
        lang === 'th'
          ? `บันทึกคิวสกิล ${next.length}/${DEFAULT_MAX_SKILL_RESERVATIONS}`
          : `Skill Queue saved (${next.length}/${DEFAULT_MAX_SKILL_RESERVATIONS}).`
      );
    },
    [activePreset, lang, onUpdateTeamState, teamState]
  );

  const handleStartBattle = useCallback(() => {
    const built = buildBattleEntrySnapshot(activePreset, roster, {
      stageId,
      inventory,
    });
    if (!built.ok || !built.snapshot) {
      setFeedback(built.validation.issues[0]?.message ?? 'Team is not ready for battle.');
      return;
    }
    onStartBattle(built.snapshot);
  }, [activePreset, inventory, onStartBattle, roster, stageId]);

  const formModalMember = formSelectorPos ? activePreset.slots[formSelectorPos] : null;
  const formModalRider = formModalMember ? RIDER_BY_ID[formModalMember.riderId] : null;
  const formModalOptions = formModalRider
    ? getSlotAvailableForms(formModalRider.id, roster)
    : [];

  return (
    <section
      className="tf-screen"
      aria-label="Team Formation"
      data-mode={mode}
      data-active-preset={activePreset.id}
    >
      {/* AREA A — TOP NAVIGATION & 5 INDEPENDENT PRESETS */}
      <header className="tf-topbar">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            className="tf-back-btn"
            onClick={onBack}
            aria-label="Back"
          >
            ←
          </button>
          <div className="min-w-0">
            <h1 className="font-pixel truncate text-[11px] tracking-[0.06em] text-[#E8E9ED]">
              TEAM FORMATION
            </h1>
            {mode === 'prebattle' && (
              <div className="truncate text-[9px] text-[#D4B477]">
                {stageCode} · {stageName}
              </div>
            )}
          </div>
        </div>

        {/* 5 Preset Tabs */}
        <nav className="tf-preset-tabs" aria-label="Team presets">
          {teamState.presets.map((preset, idx) => {
            const isActive = preset.id === activePreset.id;
            const count = countPresetMembers(preset);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                aria-pressed={isActive}
                data-preset-tab={preset.id}
                className={`tf-preset-tab ${isActive ? 'tf-preset-tab-active' : ''}`}
              >
                <span className="truncate">{preset.name}</span>
                <span className="tf-preset-count tabular-nums">{count}</span>
                <span className="sr-only">
                  ({getDefaultPresetName(idx)}, {count} of 3 Riders)
                </span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          className="tf-rename-btn"
          onClick={handleOpenRename}
          title="Rename active preset"
        >
          RENAME
        </button>
      </header>

      {/* MIDDLE ROW — AREA B (FULL ART SLOTS) + AREA C (STATIC FORMATION PREVIEW) */}
      <div className="tf-main-grid">
        {/* AREA B — Three Selectable Non-Chibi Full Art Slots */}
        <div className="tf-slots-row" role="group" aria-label="Team slots">
          {SLOT_DISPLAY_ORDER.map((pos) => (
            <TeamFullArtSlot
              key={pos}
              position={pos}
              preset={activePreset}
              roster={roster}
              selected={selectedPosition === pos}
              onSelect={setSelectedPosition}
              onRemove={handleRemoveSlot}
              onOpenFormSelector={setFormSelectorPos}
            />
          ))}
        </div>

        {/* AREA C — Static Battle Chibi Formation Preview & Summary */}
        <FormationPreviewPanel
          preset={activePreset}
          selectedPosition={selectedPosition}
          onSelectPosition={setSelectedPosition}
        />
      </div>

      {/* AREA D — COMPACT RIDER COLLECTION SELECTION PANEL */}
      <div className="tf-collection-panel" aria-label="Rider collection selection">
        <div className="tf-filter-bar">
          {/* Ownership filter (default Owned) */}
          <div className="tf-filter-group">
            <button
              type="button"
              className={`tf-chip-btn ${
                ownershipFilter === 'OWNED' ? 'tf-chip-btn-active' : ''
              }`}
              onClick={() => setOwnershipFilter('OWNED')}
            >
              OWNED
            </button>
            <button
              type="button"
              className={`tf-chip-btn ${
                ownershipFilter === 'ALL' ? 'tf-chip-btn-active' : ''
              }`}
              onClick={() => setOwnershipFilter('ALL')}
            >
              ALL
            </button>
          </div>

          <span className="tf-filter-sep" aria-hidden="true" />

          {/* Attribute filter */}
          <div className="tf-filter-group">
            <button
              type="button"
              className={`tf-chip-btn ${
                attributeFilter === 'ALL' ? 'tf-chip-btn-active' : ''
              }`}
              onClick={() => setAttributeFilter('ALL')}
            >
              ATTR:ALL
            </button>
            {ATTRIBUTE_ORDER.map((attr) => (
              <button
                key={attr}
                type="button"
                aria-label={`Filter ${ATTRIBUTES[attr].displayName}`}
                title={ATTRIBUTES[attr].displayName}
                className={`tf-icon-filter-btn ${
                  attributeFilter === attr ? 'tf-chip-btn-active' : ''
                }`}
                onClick={() => setAttributeFilter(attributeFilter === attr ? 'ALL' : attr)}
              >
                <AttributeIcon attribute={attr} size="xs" />
              </button>
            ))}
          </div>

          <span className="tf-filter-sep" aria-hidden="true" />

          {/* Class filter */}
          <div className="tf-filter-group">
            <button
              type="button"
              className={`tf-chip-btn ${
                classFilter === 'ALL' ? 'tf-chip-btn-active' : ''
              }`}
              onClick={() => setClassFilter('ALL')}
            >
              CLS:ALL
            </button>
            {CLASS_ORDER.map((cls) => (
              <button
                key={cls}
                type="button"
                aria-label={`Filter ${RIDER_CLASSES[cls].displayName}`}
                title={RIDER_CLASSES[cls].displayName}
                className={`tf-icon-filter-btn ${
                  classFilter === cls ? 'tf-chip-btn-active' : ''
                }`}
                onClick={() => setClassFilter(classFilter === cls ? 'ALL' : cls)}
              >
                <PixelClassIcon riderClass={cls} className="h-3 w-3" />
              </button>
            ))}
          </div>

          <span className="tf-filter-sep" aria-hidden="true" />

          {/* Rarity filter */}
          <select
            aria-label="Filter by rarity"
            className="tf-rarity-select"
            value={rarityFilter}
            onChange={(e) => setRarityFilter(e.target.value as 'ALL' | RarityId)}
          >
            <option value="ALL">RARITY: ALL</option>
            {RARITY_ORDER.map((rar) => (
              <option key={rar} value={rar}>
                {rar}
              </option>
            ))}
          </select>

          <span className="ml-auto text-[9px] text-[#9299A6] tabular-nums">
            {selectedPosition} ACTIVE · {filteredRiders.length} SHOWN
          </span>
        </div>

        {/* Horizontally scrollable compact portrait strip */}
        <div className="tf-collection-strip" role="list" aria-label="Available Riders">
          {!hasAnyOwnedRider && ownershipFilter === 'OWNED' ? (
            <div className="tf-coll-empty">
              No owned Riders available. Acquire Riders to form a team.
            </div>
          ) : filteredRiders.length === 0 ? (
            <div className="tf-coll-empty">
              No Riders match the current filters.
            </div>
          ) : (
            filteredRiders.map((rider) => (
              <CollectionRiderTile
                key={rider.id}
                rider={rider}
                roster={roster}
                assignedPos={findMemberPosition(activePreset, rider.id)}
                onSelect={handlePickRider}
              />
            ))
          )}
        </div>
      </div>

      {/* AREA E — BOTTOM ACTION CONTROLS */}
      <footer className="tf-footer-bar">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            className="tf-secondary-btn"
            disabled={countPresetMembers(activePreset) === 0}
            onClick={() => setClearConfirmOpen(true)}
          >
            CLEAR TEAM
          </button>

          {/* Auto Save status indicator */}
          <div
            className={`tf-save-status tf-save-${saveStatus}`}
            aria-live="polite"
            data-save-status={saveStatus}
          >
            {saveStatus === 'saving'
              ? 'SAVING...'
              : saveStatus === 'saved'
                ? 'AUTO SAVED'
                : saveStatus === 'error'
                  ? 'SAVE FAILED'
                  : 'READY'}
          </div>

          {saveStatus === 'error' && (
            <button
              type="button"
              className="tf-retry-btn"
              onClick={onRetrySave}
              title={saveError ?? 'Retry save'}
            >
              RETRY
            </button>
          )}

          {(feedback || (mode === 'prebattle' && !validation.valid)) && (
            <span className="truncate text-[10px] text-[#D4B477]">
              {feedback ?? validation.issues[0]?.message}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="tf-secondary-btn inline-flex items-center gap-1.5 whitespace-nowrap border-[#C9A353]/80 text-[#F3E6C9] hover:border-[#C9A353] hover:text-[#C9A353]"
            onClick={() => setSkillQueueOpen(true)}
            data-testid="skill-queue-btn"
          >
            <span>{t.skillQueueLabel}</span>
            <span className="font-pixel text-[8px] text-[#C9A353] tabular-nums">
              {activeSkillQueue.length}/{DEFAULT_MAX_SKILL_RESERVATIONS}
            </span>
          </button>

          {mode === 'prebattle' ? (
            <button
              type="button"
              className="tf-primary-btn"
              disabled={!validation.valid}
              onClick={handleStartBattle}
            >
              START BATTLE
            </button>
          ) : (
            <button
              type="button"
              className="tf-primary-btn"
              onClick={onBack}
            >
              DONE
            </button>
          )}
        </div>
      </footer>

      {/* PRE-BATTLE SKILL QUEUE CONFIGURATION MODAL */}
      {skillQueueOpen && (
        <SkillReservationModal
          teamSlots={activeTeamSlots}
          roster={roster}
          reservations={activeSkillQueue}
          maxReservations={DEFAULT_MAX_SKILL_RESERVATIONS}
          presetName={activePreset.name}
          draftMode
          onChangeReservations={handleApplySkillQueue}
          onApply={handleApplySkillQueue}
          onClose={() => setSkillQueueOpen(false)}
        />
      )}

      {/* LIGHTWEIGHT RENAME MODAL */}
      {renameOpen && (
        <div
          className="tf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Rename team preset"
          onClick={() => setRenameOpen(false)}
        >
          <div className="tf-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
              RENAME PRESET
            </h2>
            <input
              type="text"
              maxLength={MAX_PRESET_NAME_LENGTH}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveRename();
              }}
              placeholder={getDefaultPresetName(activePresetIndex)}
              autoFocus
              className="tf-rename-input mt-3"
              aria-label="Team preset name"
            />
            <div className="mt-1 flex justify-between text-[9px] text-[#9299A6]">
              <span>Empty restores {getDefaultPresetName(activePresetIndex)}</span>
              <span className="tabular-nums">
                {renameDraft.trim().length}/{MAX_PRESET_NAME_LENGTH}
              </span>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="tf-secondary-btn"
                onClick={() => setRenameOpen(false)}
              >
                CANCEL
              </button>
              <button
                type="button"
                className="tf-primary-btn"
                onClick={handleSaveRename}
              >
                SAVE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAR TEAM CONFIRMATION DIALOG */}
      {clearConfirmOpen && (
        <div
          className="tf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Clear team confirmation"
          onClick={() => setClearConfirmOpen(false)}
        >
          <div className="tf-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
              CLEAR TEAM
            </h2>
            <p className="mt-2.5 text-xs text-[#E8E9ED]">
              Clear all Riders from this team?
            </p>
            <p className="mt-1 text-[10px] text-[#9299A6]">
              Owned Riders, progression, and other presets will not be affected.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="tf-secondary-btn"
                onClick={() => setClearConfirmOpen(false)}
              >
                CANCEL
              </button>
              <button
                type="button"
                className="tf-danger-btn"
                onClick={handleConfirmClear}
              >
                CONFIRM
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HYBRID FORM SELECTOR MODAL */}
      {formSelectorPos && formModalRider && (
        <div
          className="tf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Select form for ${formModalRider.name}`}
          onClick={() => setFormSelectorPos(null)}
        >
          <div className="tf-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
              {formModalRider.name.toUpperCase()} · FORMS
            </h2>
            <div className="mt-3 flex flex-col gap-1.5">
              {formModalOptions.map(({ form, unlocked }) => {
                const isEquipped =
                  (formModalMember?.formId ?? `form_${formModalRider.id}_base`) ===
                  form.formId;
                return (
                  <button
                    key={form.formId}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => handleChangeForm(formSelectorPos, form.formId)}
                    className={`tf-form-option ${
                      isEquipped ? 'tf-form-option-active' : ''
                    } ${!unlocked ? 'tf-form-option-locked' : ''}`}
                  >
                    <div className="min-w-0 text-left">
                      <div className="truncate text-xs font-semibold text-[#E8E9ED]">
                        {form.formName}
                      </div>
                      <div className="text-[9px] text-[#9299A6]">
                        {form.formType.replace(/_/g, ' ')}
                      </div>
                    </div>
                    <span className="font-pixel text-[8px] text-[#D4B477]">
                      {isEquipped ? 'ACTIVE' : unlocked ? 'SELECT' : 'LOCKED'}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="tf-secondary-btn"
                onClick={() => setFormSelectorPos(null)}
              >
                CLOSE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUPLICATE CANONICAL RIDER IDENTITY MODAL */}
      {duplicateConflict && (
        <div
          className="tf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Duplicate Rider identity"
          onClick={() => setDuplicateConflict(null)}
        >
          <div className="tf-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-pixel text-[10px] tracking-[0.06em] text-[#EF4444]">
              SAME RIDER IDENTITY
            </h2>
            <p className="mt-2.5 text-xs leading-relaxed text-[#E8E9ED]">
              {duplicateConflict.message}
            </p>
            <p className="mt-1 text-[10px] text-[#9299A6]">
              Replace the existing version at {duplicateConflict.conflictPosition} with
              the selected Rider at {duplicateConflict.targetPosition}?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="tf-secondary-btn"
                onClick={() => setDuplicateConflict(null)}
              >
                CANCEL
              </button>
              <button
                type="button"
                className="tf-primary-btn"
                onClick={handleConfirmReplaceDuplicate}
              >
                REPLACE
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
