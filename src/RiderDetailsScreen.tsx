/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ADVANCED_STAT_DESCRIPTIONS,
  ATTRIBUTES,
  RARITIES,
  RIDER_BY_ID,
  RIDER_CLASSES,
  RIDER_DATABASE,
  STAT_METADATA,
  getRiderBaseForm,
  getRiderIndependentVariants,
  getRiderUnlockableForms,
  resolveCanonicalRiderId,
  resolveEffectiveFormTraits,
  resolveRiderCurrentRarity,
  resolveRiderSkills,
} from './riderDatabase';
import type {
  RiderAttribute,
  PlayerRosterSaveData,
  RarityId,
  RiderDefinition,
  RiderFormDefinition,
  RiderStats,
} from './riderDatabase';
import {
  COMBAT_RESOURCES,
  PASSIVE_TRIGGER_LABELS,
  SKILL_EFFECT_LABELS,
  SKILL_SLOT_ORDER,
  SKILL_TARGET_LABELS,
  STATUS_EFFECT_BY_ID,
} from './skillDatabase';
import type { SkillSlotKey } from './skillDatabase';
import { SkillIcon, StatusIcon } from './SkillIcon';
import SkillUpgradeModal from './SkillUpgradeModal';
import RarityUpgradeModal from './RarityUpgradeModal';
import StarEnhancementModal, { StarRatingRow } from './StarEnhancementModal';
import { RarityFrame } from './RarityFrame';
import { AttributeIcon } from './AttributeIcon';
import { PixelClassIcon, PixelLockIcon } from './RiderCard';
import { resolveDisplayRarity } from './HeroesScreen';
import { RiderProgressionPanel } from './RiderProgressionPanel';
import { BURNING_CHURCH_STAGE } from './battleData';
import { getRiderSkillAnimationConfig, getSequencePlaybackDurationMs, getSkillPreviewSequenceForSlot, useSkillCutsceneController, useSkillPreviewAssetValidation } from './skillAnimation';
import { SkillCutsceneStage } from './UltimateCutIn';
import { createEmptyInventory } from './progression/itemDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import { getLimitBreakRomanLabel } from './progression/progressionConfig';
import { calculateCharacterStatsForRoster } from './progression/statCalculator';
import {
  MAX_SKILL_LEVEL,
  getSkillLevel,
  getSkillLevelInfo,
} from './progression/skillLevel';
import {
  formatMultiplierAsPercent,
  formatScaledPercentage,
  resolveSkillForRoster,
} from './progression/skillResolver';
import {
  EQUIPMENT_SET_ORDER,
  getRiderEquipmentLoadout,
  resolveEquipmentLoadoutOwner,
} from './progression/equipmentDatabase';
import type { StandardEquipmentSlot } from './progression/equipmentDatabase';
import { EquipmentInventoryOverlay } from './equipment/EquipmentInventoryOverlay';
import {
  EquipmentStageSlotsOverlay,
  RiderEquipmentSummaryPanel,
} from './equipment/RiderEquipmentView';
import { EquipmentModal } from './equipment/EquipmentModal';
import {
  EQUIPMENT_UI_TEXT,
  getLocalizedSetDesc,
  getLocalizedSetName,
} from './equipment/equipmentI18n';
import { RiderCardManagementView } from './cards/RiderCardManagementView';
import {
  ATTRIBUTE_LABELS_TH,
  CLASS_LABELS_TH,
  LanguageToggle,
  PASSIVE_TRIGGER_LABELS_TH,
  SKILL_DESCRIPTION_TH,
  SKILL_EFFECT_LABELS_TH,
  SKILL_SLOT_LABELS_TH,
  SKILL_TARGET_LABELS_TH,
  STATUS_DESC_TH,
  UI_STRINGS,
  useLanguage,
} from './i18n';

export type DetailsTabId =
  | 'STATUS'
  | 'SKILLS'
  | 'EQUIPMENT'
  | 'CARD'
  | 'CREST'
  | 'POTENTIAL'
  | 'FORMS';

const MANAGEMENT_TABS: readonly { id: DetailsTabId; label: string; shortLabel: string }[] = [
  { id: 'STATUS', label: 'Status', shortLabel: 'Status' },
  { id: 'SKILLS', label: 'Skills', shortLabel: 'Skills' },
  { id: 'EQUIPMENT', label: 'Equipment', shortLabel: 'Equip' },
  { id: 'CARD', label: 'Card', shortLabel: 'Card' },
  { id: 'CREST', label: 'Crest', shortLabel: 'Crest' },
  { id: 'POTENTIAL', label: 'Potential', shortLabel: 'Potent.' },
  { id: 'FORMS', label: 'Forms', shortLabel: 'Forms' },
];

/** Resolves category accent color matching Phase 03.4.1 visual specs */
function getSkillSlotAccent(slotKey: SkillSlotKey, attributeColor: string): string {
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

/** Static Attribute backdrop accents (strictly non-animated, predominantly dark charcoal) */
const STATIC_ATTRIBUTE_BACKDROP: Readonly<
  Record<RiderAttribute, { accent: string; dark: string; pixels: readonly { x: string; y: string; s: number; o: number }[] }>
> = {
  FORCE: {
    accent: '#EF4444',
    dark: '#321417',
    pixels: [
      { x: '18%', y: '72%', s: 4, o: 0.48 },
      { x: '78%', y: '68%', s: 5, o: 0.4 },
      { x: '32%', y: '24%', s: 3, o: 0.34 },
      { x: '68%', y: '34%', s: 3, o: 0.32 },
      { x: '24%', y: '52%', s: 2, o: 0.42 },
      { x: '82%', y: '44%', s: 4, o: 0.3 },
    ],
  },
  TECH: {
    accent: '#3B82F6',
    dark: '#101F39',
    pixels: [
      { x: '20%', y: '28%', s: 4, o: 0.38 },
      { x: '76%', y: '64%', s: 4, o: 0.42 },
      { x: '26%', y: '66%', s: 3, o: 0.32 },
      { x: '82%', y: '30%', s: 3, o: 0.36 },
      { x: '64%', y: '22%', s: 2, o: 0.35 },
      { x: '16%', y: '48%', s: 3, o: 0.28 },
    ],
  },
  NATURE: {
    accent: '#22C55E',
    dark: '#102B20',
    pixels: [
      { x: '16%', y: '36%', s: 4, o: 0.36 },
      { x: '24%', y: '34%', s: 3, o: 0.26 },
      { x: '74%', y: '54%', s: 5, o: 0.32 },
      { x: '82%', y: '52%', s: 3, o: 0.28 },
      { x: '28%', y: '70%', s: 3, o: 0.34 },
      { x: '70%', y: '24%', s: 3, o: 0.3 },
    ],
  },
  COSMIC: {
    accent: '#EAB308',
    dark: '#302918',
    pixels: [
      { x: '24%', y: '22%', s: 4, o: 0.42 },
      { x: '76%', y: '26%', s: 4, o: 0.38 },
      { x: '20%', y: '60%', s: 3, o: 0.34 },
      { x: '80%', y: '62%', s: 3, o: 0.34 },
      { x: '34%', y: '44%', s: 2, o: 0.36 },
      { x: '68%', y: '46%', s: 2, o: 0.32 },
    ],
  },
  MYSTIC: {
    accent: '#A855F7',
    dark: '#251535',
    pixels: [
      { x: '18%', y: '26%', s: 4, o: 0.4 },
      { x: '78%', y: '32%', s: 4, o: 0.38 },
      { x: '26%', y: '70%', s: 4, o: 0.36 },
      { x: '74%', y: '68%', s: 3, o: 0.34 },
      { x: '14%', y: '54%', s: 2, o: 0.3 },
      { x: '84%', y: '48%', s: 3, o: 0.28 },
    ],
  },
};

function formatStatValue(
  stats: RiderStats | undefined,
  key: keyof RiderStats,
  unit: 'FLAT' | 'PERCENT_POINTS'
): string {
  const val = stats?.[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return '—';
  }
  if (unit === 'PERCENT_POINTS') {
    return `${val}%`;
  }
  return Math.round(val).toLocaleString();
}

function PixelNavGlyph({ kind }: { kind: 'back' | 'archive' | 'home' | 'menu' | 'close' | 'info' }) {
  switch (kind) {
    case 'back':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="8" y="3" width="2" height="2" fill="currentColor" />
          <rect x="6" y="5" width="2" height="2" fill="currentColor" />
          <rect x="4" y="7" width="9" height="2" fill="currentColor" />
          <rect x="6" y="9" width="2" height="2" fill="currentColor" />
          <rect x="8" y="11" width="2" height="2" fill="currentColor" />
        </svg>
      );
    case 'archive':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" fill="currentColor" />
          <rect x="9" y="2" width="5" height="5" fill="currentColor" />
          <rect x="2" y="9" width="5" height="5" fill="currentColor" />
          <rect x="9" y="9" width="5" height="5" fill="#D4B477" />
        </svg>
      );
    case 'home':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="2" width="2" height="2" fill="currentColor" />
          <rect x="5" y="4" width="6" height="2" fill="currentColor" />
          <rect x="3" y="6" width="10" height="2" fill="currentColor" />
          <rect x="4" y="8" width="8" height="6" fill="currentColor" />
          <rect x="7" y="10" width="2" height="4" fill="#181C24" />
        </svg>
      );
    case 'menu':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="3" width="10" height="2" fill="currentColor" />
          <rect x="3" y="7" width="10" height="2" fill="currentColor" />
          <rect x="3" y="11" width="10" height="2" fill="currentColor" />
        </svg>
      );
    case 'close':
      return (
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
      );
    case 'info':
      return (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="3" width="2" height="2" fill="currentColor" />
          <rect x="7" y="7" width="2" height="6" fill="currentColor" />
          <rect x="6" y="7" width="2" height="1" fill="currentColor" />
          <rect x="6" y="12" width="4" height="1" fill="currentColor" />
        </svg>
      );
  }
}

/** Static neutral full-body pixel-art Rider silhouette for missing Full Art */
function FullBodySilhouette({
  rider,
  attribute,
}: {
  rider: RiderDefinition;
  attribute: RiderAttribute;
}) {
  const color = ATTRIBUTES[attribute].color;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center px-4 text-center">
      <svg
        viewBox="0 0 64 112"
        className="h-[68%] w-auto max-w-[78%] opacity-90"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {/* Helmet & antennae */}
        <rect x="22" y="2" width="2" height="10" fill="#3A4354" />
        <rect x="24" y="8" width="2" height="6" fill="#3A4354" />
        <rect x="40" y="2" width="2" height="10" fill="#3A4354" />
        <rect x="38" y="8" width="2" height="6" fill="#3A4354" />
        <rect x="23" y="10" width="18" height="4" fill="#28303D" />
        <rect x="20" y="14" width="24" height="16" fill="#202631" />
        <rect x="22" y="30" width="20" height="5" fill="#171C24" />
        {/* Compound eyes faint attribute accent */}
        <rect x="23" y="19" width="7" height="7" fill={color} opacity="0.48" />
        <rect x="34" y="19" width="7" height="7" fill={color} opacity="0.48" />
        <rect x="25" y="21" width="2" height="2" fill="#E8E9ED" opacity="0.3" />
        <rect x="36" y="21" width="2" height="2" fill="#E8E9ED" opacity="0.3" />
        {/* Neck & torso */}
        <rect x="26" y="35" width="12" height="4" fill="#1A1F28" />
        <rect x="13" y="39" width="38" height="12" fill="#222731" />
        <rect x="17" y="51" width="30" height="16" fill="#191E26" />
        {/* Arms */}
        <rect x="8" y="42" width="6" height="26" fill="#1A1F29" />
        <rect x="50" y="42" width="6" height="26" fill="#1A1F29" />
        <rect x="8" y="68" width="5" height="6" fill="#252B36" />
        <rect x="51" y="68" width="5" height="6" fill="#252B36" />
        {/* Belt buckle accent */}
        <rect x="19" y="67" width="26" height="6" fill="#2D3442" />
        <rect x="28" y="66" width="8" height="8" fill="#141820" />
        <rect x="30" y="68" width="4" height="4" fill={color} opacity="0.55" />
        {/* Legs & boots */}
        <rect x="18" y="73" width="11" height="22" fill="#1B2029" />
        <rect x="35" y="73" width="11" height="22" fill="#1B2029" />
        <rect x="17" y="95" width="12" height="14" fill="#222833" />
        <rect x="35" y="95" width="12" height="14" fill="#222833" />
        <rect x="15" y="106" width="14" height="4" fill="#141820" />
        <rect x="35" y="106" width="14" height="4" fill="#141820" />
      </svg>
      <div className="mt-2 font-pixel text-[10px] tracking-[0.06em] text-[#9299A6]">
        {rider.name.toUpperCase()}
      </div>
      <div className="mt-1 text-[11px] text-[#9299A6]/85">
        Full Art Not Yet Available
      </div>
    </div>
  );
}

/** Static compact portrait tile for Section A vertical Rider Selector */
function SelectorPortraitItem({
  rider,
  displayRarity,
  isSelected,
  isOwned,
  onSelect,
}: {
  rider: RiderDefinition;
  displayRarity: RarityId | null;
  isSelected: boolean;
  isOwned: boolean;
  onSelect: (id: string) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = rider.assets.portrait ?? rider.assets.fullArt;
  const showImg = Boolean(src) && !imgFailed;

  return (
    <button
      type="button"
      data-selector-id={rider.id}
      onClick={() => onSelect(rider.id)}
      aria-pressed={isSelected}
      aria-label={`${rider.fullName}${isOwned ? ', Owned' : ', Unowned'}`}
      title={rider.fullName}
      className="details-selector-btn"
    >
      <div className="details-selector-frame">
        <RarityFrame
          rarity={displayRarity}
          size="static"
          animated={false}
          selected={isSelected}
          owned={isOwned}
          className="h-full w-full"
        >
          <div className="relative h-full w-full bg-[#12151B]">
            {showImg && src ? (
              <img
                src={src}
                alt={rider.name}
                loading="lazy"
                decoding="async"
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`pixel-art h-full w-full object-contain object-bottom pt-0.5 ${
                  !isOwned ? 'brightness-[0.6] saturate-[0.68]' : ''
                }`}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-[#151922] px-0.5 text-center">
                <span
                  className="mb-0.5 h-1.5 w-3"
                  style={{ backgroundColor: ATTRIBUTES[rider.attribute].color, opacity: 0.6 }}
                  aria-hidden="true"
                />
                <span className="font-pixel text-[6px] leading-tight text-[#9299A6]">
                  {String(rider.eraIndex).padStart(2, '0')}
                </span>
              </div>
            )}
            {!isOwned && (
              <span className="details-selector-lock" aria-hidden="true">
                <PixelLockIcon className="h-2.5 w-2.5" />
              </span>
            )}
          </div>
        </RarityFrame>
      </div>
    </button>
  );
}

export interface RiderDetailsScreenProps {
  riderId: string;
  roster: PlayerRosterSaveData;
  inventory?: PlayerInventoryState;
  onCommitProgression?: (
    nextRoster: PlayerRosterSaveData,
    nextInventory: PlayerInventoryState,
    targetRiderId: string
  ) => { ok: boolean; error?: string };
  onCommitInventory?: (nextInventory: PlayerInventoryState) => { ok: boolean; error?: string };
  onCommitRoster?: (nextRoster: PlayerRosterSaveData) => { ok: boolean; error?: string };
  previewRarities: boolean;
  onSelectRider: (riderId: string) => void;
  onBack: () => void;
  onOpenArchive: () => void;
  onHome: () => void;
  onReturnToTitle: () => void;
}

/**
 * Phase 03.3 — RIDER DETAILS (Character Details & Hybrid Form Foundation)
 *
 * STRICT STATIC ARTWORK REQUIREMENT:
 * No idle, breathing, glow, particle, transition, or rarity animations are
 * rendered on this screen.
 */
export default function RiderDetailsScreen({
  riderId,
  roster,
  inventory,
  onCommitProgression,
  onCommitInventory,
  onCommitRoster,
  previewRarities,
  onSelectRider,
  onBack,
  onOpenArchive,
  onHome,
  onReturnToTitle,
}: RiderDetailsScreenProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const effectiveInventory = useMemo(
    () => inventory ?? createEmptyInventory(),
    [inventory]
  );
  const effectiveCommitProgression =
    onCommitProgression ??
    (() => ({ ok: false, error: 'Progression persistence unavailable.' }));
  const effectiveCommitInventory =
    onCommitInventory ??
    (() => ({ ok: false, error: 'Inventory persistence unavailable.' }));
  const effectiveCommitRoster =
    onCommitRoster ??
    (() => ({ ok: false, error: 'Roster persistence unavailable.' }));
  const [activeTab, setActiveTab] = useState<DetailsTabId>('STATUS');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [fullArtFailed, setFullArtFailed] = useState(false);
  const [previewFormId, setPreviewFormId] = useState<string | null>(null);
  const [selectedSkillSlot, setSelectedSkillSlot] = useState<SkillSlotKey>('basicAttack');
  const [skillUpgradeOpen, setSkillUpgradeOpen] = useState(false);
  const [rarityUpgradeOpen, setRarityUpgradeOpen] = useState(false);
  const [starEnhancementOpen, setStarEnhancementOpen] = useState(false);
  const [equipInventoryOpen, setEquipInventoryOpen] = useState(false);
  const [equipInitialSlot, setEquipInitialSlot] = useState<StandardEquipmentSlot | 'ALL'>('ALL');
  const [equipSetInfoOpen, setEquipSetInfoOpen] = useState(false);

  const selectorRef = useRef<HTMLDivElement | null>(null);

  const canonicalId = resolveCanonicalRiderId(riderId);
  const rider = RIDER_BY_ID[canonicalId] ?? RIDER_DATABASE[0];
  const playerRecord = roster.ownedRiders[rider.id];
  const isOwned = playerRecord?.ownershipStatus === 'OWNED';

  const displayRarity = resolveDisplayRarity(rider, previewRarities, roster);
  const isPreviewRarity = Boolean(!rider.rarity && previewRarities && displayRarity);

  const baseForm = useMemo(() => getRiderBaseForm(rider.id), [rider.id]);
  const unlockableForms = useMemo(() => getRiderUnlockableForms(rider.id), [rider.id]);
  const independentVariants = useMemo(() => getRiderIndependentVariants(rider.id), [rider.id]);

  // Reset per-Rider transient UI states directly when switching Riders
  useEffect(() => {
    setFullArtFailed(false);
    setPreviewFormId(null);
    setAdvancedOpen(false);
    setSkillUpgradeOpen(false);
    setRarityUpgradeOpen(false);
    setStarEnhancementOpen(false);
    setSelectedSkillSlot('basicAttack');
  }, [rider.id]);

  // Close transient Skill Upgrade modal when switching Forms
  useEffect(() => {
    setSkillUpgradeOpen(false);
  }, [previewFormId]);

  // Scroll active selector item into view cleanly (no smooth animation)
  useEffect(() => {
    const container = selectorRef.current;
    if (!container) return;
    const btn = container.querySelector<HTMLElement>(`[data-selector-id="${rider.id}"]`);
    btn?.scrollIntoView({ block: 'nearest' });
  }, [rider.id]);

  // Close transient panels on Escape
  useEffect(() => {
    if (!advancedOpen && !menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAdvancedOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advancedOpen, menuOpen]);

  const activePreviewForm: RiderFormDefinition | null = useMemo(() => {
    if (!previewFormId) return null;
    return (
      [...unlockableForms, ...independentVariants].find((f) => f.formId === previewFormId) ??
      null
    );
  }, [previewFormId, unlockableForms, independentVariants]);

  const effectiveTraits = useMemo(() => {
    if (activePreviewForm) {
      return resolveEffectiveFormTraits(rider, activePreviewForm);
    }
    return {
      attribute: rider.attribute,
      element: rider.attribute,
      riderClass: rider.class,
      fullArt: rider.assets.fullArt,
      portrait: rider.assets.portrait,
    };
  }, [activePreviewForm, rider]);

  const backdrop = STATIC_ATTRIBUTE_BACKDROP[effectiveTraits.attribute];
  const attributeMeta = ATTRIBUTES[effectiveTraits.attribute];
  const classMeta = RIDER_CLASSES[effectiveTraits.riderClass];
  const coreStats = useMemo(
    () => STAT_METADATA.filter((s) => s.category === 'CORE'),
    []
  );
  const advancedStats = useMemo(
    () => STAT_METADATA.filter((s) => s.category === 'ADVANCED'),
    []
  );
  const resolvedSkills = useMemo(
    () => resolveRiderSkills(rider, activePreviewForm),
    [activePreviewForm, rider]
  );
  const statCalc = useMemo(
    () =>
      calculateCharacterStatsForRoster(rider, roster, {
        form: activePreviewForm,
        inventory: effectiveInventory,
      }),
    [activePreviewForm, effectiveInventory, rider, roster]
  );
  const isProgressionTargetOwned =
    roster.ownedRiders[statCalc.progressionRiderId]?.ownershipStatus === 'OWNED';
  const activeDisplayRarity = useMemo(() => {
    if (activePreviewForm) {
      return resolveRiderCurrentRarity(rider, roster, activePreviewForm);
    }
    return displayRarity;
  }, [activePreviewForm, displayRarity, rider, roster]);
  const activeOriginalRarity = statCalc.originalRarity;
  const isRarityUpgraded = Boolean(
    activeDisplayRarity && activeDisplayRarity !== activeOriginalRarity
  );
  const selectedSlotMeta =
    SKILL_SLOT_ORDER.find((s) => s.slotKey === selectedSkillSlot) ?? SKILL_SLOT_ORDER[0];
  const selectedSkill = resolvedSkills[selectedSkillSlot];
  const selectedSkillAccent = getSkillSlotAccent(selectedSkillSlot, attributeMeta.color);
  const selectedSkillInfo = useMemo(
    () =>
      getSkillLevelInfo(
        roster,
        rider.id,
        selectedSkillSlot,
        activePreviewForm?.formId ?? null
      ),
    [roster, rider.id, selectedSkillSlot, activePreviewForm]
  );
  const selectedSkillLevel = selectedSkillInfo?.currentLevel ?? 1;
  const isSelectedSkillMaxLevel = selectedSkillLevel >= MAX_SKILL_LEVEL;
  const selectedResolvedSkill = useMemo(
    () =>
      resolveSkillForRoster(roster, rider.id, selectedSkillSlot, {
        formId: activePreviewForm?.formId ?? null,
      }),
    [roster, rider.id, selectedSkillSlot, activePreviewForm]
  );

  // Only load Full Art for the active Rider (never preload all 20)
  const fullArtSrc = effectiveTraits.fullArt;
  const showFullArt = Boolean(fullArtSrc) && !fullArtFailed;

  const isPreviewingAlternate = Boolean(activePreviewForm);
  const displayedFormName = activePreviewForm ? activePreviewForm.formName : rider.baseForm;

  // Phase 04.9-P0.5: Read-only Skill Preview (strictly enabled for Kuuga Mighty Form only)
  const skillPreviewConfig = useMemo(
    () => getRiderSkillAnimationConfig(rider.id),
    [rider.id]
  );
  const skillPreviewSequence = useMemo(
    () => getSkillPreviewSequenceForSlot(rider.id, selectedSkillSlot),
    [rider.id, selectedSkillSlot]
  );
  const canPreviewSelectedSkill = Boolean(
    !activePreviewForm && skillPreviewConfig && skillPreviewSequence
  );

  const skillPreviewCtrl = useSkillCutsceneController();
  const isSkillPreviewOpen = Boolean(skillPreviewCtrl.active);
  const skillPreviewAssetValidation = useSkillPreviewAssetValidation(isSkillPreviewOpen, {
    skillSheetPath: skillPreviewConfig?.sheet.assetPath ?? null,
    fullArtPath: fullArtSrc ?? null,
    backgroundPath: BURNING_CHURCH_STAGE.backgroundAsset,
  });

  // Automatically close & clean up preview if rider changes or selected form leaves preview scope
  useEffect(() => {
    skillPreviewCtrl.clear();
  }, [rider.id, activePreviewForm?.formId, skillPreviewCtrl.clear]);

  // Keyboard controls while Skill Preview overlay is open (Escape = close, Space = pause/resume or replay)
  useEffect(() => {
    if (!isSkillPreviewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        skillPreviewCtrl.cancel();
      } else if (e.key === ' ') {
        e.preventDefault();
        const cur = skillPreviewCtrl.active;
        if (
          cur &&
          !cur.isPlaying &&
          cur.elapsedMs >= getSequencePlaybackDurationMs(cur.sequence, cur.mode)
        ) {
          skillPreviewCtrl.replay();
        } else {
          skillPreviewCtrl.togglePause();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    isSkillPreviewOpen,
    skillPreviewCtrl.active?.isPlaying,
    skillPreviewCtrl.active?.elapsedMs,
    skillPreviewCtrl.active?.mode,
    skillPreviewCtrl.active?.sequence,
    skillPreviewCtrl.cancel,
    skillPreviewCtrl.replay,
    skillPreviewCtrl.togglePause,
  ]);

  const handleOpenSkillPreview = () => {
    if (!skillPreviewSequence || !canPreviewSelectedSkill) return;
    skillPreviewCtrl.start({
      sequence: skillPreviewSequence,
      targetLabel: 'Enemy',
      targetAccentColor: '#D74444',
      targetVariant: 'front',
    });
  };

  return (
    <section
      className="details-shell"
      aria-label={`${rider.fullName} Details`}
    >
      {/* 1. COMPACT TOP NAVIGATION */}
      <header className="details-topbar">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="archive-icon-btn"
            aria-label="Back"
            title="Back"
          >
            <PixelNavGlyph kind="back" />
          </button>

          <div className="min-w-0 leading-tight">
            <h1 className="font-pixel truncate text-[11px] tracking-[0.06em] text-[#E8E9ED] sm:text-xs">
              {t.riderDetails}
            </h1>
            <div className="mt-0.5 flex items-center gap-2 text-[10px] tracking-[0.1em] text-[#D4B477]">
              <span className="truncate">{rider.fullName}</span>
              <span aria-hidden="true" className="text-[#303642]">
                ·
              </span>
              <span className="whitespace-nowrap text-[#9299A6] tabular-nums">
                Heisei {String(rider.eraIndex).padStart(2, '0')}
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LanguageToggle />

          <button
            type="button"
            onClick={onOpenArchive}
            className="archive-tool-btn"
            title={t.riderArchive}
          >
            <PixelNavGlyph kind="archive" />
            <span className="hidden whitespace-nowrap sm:inline">{t.archive}</span>
          </button>

          <button
            type="button"
            onClick={onHome}
            className="archive-icon-btn"
            aria-label={t.home}
            title={t.home}
          >
            <PixelNavGlyph kind="home" />
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label="Details menu"
            title="Menu"
            className={`archive-icon-btn ${menuOpen ? 'archive-tool-btn-active' : ''}`}
          >
            <PixelNavGlyph kind="menu" />
          </button>
        </div>
      </header>

      {/* Lightweight Quick Menu */}
      {menuOpen && (
        <div
          className="archive-popover archive-menu-panel"
          role="menu"
          aria-label="Details quick menu"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onOpenArchive();
            }}
            className="archive-menu-item"
          >
            <span>{t.riderArchive}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onHome();
            }}
            className="archive-menu-item"
          >
            <span>{t.home}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onReturnToTitle();
            }}
            className="archive-menu-item"
          >
            <span>{t.titleBtn}</span>
          </button>
        </div>
      )}

      {/* 2. FOUR-SECTION LANDSCAPE BODY (A ~8% | B ~17% | C ~43% | D ~32%) */}
      <div className="details-grid">
        {/* SECTION A — Vertical Rider Selector (All 20 Heisei Riders, Static Compact Frames) */}
        <aside
          ref={selectorRef}
          className="details-section-a"
          aria-label="Switch Rider"
        >
          {RIDER_DATABASE.map((entry) => {
            const rec = roster.ownedRiders[entry.id];
            const entryOwned = rec?.ownershipStatus === 'OWNED';
            const entryRarity = resolveDisplayRarity(entry, previewRarities, roster);
            return (
              <SelectorPortraitItem
                key={entry.id}
                rider={entry}
                displayRarity={entryRarity}
                isSelected={entry.id === rider.id}
                isOwned={entryOwned}
                onSelect={onSelectRider}
              />
            );
          })}
        </aside>

        {/* SECTION B — Character Management Navigation (6 Tabs) */}
        <nav className="details-section-b" aria-label="Character Management Tabs">
          <div className="details-tab-list">
            {MANAGEMENT_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== 'STATUS') {
                      setAdvancedOpen(false);
                      setRarityUpgradeOpen(false);
                      setStarEnhancementOpen(false);
                    }
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`details-tab-btn ${isActive ? 'details-tab-btn-active' : ''}`}
                >
                  <span className="details-tab-marker" aria-hidden="true" />
                  <span className="details-tab-label-full">{t.tabs[tab.id]}</span>
                  <span className="details-tab-label-short">{t.tabsShort[tab.id]}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Dedicated Signature Card Management Menu (separate from 4-slot Equipment & Crest) */}
        {activeTab === 'CARD' ? (
          <div className="col-span-2 min-h-0 min-w-0 overflow-hidden bg-[#0C0E12] p-2">
            <RiderCardManagementView
              key={rider.id}
              rider={rider}
              roster={roster}
              inventory={effectiveInventory}
              isOwned={isOwned}
              lang={lang}
              onUpdateInventory={(nextInventory) => {
                effectiveCommitInventory(nextInventory);
              }}
            />
          </div>
        ) : (
        <>
        {/* SECTION C — Static Non-Chibi Full Art Centerpiece over Static Attribute Backdrop */}
        <div
          className="details-section-c"
          style={{
            backgroundImage: `radial-gradient(ellipse 68% 62% at 50% 48%, ${backdrop.dark} 0%, #0C0E12 78%), linear-gradient(180deg, #0C0E12 0%, ${backdrop.dark}55 58%, #0C0E12 100%)`,
          }}
        >
          {/* Static crisp pixel grid accent */}
          <div className="details-static-grid" aria-hidden="true" />

          {/* Static Attribute decorative pixels (zero animation) */}
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {backdrop.pixels.map((p, idx) => (
              <span
                key={idx}
                style={{
                  position: 'absolute',
                  left: p.x,
                  top: p.y,
                  width: `${p.s}px`,
                  height: `${p.s}px`,
                  backgroundColor: backdrop.accent,
                  opacity: p.o,
                }}
              />
            ))}
          </div>

          {/* Static Full Art (no frame around full body, preserves aspect ratio) */}
          <div className="details-fullart-stage">
            {showFullArt && fullArtSrc ? (
              <img
                src={fullArtSrc}
                alt={`${rider.fullName} — ${displayedFormName}`}
                draggable={false}
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFullArtFailed(true)}
                className={`pixel-art details-fullart-img ${
                  !isOwned ? 'brightness-[0.72] saturate-[0.78]' : ''
                }`}
              />
            ) : (
              <FullBodySilhouette rider={rider} attribute={effectiveTraits.attribute} />
            )}
          </div>

          {/* Phase 03.5.5-F: Equipment slot overlay around static transparent Full Art */}
          {activeTab === 'EQUIPMENT' && (
            <EquipmentStageSlotsOverlay
              loadout={getRiderEquipmentLoadout(
                roster,
                rider.id,
                activePreviewForm?.formId ?? null
              )}
              inventory={effectiveInventory}
              lang={lang}
              onOpenSlot={(slot) => {
                setEquipInitialSlot(slot);
                setEquipInventoryOpen(true);
              }}
            />
          )}

          {/* Quiet static caption when previewing an alternate form */}
          {isPreviewingAlternate && (
            <div className="details-preview-notice">
              <span>PREVIEW: {displayedFormName}</span>
              <button
                type="button"
                onClick={() => setPreviewFormId(null)}
                className="archive-link-btn ml-2"
              >
                Return to Base
              </button>
            </div>
          )}

          {/* Static unowned read-only label */}
          {!isOwned && (
            <div className="details-unowned-tag" aria-label={t.notOwned}>
              <PixelLockIcon className="h-3 w-3" />
              <span>{t.notOwned}</span>
            </div>
          )}
        </div>

        {/* SECTION D — Character Information & Tab Content */}
        <aside className="details-section-d" aria-label="Character Information">
          {activeTab === 'STATUS' && (
            <div className="flex h-full flex-col gap-3">
              {/* Identity Block */}
              <div className="details-panel-block">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[10px] tracking-[0.1em] text-[#9299A6]">
                      <span>{rider.era}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        NO.{String(rider.eraIndex).padStart(2, '0')}
                      </span>
                    </div>
                    <h2 className="font-pixel mt-1 text-xs leading-snug text-[#E8E9ED] sm:text-sm">
                      {rider.name.toUpperCase()}
                    </h2>
                    <div className="mt-0.5 text-xs text-[#9299A6]">
                      {displayedFormName}
                    </div>
                    {rider.title && (
                      <div className="mt-1 text-[10px] font-medium text-[#D4B477]">
                        {rider.title}
                      </div>
                    )}
                    {rider.combatIdentity && (
                      <div className="mt-0.5 text-[10px] text-[#9299A6]">
                        {rider.combatIdentity}
                      </div>
                    )}
                  </div>

                  {/* Compact static Rarity emblem + Rarity Upgrade action */}
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <div
                      className="details-rarity-chip"
                      style={
                        activeDisplayRarity
                          ? {
                              borderColor: RARITIES[activeDisplayRarity].primaryColor,
                              color: RARITIES[activeDisplayRarity].highlightColor,
                            }
                          : undefined
                      }
                      title={isPreviewRarity ? 'Development frame preview tier' : undefined}
                    >
                      <span className="font-pixel text-[8px] leading-none">
                        {activeDisplayRarity ?? 'TBD'}
                      </span>
                    </div>
                    {isRarityUpgraded && (
                      <span className="text-[9px] text-[#9299A6]">
                        {t.originalRarity}: {activeOriginalRarity}
                      </span>
                    )}
                    {isProgressionTargetOwned && (
                      <StarRatingRow starLevel={statCalc.starLevel} size="sm" />
                    )}
                  </div>
                </div>

                {/* Attribute, Class, Ownership quiet row */}
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                  <span
                    className="inline-flex items-center gap-1 font-medium"
                    style={{ color: attributeMeta.color }}
                  >
                    <AttributeIcon attribute={effectiveTraits.attribute} size="xs" />
                    {lang === 'th' ? ATTRIBUTE_LABELS_TH[effectiveTraits.attribute] : attributeMeta.displayName}
                  </span>
                  <span aria-hidden="true" className="text-[#303642]">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#E8E9ED]">
                    <PixelClassIcon riderClass={effectiveTraits.riderClass} className="h-3.5 w-3.5" />
                    {lang === 'th' ? CLASS_LABELS_TH[effectiveTraits.riderClass] : classMeta.displayName}
                  </span>
                  <span aria-hidden="true" className="text-[#303642]">
                    ·
                  </span>
                  <span className={isOwned ? 'text-[#D4B477]' : 'text-[#9299A6]'}>
                    {isOwned ? t.owned : t.notOwned}
                  </span>
                  {isPreviewRarity && (
                    <>
                      <span aria-hidden="true" className="text-[#303642]">
                        ·
                      </span>
                      <span className="text-[10px] text-[#9299A6]">{t.framePreview}</span>
                    </>
                  )}
                </div>

                {/* Focused Rarity Upgrade & Star Enhancement actions (Phase 03.5.3-A / 03.5.3-B) */}
                <div className="mt-2.5 grid grid-cols-1 gap-1.5 border-t border-[#303642]/70 pt-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setRarityUpgradeOpen(true)}
                    className="prog-action-btn prog-action-btn-gold w-full"
                    data-action="open-rarity-upgrade"
                  >
                    {t.rarityUpgrade}
                    {activeDisplayRarity ? ` · ${activeDisplayRarity}` : ''}
                    {isRarityUpgraded && statCalc.rarityBonusPercent > 0
                      ? ` (+${statCalc.rarityBonusPercent}%)`
                      : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStarEnhancementOpen(true)}
                    className="prog-action-btn prog-action-btn-gold w-full"
                    data-action="open-star-enhancement"
                  >
                    {t.starEnhancement}
                    {isProgressionTargetOwned ? ` · ${statCalc.starLevel}★` : ''}
                    {isProgressionTargetOwned && statCalc.starBonusPercent > 0
                      ? ` (+${statCalc.starBonusPercent}%)`
                      : ''}
                  </button>
                </div>
              </div>

              {/* Progression, Level Up & Rider Limit Break Block (Phase 03.5.1) */}
              <RiderProgressionPanel
                rider={rider}
                activeForm={activePreviewForm}
                roster={roster}
                inventory={effectiveInventory}
                onCommitProgression={effectiveCommitProgression}
              />

              {/* Calculated Character Stats Block (Phase 03.5.2 — Base + Level Growth + Limit Break) */}
              <div className="details-panel-block">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="text-[10px] font-semibold tracking-[0.08em] text-[#D4B477]">
                      {isProgressionTargetOwned ? t.characterStats : t.baseStats}
                    </span>
                    {isProgressionTargetOwned && (
                      <span className="text-[9px] font-semibold text-[#9299A6] tabular-nums">
                        LV.{statCalc.level} · LB {getLimitBreakRomanLabel(statCalc.limitBreakStage)}
                      </span>
                    )}
                    {!isProgressionTargetOwned && rider.isTemporaryBalance && (
                      <span className="text-[9px] text-[#9299A6]">({t.provisional})</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen(true)}
                    className="details-adv-btn shrink-0"
                  >
                    <PixelNavGlyph kind="info" />
                    <span>{t.advanced}</span>
                  </button>
                </div>

                <div className="divide-y divide-[#303642]/70">
                  {coreStats.map((stat) => (
                    <div
                      key={stat.key}
                      className="flex items-center justify-between py-1.5 text-xs"
                    >
                      <span className="text-[#9299A6]">{stat.shortLabel}</span>
                      <span className="font-semibold text-[#E8E9ED] tabular-nums">
                        {formatStatValue(statCalc.finalStats, stat.key, stat.unit)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'SKILLS' && (
            <div className="flex h-full flex-col gap-2.5">
              {/* Header & Four-Slot Selector (Basic / Active / Ultimate / Passive) */}
              <div className="details-panel-block">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold tracking-[0.08em] text-[#D4B477]">
                    {t.abilitiesHeader}
                  </span>
                  <span className="text-[10px] text-[#9299A6]">
                    {t.cooldownBased}
                  </span>
                </div>

                <div className="skill-slot-grid mt-2.5" role="tablist" aria-label="Rider ability categories">
                  {SKILL_SLOT_ORDER.map((slot) => {
                    const isSelected = slot.slotKey === selectedSkillSlot;
                    const slotSkill = resolvedSkills[slot.slotKey];
                    const accent = getSkillSlotAccent(slot.slotKey, attributeMeta.color);
                    const slotLabel = lang === 'th' ? SKILL_SLOT_LABELS_TH[slot.slotKey].label : slot.label;
                    const slotShort = lang === 'th' ? SKILL_SLOT_LABELS_TH[slot.slotKey].shortLabel : slot.shortLabel;
                    const slotLevel = getSkillLevel(
                      roster,
                      rider.id,
                      slot.slotKey,
                      activePreviewForm?.formId ?? null
                    );
                    const displaySlotLevel = slotLevel ?? 1;
                    return (
                      <button
                        key={slot.slotKey}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setSelectedSkillSlot(slot.slotKey)}
                        style={{
                          borderColor: isSelected ? accent : '#303642',
                        }}
                        className={`skill-slot-btn ${isSelected ? 'skill-slot-btn-active' : ''}`}
                        title={slotSkill ? `${slotLabel}: ${slotSkill.skillName} (LV.${displaySlotLevel})` : `${slotLabel}: ${t.underDev}`}
                      >
                        <SkillIcon
                          skillId={slotSkill?.skillId}
                          skillType={slot.skillType}
                          iconAsset={slotSkill?.iconAsset}
                          accentColor={slotSkill ? accent : '#5A6374'}
                          alt={slotSkill?.skillName ?? slotLabel}
                          className="h-9 w-9 border border-[#303642]/70"
                        />
                        <span
                          className="mt-1 text-[9px] font-semibold tracking-[0.03em]"
                          style={{ color: isSelected ? '#E8E9ED' : accent }}
                        >
                          {slotShort}
                        </span>
                        <span
                          className={`text-[8px] font-semibold leading-tight tabular-nums ${
                            slotLevel !== null ? 'text-[#D4B477]' : 'text-[#9299A6]'
                          }`}
                        >
                          LV.{displaySlotLevel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Skill Detail Panel */}
              <div className="details-panel-block">
                {selectedSkill ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className="skill-detail-icon-box overflow-hidden"
                          style={{ borderColor: selectedSkillAccent }}
                        >
                          <SkillIcon
                            skillId={selectedSkill.skillId}
                            skillType={selectedSkill.skillType}
                            iconAsset={selectedSkill.iconAsset}
                            accentColor={selectedSkillAccent}
                            alt={selectedSkill.skillName}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#E8E9ED]">
                            {selectedSkill.skillName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                            <span
                              className="font-semibold"
                              style={{ color: selectedSkillAccent }}
                            >
                              {lang === 'th'
                                ? SKILL_SLOT_LABELS_TH[selectedSkillSlot].label
                                : selectedSlotMeta.label}
                            </span>
                            {selectedSkill.developmentStatus === 'PROVISIONAL' && (
                              <span className="text-[#D4B477]">· {t.provisional}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[10px] font-semibold tabular-nums ${
                          selectedSkillInfo ? 'text-[#D4B477]' : 'text-[#9299A6]'
                        }`}
                      >
                        LV.{selectedSkillLevel} / {MAX_SKILL_LEVEL}
                      </span>
                    </div>

                    {/* Metadata Rows: Target, Cooldown (Active/Ultimate only), Passive Trigger */}
                    <div className="mt-2.5 divide-y divide-[#303642]/70 border-t border-[#303642]/70 text-[11px]">
                      <div className="flex items-center justify-between py-1.5">
                        <span className="text-[#9299A6]">{t.target}</span>
                        <span className="font-medium text-[#E8E9ED]">
                          {lang === 'th'
                            ? SKILL_TARGET_LABELS_TH[selectedSkill.targetType]
                            : SKILL_TARGET_LABELS[selectedSkill.targetType]}
                        </span>
                      </div>

                      {selectedSkill.secondaryTargetType && (
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9299A6]">{t.secondary}</span>
                          <span className="font-medium text-[#E8E9ED]">
                            {lang === 'th'
                              ? SKILL_TARGET_LABELS_TH[selectedSkill.secondaryTargetType]
                              : SKILL_TARGET_LABELS[selectedSkill.secondaryTargetType]}
                          </span>
                        </div>
                      )}

                      {(selectedSkill.skillType === 'ACTIVE_SKILL' ||
                        selectedSkill.skillType === 'ULTIMATE_SKILL') && (
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9299A6]">{t.cooldown}</span>
                          <span className="font-semibold text-[#D4B477] tabular-nums">
                            {typeof selectedSkill.cooldownSeconds === 'number'
                              ? `${selectedSkill.cooldownSeconds}${t.secondsSuffix}`
                              : 'TBD'}
                          </span>
                        </div>
                      )}

                      {typeof selectedSkill.initialCooldownSeconds === 'number' &&
                        selectedSkill.initialCooldownSeconds > 0 && (
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[#9299A6]">{t.initialCd}</span>
                            <span className="font-medium text-[#E8E9ED] tabular-nums">
                              {selectedSkill.initialCooldownSeconds}{t.secondsSuffix}
                            </span>
                          </div>
                        )}

                      {selectedSkill.skillType === 'BASIC_ATTACK' && (
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9299A6]">{t.activation}</span>
                          <span className="text-[#E8E9ED]">{t.autoNoCd}</span>
                        </div>
                      )}

                      {selectedSkill.skillType === 'PASSIVE_SKILL' &&
                        selectedSkill.passiveTrigger && (
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[#9299A6]">{t.trigger}</span>
                            <span className="font-medium text-[#A855F7]">
                              {lang === 'th'
                                ? PASSIVE_TRIGGER_LABELS_TH[selectedSkill.passiveTrigger]
                                : PASSIVE_TRIGGER_LABELS[selectedSkill.passiveTrigger]}
                            </span>
                          </div>
                        )}

                      {selectedSkill.skillType === 'PASSIVE_SKILL' &&
                        typeof selectedSkill.internalCooldownSeconds === 'number' && (
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[#9299A6]">{t.internalCd}</span>
                            <span className="text-[#E8E9ED] tabular-nums">
                              {selectedSkill.internalCooldownSeconds}{t.secondsSuffix}
                            </span>
                          </div>
                        )}

                      {selectedSkill.skillType === 'PASSIVE_SKILL' &&
                        typeof selectedSkill.maximumActivations === 'number' && (
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[#9299A6]">{t.maxActivations}</span>
                            <span className="text-[#E8E9ED] tabular-nums">
                              {selectedSkill.maximumActivations}
                            </span>
                          </div>
                        )}
                    </div>

                    {/* Description (Exact Thai copy when TH is active) */}
                    <p className="mt-2.5 border-t border-[#303642]/70 pt-2.5 text-[11px] leading-relaxed text-[#E8E9ED]/92">
                      {lang === 'th' && SKILL_DESCRIPTION_TH[selectedSkill.skillId]
                        ? SKILL_DESCRIPTION_TH[selectedSkill.skillId]
                        : selectedSkill.description}
                    </p>

                    {/* Passive Activation Conditions */}
                    {selectedSkill.activationConditions.length > 0 && (
                      <div className="mt-2 text-[10px] text-[#9299A6]">
                        <span className="font-semibold text-[#A855F7]">{t.condition}: </span>
                        {selectedSkill.activationConditions.join(' · ')}
                      </div>
                    )}

                    {/* Structured Effects & Status Effect References */}
                    {selectedSkill.effects.length > 0 && (
                      <div className="mt-2.5 space-y-1.5 border-t border-[#303642]/70 pt-2.5">
                        <div className="text-[10px] font-semibold tracking-[0.06em] text-[#9299A6]">
                          {t.effects}
                        </div>
                        {selectedSkill.effects.map((eff, idx) => {
                          const statusDef = eff.statusEffectId
                            ? STATUS_EFFECT_BY_ID[eff.statusEffectId]
                            : null;
                          const effLabel = statusDef
                            ? `${statusDef.statusName} (${statusDef.statusCategory})`
                            : eff.stackMechanicName
                              ? eff.stackMechanicName
                              : lang === 'th'
                                ? SKILL_EFFECT_LABELS_TH[eff.effectType]
                                : SKILL_EFFECT_LABELS[eff.effectType];
                          const statusDesc = statusDef
                            ? lang === 'th' && STATUS_DESC_TH[statusDef.statusId]
                              ? STATUS_DESC_TH[statusDef.statusId]
                              : statusDef.description
                            : null;
                          return (
                            <div
                              key={`${eff.effectType}_${idx}`}
                              className="skill-effect-row"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E8E9ED]">
                                  {statusDef && (
                                    <StatusIcon
                                      category={statusDef.statusCategory}
                                      iconAsset={statusDef.iconAsset}
                                      alt={statusDef.statusName}
                                      className="h-3.5 w-3.5 shrink-0"
                                    />
                                  )}
                                  {effLabel}
                                </span>
                                {(() => {
                                  if (!eff.scalingStat || typeof eff.scalingMultiplier !== 'number') {
                                    return null;
                                  }
                                  if (eff.effectType === 'DEATH_PREVENTION') {
                                    return (
                                      <span className="text-[10px] font-semibold text-[#D4B477] tabular-nums">
                                        {t.sharedTeamLimitLabel}
                                      </span>
                                    );
                                  }
                                  const multKey = `effects[${idx}].scalingMultiplier`;
                                  const resolvedMultRaw =
                                    selectedResolvedSkill?.scaledParameters[multKey];
                                  const resolvedMult =
                                    typeof resolvedMultRaw === 'number'
                                      ? resolvedMultRaw
                                      : eff.scalingMultiplier;
                                  const entry = selectedResolvedSkill?.parameterEntries.find(
                                    (p) => p.parameterKey === multKey
                                  );
                                  const improved = Boolean(
                                    entry?.hasAwakeningOverride || entry?.hasLevelImprovement
                                  );
                                  const sourceLabel =
                                    eff.scalingSource === 'CASTER_MAX_HP'
                                      ? t.casterMaxHpLabel
                                      : eff.scalingSource === 'RECIPIENT_MAX_HP'
                                        ? t.recipientMaxHpLabel
                                        : eff.scalingStat;
                                  return (
                                    <span
                                      className={`text-[10px] font-semibold tabular-nums ${
                                        improved ? 'text-[#22C55E]' : 'text-[#D4B477]'
                                      }`}
                                    >
                                      {eff.hitCount && eff.hitCount > 1
                                        ? `${eff.hitCount}×${formatMultiplierAsPercent(resolvedMult)} ${sourceLabel} (${formatMultiplierAsPercent(eff.hitCount * resolvedMult)})`
                                        : `${formatMultiplierAsPercent(resolvedMult)} ${sourceLabel}`}
                                    </span>
                                  );
                                })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction === 'number' && (() => {
                                    const advKey = `effects[${idx}].actionAdvanceFraction`;
                                    const raw = selectedResolvedSkill?.scaledParameters[advKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.actionAdvanceFraction;
                                    const improved = val > eff.actionAdvanceFraction;
                                    return (
                                      <span
                                        className={`text-[10px] font-semibold tabular-nums ${
                                          improved ? 'text-[#22C55E]' : 'text-[#45D9FF]'
                                        }`}
                                      >
                                        +{formatMultiplierAsPercent(val)} Advance
                                      </span>
                                    );
                                  })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints === 'number' && (() => {
                                    const healKey = `effects[${idx}].healingBonusPoints`;
                                    const raw = selectedResolvedSkill?.scaledParameters[healKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.healingBonusPoints;
                                    return (
                                      <span className="text-[10px] font-semibold text-[#22C55E] tabular-nums">
                                        +{formatScaledPercentage(val)} Healing
                                      </span>
                                    );
                                  })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints !== 'number' &&
                                  typeof eff.damageDealtBonusPoints === 'number' && (() => {
                                    const dmgKey = `effects[${idx}].damageDealtBonusPoints`;
                                    const raw = selectedResolvedSkill?.scaledParameters[dmgKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.damageDealtBonusPoints;
                                    const entry = selectedResolvedSkill?.parameterEntries.find(
                                      (p) => p.parameterKey === dmgKey
                                    );
                                    const improved = Boolean(
                                      entry?.hasAwakeningOverride || entry?.hasLevelImprovement
                                    );
                                    return (
                                      <span
                                        className={`text-[10px] font-semibold tabular-nums ${
                                          improved ? 'text-[#22C55E]' : 'text-[#D4B477]'
                                        }`}
                                      >
                                        +{formatScaledPercentage(val)} DMG Dealt
                                      </span>
                                    );
                                  })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints !== 'number' &&
                                  typeof eff.damageDealtBonusPoints !== 'number' &&
                                  typeof eff.effectHitRateBonusPoints === 'number' && (
                                    <span className="text-[10px] font-semibold text-[#22C55E] tabular-nums">
                                      +{eff.effectHitRateBonusPoints}% EHR
                                    </span>
                                  )}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints !== 'number' &&
                                  typeof eff.damageDealtBonusPoints !== 'number' &&
                                  typeof eff.effectHitRateBonusPoints !== 'number' &&
                                  typeof eff.effectResistanceBonusPoints === 'number' && (() => {
                                    const eresKey = `effects[${idx}].effectResistanceBonusPoints`;
                                    const raw = selectedResolvedSkill?.scaledParameters[eresKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.effectResistanceBonusPoints;
                                    const awakened = val > eff.effectResistanceBonusPoints;
                                    return (
                                      <span
                                        className={`text-[10px] font-semibold tabular-nums ${
                                          awakened ? 'text-[#22C55E]' : 'text-[#45D9FF]'
                                        }`}
                                      >
                                        +{val} {t.percentagePointsSuffix} ERES
                                      </span>
                                    );
                                  })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints !== 'number' &&
                                  typeof eff.damageDealtBonusPoints !== 'number' &&
                                  typeof eff.effectHitRateBonusPoints !== 'number' &&
                                  typeof eff.effectResistanceBonusPoints !== 'number' &&
                                  typeof eff.blockRateBonusPoints === 'number' && (() => {
                                    const blockKey = `effects[${idx}].blockRateBonusPoints`;
                                    const raw = selectedResolvedSkill?.scaledParameters[blockKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.blockRateBonusPoints;
                                    const awakened = val > eff.blockRateBonusPoints;
                                    return (
                                      <span
                                        className={`text-[10px] font-semibold tabular-nums ${
                                          awakened ? 'text-[#22C55E]' : 'text-[#D4B477]'
                                        }`}
                                      >
                                        +{val}% Block Rate
                                      </span>
                                    );
                                  })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints !== 'number' &&
                                  typeof eff.damageDealtBonusPoints !== 'number' &&
                                  typeof eff.effectHitRateBonusPoints !== 'number' &&
                                  typeof eff.effectResistanceBonusPoints !== 'number' &&
                                  typeof eff.blockRateBonusPoints !== 'number' &&
                                  typeof eff.cleanseCount === 'number' && (() => {
                                    const cleanseKey = `effects[${idx}].cleanseCount`;
                                    const raw = selectedResolvedSkill?.scaledParameters[cleanseKey];
                                    const val = typeof raw === 'number' ? raw : eff.cleanseCount;
                                    const awakened = val > eff.cleanseCount;
                                    return (
                                      <span
                                        className={`text-[10px] font-semibold tabular-nums ${
                                          awakened ? 'text-[#22C55E]' : 'text-[#45D9FF]'
                                        }`}
                                      >
                                        {t.cleanseLabel} {val}
                                      </span>
                                    );
                                  })()}
                                {!eff.scalingMultiplier &&
                                  typeof eff.actionAdvanceFraction !== 'number' &&
                                  typeof eff.healingBonusPoints !== 'number' &&
                                  typeof eff.damageDealtBonusPoints !== 'number' &&
                                  typeof eff.effectHitRateBonusPoints !== 'number' &&
                                  typeof eff.effectResistanceBonusPoints !== 'number' &&
                                  typeof eff.blockRateBonusPoints !== 'number' &&
                                  typeof eff.cleanseCount !== 'number' &&
                                  typeof eff.bonusCritRatePoints !== 'number' &&
                                  typeof eff.flatValue === 'number' &&
                                  (() => {
                                    const flatKey = `effects[${idx}].flatValue`;
                                    const raw = selectedResolvedSkill?.scaledParameters[flatKey];
                                    const val = typeof raw === 'number' ? raw : eff.flatValue;
                                    const entry = selectedResolvedSkill?.parameterEntries.find(
                                      (p) => p.parameterKey === flatKey
                                    );
                                    const improved = Boolean(
                                      entry?.hasAwakeningOverride || entry?.hasLevelImprovement
                                    );
                                    return (
                                      <span
                                        className={`text-[10px] font-semibold tabular-nums ${
                                          improved ? 'text-[#22C55E]' : 'text-[#D4B477]'
                                        }`}
                                      >
                                        +{formatScaledPercentage(val)}
                                      </span>
                                    );
                                  })()}
                              </div>

                              {(typeof eff.activationProbability === 'number' &&
                                eff.activationProbability < 100) ||
                              typeof eff.durationSeconds === 'number' ||
                              Boolean(eff.durationLabel) ||
                              typeof eff.stackLimit === 'number' ||
                              typeof eff.stackCountApplied === 'number' ||
                              typeof eff.bonusCritRatePoints === 'number' ||
                              typeof eff.defIgnorePercent === 'number' ||
                              typeof eff.perStackScalingMultiplier === 'number' ||
                              typeof eff.perStackBonusFactor === 'number' ||
                              typeof eff.bonusCritDamagePointsPerStack === 'number' ||
                              typeof eff.perStackDefBonusPoints === 'number' ||
                              typeof eff.perStackSpdBonusPoints === 'number' ||
                              typeof eff.perStackDamageReductionPoints === 'number' ||
                              typeof eff.actionDelayFraction === 'number' ||
                              typeof eff.cooldownReductionSeconds === 'number' ||
                              typeof eff.conditionalDamageBonusFraction === 'number' ||
                              Boolean(eff.deathPreventionRules) ||
                              Boolean(eff.selfReviveRules) ||
                              eff.attributeResolution?.mode === 'ADVANTAGE_AGAINST_LOCKED_TARGET' ||
                              Boolean(eff.resourceId) ||
                              eff.consumesStacks ||
                              eff.doesNotConsumeTargetStatus ||
                              eff.auraSourceBound ||
                              eff.appliesAfterDamage ||
                              eff.noExtraAction ? (
                                <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-[#9299A6] tabular-nums">
                                  {typeof eff.activationProbability === 'number' &&
                                    eff.activationProbability < 100 && (() => {
                                      const probKey = `effects[${idx}].activationProbability`;
                                      const raw = selectedResolvedSkill?.scaledParameters[probKey];
                                      const val =
                                        typeof raw === 'number' ? raw : eff.activationProbability;
                                      return (
                                        <span
                                          className={
                                            val > eff.activationProbability ? 'text-[#22C55E]' : undefined
                                          }
                                        >
                                          {t.baseChance}: {val}%
                                        </span>
                                      );
                                    })()}
                                  {typeof eff.stackCountApplied === 'number' &&
                                    eff.stackCountApplied > 1 && (
                                      <span className="text-[#E8E9ED]">
                                        Applies {eff.stackCountApplied} Stacks
                                      </span>
                                    )}
                                  {typeof eff.bonusCritRatePoints === 'number' && (() => {
                                    const critKey = `effects[${idx}].bonusCritRatePoints`;
                                    const raw = selectedResolvedSkill?.scaledParameters[critKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.bonusCritRatePoints;
                                    return (
                                      <span
                                        className={
                                          val > eff.bonusCritRatePoints
                                            ? 'text-[#22C55E]'
                                            : 'text-[#E8E9ED]'
                                        }
                                      >
                                        +{val}% CRIT Rate
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.defIgnorePercent === 'number' && (() => {
                                    const defKey = `effects[${idx}].defIgnorePercent`;
                                    const raw = selectedResolvedSkill?.scaledParameters[defKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.defIgnorePercent;
                                    return (
                                      <span
                                        className={
                                          val > eff.defIgnorePercent
                                            ? 'text-[#22C55E]'
                                            : 'text-[#E8E9ED]'
                                        }
                                      >
                                        Ignores {val}% DEF
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.perStackScalingMultiplier === 'number' && (() => {
                                    const perStackKey = `effects[${idx}].perStackScalingMultiplier`;
                                    const raw = selectedResolvedSkill?.scaledParameters[perStackKey];
                                    const perStackVal =
                                      typeof raw === 'number' ? raw : eff.perStackScalingMultiplier;
                                    const entry = selectedResolvedSkill?.parameterEntries.find(
                                      (p) => p.parameterKey === perStackKey
                                    );
                                    const improved = Boolean(
                                      entry?.hasAwakeningOverride || entry?.hasLevelImprovement
                                    );
                                    const resolvedMaxStacks =
                                      typeof eff.maxAdditionalScalingMultiplier === 'number' &&
                                      eff.perStackScalingMultiplier > 0
                                        ? Math.round(
                                            eff.maxAdditionalScalingMultiplier /
                                              eff.perStackScalingMultiplier
                                          ) +
                                          ((selectedResolvedSkill?.starLevel ?? 0) >= 3 &&
                                          eff.stackMechanicName === 'Rouse Stack'
                                            ? 1
                                            : 0) +
                                          ((selectedResolvedSkill?.starLevel ?? 0) >= 4 &&
                                          eff.resourceId === 'GAIM_ARMOR_STACK'
                                            ? 1
                                            : 0)
                                        : null;
                                    return (
                                      <span className={improved ? 'text-[#22C55E]' : 'text-[#E8E9ED]'}>
                                        +{formatMultiplierAsPercent(perStackVal)}{' '}
                                        {eff.scalingStat ?? 'ATK'}/Stack
                                        {resolvedMaxStacks !== null
                                          ? ` (max +${formatMultiplierAsPercent(perStackVal * resolvedMaxStacks)})`
                                          : ''}
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.perStackBonusFactor === 'number' && (() => {
                                    const condFactorEntry =
                                      selectedResolvedSkill?.conditionalEffects.find(
                                        (c) => typeof c.effectParameters.perStackBonusFactor === 'number'
                                      );
                                    const resolvedFactor =
                                      typeof condFactorEntry?.effectParameters.perStackBonusFactor ===
                                      'number'
                                        ? condFactorEntry.effectParameters.perStackBonusFactor
                                        : eff.perStackBonusFactor;
                                    const improved = resolvedFactor > eff.perStackBonusFactor;
                                    const stackLabel =
                                      eff.resourceId && COMBAT_RESOURCES[eff.resourceId]
                                        ? COMBAT_RESOURCES[eff.resourceId].displayName
                                        : eff.statusEffectId ?? 'Stack';
                                    const effectiveMaxCondStacks =
                                      typeof eff.maxConditionalStacks === 'number'
                                        ? eff.resourceId === 'DECADE_RIDER_CARD' &&
                                          (selectedResolvedSkill?.starLevel ?? 0) >= 3
                                          ? Math.max(eff.maxConditionalStacks, 4)
                                          : eff.maxConditionalStacks
                                        : null;
                                    return (
                                      <span className={improved ? 'text-[#22C55E]' : 'text-[#E8E9ED]'}>
                                        +{Math.round(resolvedFactor * 100)}%/{stackLabel}
                                        {effectiveMaxCondStacks !== null
                                          ? ` (max ${effectiveMaxCondStacks})`
                                          : ''}
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.bonusCritDamagePointsPerStack === 'number' && (() => {
                                    const cdKey = `effects[${idx}].bonusCritDamagePointsPerStack`;
                                    const raw = selectedResolvedSkill?.scaledParameters[cdKey];
                                    const val =
                                      typeof raw === 'number'
                                        ? raw
                                        : eff.bonusCritDamagePointsPerStack;
                                    const improved = val > eff.bonusCritDamagePointsPerStack;
                                    const effectiveMaxStacks =
                                      typeof eff.maxConditionalStacks === 'number'
                                        ? eff.resourceId === 'OOO_CORE_MEDAL' &&
                                          (selectedResolvedSkill?.starLevel ?? 0) >= 3
                                          ? Math.max(eff.maxConditionalStacks, 4)
                                          : eff.maxConditionalStacks
                                        : null;
                                    return (
                                      <span className={improved ? 'text-[#22C55E]' : 'text-[#E8E9ED]'}>
                                        +{val}% CRIT DMG/
                                        {eff.resourceId && COMBAT_RESOURCES[eff.resourceId]
                                          ? COMBAT_RESOURCES[eff.resourceId].displayName
                                          : 'Stack'}
                                        {effectiveMaxStacks !== null
                                          ? ` (max +${val * effectiveMaxStacks}%)`
                                          : ''}
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.perStackDefBonusPoints === 'number' && (() => {
                                    const defKey = `effects[${idx}].perStackDefBonusPoints`;
                                    const stackKey = `effects[${idx}].stackLimit`;
                                    const rawDef = selectedResolvedSkill?.scaledParameters[defKey];
                                    const rawStacks = selectedResolvedSkill?.scaledParameters[stackKey];
                                    const defVal =
                                      typeof rawDef === 'number'
                                        ? rawDef
                                        : eff.perStackDefBonusPoints;
                                    const maxStacks =
                                      typeof rawStacks === 'number'
                                        ? rawStacks
                                        : typeof eff.stackLimit === 'number'
                                          ? eff.stackLimit
                                          : null;
                                    const maxDef =
                                      maxStacks !== null
                                        ? Math.round(defVal * maxStacks * 1e6) / 1e6
                                        : null;
                                    const improved =
                                      defVal > eff.perStackDefBonusPoints ||
                                      (maxStacks !== null &&
                                        typeof eff.stackLimit === 'number' &&
                                        maxStacks > eff.stackLimit);
                                    return (
                                      <span className={improved ? 'text-[#22C55E]' : 'text-[#E8E9ED]'}>
                                        +{formatScaledPercentage(defVal)} DEF/Stack
                                        {maxDef !== null
                                          ? ` (max +${formatScaledPercentage(maxDef)})`
                                          : ''}
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.perStackSpdBonusPoints === 'number' && (
                                    <span className="text-[#45D9FF]">
                                      +{eff.perStackSpdBonusPoints}% SPD/Stack
                                      {typeof eff.stackLimit === 'number'
                                        ? ` (max +${eff.perStackSpdBonusPoints * eff.stackLimit}%)`
                                        : ''}
                                    </span>
                                  )}
                                  {typeof eff.perStackDamageReductionPoints === 'number' && (() => {
                                    const drKey = `effects[${idx}].perStackDamageReductionPoints`;
                                    const stackKey = `effects[${idx}].stackLimit`;
                                    const rawDr = selectedResolvedSkill?.scaledParameters[drKey];
                                    const rawStacks = selectedResolvedSkill?.scaledParameters[stackKey];
                                    const drVal =
                                      typeof rawDr === 'number'
                                        ? rawDr
                                        : eff.perStackDamageReductionPoints;
                                    const maxStacks =
                                      typeof rawStacks === 'number'
                                        ? rawStacks
                                        : typeof eff.stackLimit === 'number'
                                          ? eff.stackLimit
                                          : null;
                                    const maxDr =
                                      maxStacks !== null
                                        ? Math.round(drVal * maxStacks * 1e6) / 1e6
                                        : null;
                                    return (
                                      <span className="text-[#22C55E]">
                                        -{formatScaledPercentage(drVal)} DMG Taken/Stack
                                        {maxDr !== null
                                          ? ` (max -${formatScaledPercentage(maxDr)})`
                                          : ''}
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.actionDelayFraction === 'number' && (
                                    <span className="text-[#A855F7]">
                                      Delay {Math.round(eff.actionDelayFraction * 100)}% Action Interval ({t.protectedUnchangedLabel})
                                    </span>
                                  )}
                                  {typeof eff.cooldownReductionSeconds === 'number' && (() => {
                                    const cdKey = `effects[${idx}].cooldownReductionSeconds`;
                                    const rawCd = selectedResolvedSkill?.scaledParameters[cdKey];
                                    const cdVal =
                                      typeof rawCd === 'number'
                                        ? rawCd
                                        : eff.cooldownReductionSeconds;
                                    const awakened = cdVal > eff.cooldownReductionSeconds;
                                    return (
                                      <span className={awakened ? 'text-[#22C55E]' : 'text-[#45D9FF]'}>
                                        -{cdVal}s Active CD (other living allies · {t.protectedUnchangedLabel})
                                      </span>
                                    );
                                  })()}
                                  {typeof eff.conditionalDamageBonusFraction === 'number' && (() => {
                                    const condOverride = selectedResolvedSkill?.conditionalEffects.find(
                                      (c) => typeof c.effectParameters.conditionalDamageBonusFraction === 'number'
                                    );
                                    const frac =
                                      typeof condOverride?.effectParameters.conditionalDamageBonusFraction === 'number'
                                        ? condOverride.effectParameters.conditionalDamageBonusFraction
                                        : eff.conditionalDamageBonusFraction;
                                    const awakened = frac > eff.conditionalDamageBonusFraction;
                                    return (
                                      <span className={awakened ? 'text-[#22C55E]' : 'text-[#D4B477]'}>
                                        +{Math.round(frac * 100)}% DMG vs {eff.conditionalRequiredStatusId === 'SLOW' ? 'SPD Down' : (eff.conditionalRequiredStatusId ?? 'Condition')}
                                      </span>
                                    );
                                  })()}
                                  {eff.deathPreventionRules && (
                                    <span className="text-[#D4B477]">
                                      {eff.deathPreventionRules.maxActivationsPerBattle}× Team/Battle · HP→{eff.deathPreventionRules.minimumHpOnSave} ({t.protectedUnchangedLabel})
                                    </span>
                                  )}
                                  {eff.selfReviveRules && (() => {
                                    const multKey = `effects[${idx}].scalingMultiplier`;
                                    const raw = selectedResolvedSkill?.scaledParameters[multKey];
                                    const reviveFrac =
                                      typeof raw === 'number'
                                        ? raw
                                        : eff.selfReviveRules.restoresHpFractionOfMaxHp;
                                    const improved =
                                      reviveFrac > eff.selfReviveRules.restoresHpFractionOfMaxHp;
                                    return (
                                      <span className={improved ? 'text-[#22C55E]' : 'text-[#D4B477]'}>
                                        Self-Revive Only · {eff.selfReviveRules.maxActivationsPerBattle}×/Battle ({t.protectedUnchangedLabel}) · {formatMultiplierAsPercent(reviveFrac)} Max HP
                                      </span>
                                    );
                                  })()}
                                  {eff.attributeResolution?.mode === 'ADVANTAGE_AGAINST_LOCKED_TARGET' && (
                                    <span className="text-[#45D9FF]">
                                      Advantage vs Target (1.20×)
                                    </span>
                                  )}
                                  {eff.resourceId && COMBAT_RESOURCES[eff.resourceId] && (
                                    <span className="text-[#D4B477]">
                                      {eff.effectType === 'RESOURCE_GAIN'
                                        ? `+${eff.resourceAmount ?? 1} ${COMBAT_RESOURCES[eff.resourceId].displayName} (max ${COMBAT_RESOURCES[eff.resourceId].maxValue})`
                                        : eff.effectType === 'RESOURCE_CONSUME'
                                          ? `Consumes all ${COMBAT_RESOURCES[eff.resourceId].displayName} (usable at 0)`
                                          : COMBAT_RESOURCES[eff.resourceId].displayName}
                                    </span>
                                  )}
                                  {eff.consumesStacks && !eff.resourceId && (
                                    <span className="text-[#D4B477]">
                                      Consumes all {eff.stackMechanicName ?? 'Stacks'} (usable at 0)
                                    </span>
                                  )}
                                  {eff.doesNotConsumeTargetStatus && (
                                    <span className="text-[#9299A6]">
                                      Keeps target stacks
                                    </span>
                                  )}
                                  {eff.auraSourceBound && (
                                    <span className="text-[#9299A6]">
                                      Active while alive
                                    </span>
                                  )}
                                  {eff.appliesAfterDamage && (
                                    <span className="text-[#9299A6]">
                                      After damage
                                    </span>
                                  )}
                                  {eff.noExtraAction && (
                                    <span className="text-[#9299A6]">
                                      No extra action
                                    </span>
                                  )}
                                  {typeof eff.durationSeconds === 'number' && (() => {
                                    const durKey = `effects[${idx}].durationSeconds`;
                                    const raw = selectedResolvedSkill?.scaledParameters[durKey];
                                    const val =
                                      typeof raw === 'number' ? raw : eff.durationSeconds;
                                    return (
                                      <span
                                        className={val > eff.durationSeconds ? 'text-[#22C55E]' : undefined}
                                      >
                                        {t.duration}: {val}{t.secondsSuffix}
                                      </span>
                                    );
                                  })()}
                                  {!eff.durationSeconds && eff.durationLabel && (
                                    <span>{eff.durationLabel}</span>
                                  )}
                                  {typeof eff.stackLimit === 'number' && (() => {
                                    const stackKey = `effects[${idx}].stackLimit`;
                                    const raw = selectedResolvedSkill?.scaledParameters[stackKey];
                                    const val = typeof raw === 'number' ? raw : eff.stackLimit;
                                    return (
                                      <span className={val > eff.stackLimit ? 'text-[#22C55E]' : undefined}>
                                        {t.maxStacks}: {val}
                                      </span>
                                    );
                                  })()}
                                </div>
                              ) : null}

                              {eff.activationCondition && (
                                <p className="mt-0.5 text-[10px] leading-snug text-[#D4B477]/90">
                                  {t.condition}: {eff.activationCondition}
                                </p>
                              )}

                              {eff.applicationRule && (
                                <p className="mt-0.5 text-[10px] leading-snug text-[#9299A6]">
                                  {eff.applicationRule}
                                </p>
                              )}

                              {statusDesc && (
                                <p className="mt-0.5 text-[10px] leading-snug text-[#9299A6]">
                                  {statusDesc}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Centralized Resolver Summary: Unconditional Awakening Overrides, Separate Conditional Effects & Scaling Status */}
                    {selectedResolvedSkill && (
                      <div className="mt-2.5 space-y-1.5 border-t border-[#303642]/70 pt-2">
                        {selectedResolvedSkill.appliedAwakenings.some(
                          (a) => a.role === 'PARAMETER_OVERRIDE'
                        ) && (
                          <div className="border border-[#22C55E]/40 bg-[#112419]/60 px-2 py-1 text-[10px]">
                            <div className="font-semibold text-[#22C55E]">
                              {t.awakeningOverridesLabel}
                            </div>
                            <div className="mt-0.5 space-y-0.5 text-[#E8E9ED]/90">
                              {selectedResolvedSkill.appliedAwakenings
                                .filter((a) => a.role === 'PARAMETER_OVERRIDE')
                                .map((awk) => (
                                  <div key={awk.awakeningId} className="leading-snug">
                                    <span className="text-[#D4B477]">★{awk.requiredStar}</span>{' '}
                                    {awk.displayName}
                                  </div>
                                ))}
                            </div>
                          </div>
                        )}

                        {selectedResolvedSkill.conditionalScalingParameters.length > 0 && (
                          <div className="border border-[#A855F7]/45 bg-[#1E1629]/70 px-2 py-1.5 text-[10px]">
                            <div className="font-semibold text-[#C06EFF]">
                              {t.conditionalScalingLabel}
                            </div>
                            <div className="mt-0.5 space-y-1">
                              {selectedResolvedSkill.conditionalScalingParameters.map((cs) => {
                                const displayLabel =
                                  (lang === 'th' ? cs.displayLabelTh : cs.displayLabelEn) ??
                                  t.photonBloodCritDmgLabel;
                                const isPerStack =
                                  typeof cs.resolvedMaxStacks === 'number' &&
                                  typeof cs.maxStackCombinedValue === 'number';
                                const isBleedPerTick =
                                  cs.unit === 'ATK_PERCENT_PER_STACK_PER_TICK';
                                const isRecipientMaxHp =
                                  cs.unit === 'RECIPIENT_MAX_HP_PERCENT';
                                const valueText = isBleedPerTick
                                  ? `${cs.combinedValue}% ATK / ${t.stackUnitLabel} / ${cs.tickIntervalSeconds ?? 2}${t.secondsSuffix}`
                                  : isRecipientMaxHp
                                    ? `${formatScaledPercentage(cs.combinedValue)} ${t.recipientMaxHpLabel}`
                                    : `+${cs.combinedValue} ${t.percentagePointsSuffix}`;
                                const hasReplacedBase =
                                  typeof cs.awakenedBaseValue === 'number' &&
                                  cs.awakenedBaseValue !== cs.baseValue;
                                return (
                                  <div key={cs.parameterKey} className="leading-snug">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[#E8E9ED]/90">{displayLabel}</span>
                                      <span
                                        className={`font-semibold tabular-nums ${
                                          cs.levelScaledBonus > (cs.awakenedBaseValue ?? cs.baseValue) ||
                                          cs.awakeningBonus > 0 ||
                                          hasReplacedBase
                                            ? 'text-[#22C55E]'
                                            : 'text-[#D4B477]'
                                        }`}
                                      >
                                        {valueText}
                                      </span>
                                    </div>
                                    <div className="text-[9px] text-[#9299A6]">
                                      {t.condition}:{' '}
                                      {lang === 'th' ? cs.conditionLabelTh : cs.conditionLabelEn}
                                    </div>
                                    {hasReplacedBase && (
                                      <div className="text-[9px] text-[#D4B477]/90 tabular-nums">
                                        {t.awakeningBaseLabel}:{' '}
                                        {formatScaledPercentage(cs.awakenedBaseValue!)} (
                                        {t.includesAwakeningLabel}:{' '}
                                        {formatScaledPercentage(cs.baseValue)} →{' '}
                                        {formatScaledPercentage(cs.awakenedBaseValue!)})
                                      </div>
                                    )}
                                    {isPerStack && (
                                      <div className="text-[9px] text-[#D4B477]/90 tabular-nums">
                                        {t.maxStacks}: {cs.resolvedMaxStacks} →{' '}
                                        {isBleedPerTick
                                          ? `${cs.maxStackCombinedValue}% ATK/${t.tickUnitLabel}`
                                          : cs.requiresActiveStatusId === 'OOO_CORE_MEDAL'
                                            ? `+${cs.maxStackCombinedValue} ${t.percentagePointsSuffix} CRIT Rate`
                                            : cs.category === 'PASSIVE_DAMAGE_BONUS'
                                              ? `+${cs.maxStackCombinedValue}% Direct DMG`
                                              : `+${cs.maxStackCombinedValue}% ATK`}
                                      </div>
                                    )}
                                    {cs.doesNotModifyGlobalStatus && (
                                      <div className="text-[9px] text-[#9299A6]">
                                        {t.sourceScopedStatusNote}
                                      </div>
                                    )}
                                    {cs.awakeningBonus > 0 && (
                                      <div className="text-[9px] text-[#D4B477]/90 tabular-nums">
                                        {t.skillLevelBonusLabel}: +{cs.levelScaledBonus}{' '}
                                        {t.percentagePointsSuffix} · {t.includesAwakeningLabel}: +
                                        {cs.awakeningBonus} {t.percentagePointsSuffix}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {selectedResolvedSkill.conditionalEffects.length > 0 && (
                          <div className="border border-[#D4B477]/40 bg-[#261E11]/50 px-2 py-1 text-[10px]">
                            <div className="font-semibold text-[#D4B477]">
                              {t.conditionalEffectsLabel}
                            </div>
                            <div className="mt-0.5 space-y-0.5 text-[#E8E9ED]/90">
                              {selectedResolvedSkill.conditionalEffects.map((cond) => {
                                const addHealMult =
                                  typeof cond.effectParameters.additionalLowHpScalingMultiplier === 'number'
                                    ? cond.effectParameters.additionalLowHpScalingMultiplier
                                    : null;
                                const baseMult =
                                  typeof selectedResolvedSkill.scaledParameters['effects[0].scalingMultiplier'] === 'number'
                                    ? selectedResolvedSkill.scaledParameters['effects[0].scalingMultiplier']
                                    : null;
                                const perStackFactor =
                                  typeof cond.effectParameters.perStackBonusFactor === 'number'
                                    ? cond.effectParameters.perStackBonusFactor
                                    : null;
                                const baseCondMaxStacks =
                                  typeof cond.effectParameters.maxConditionalStacks === 'number'
                                    ? cond.effectParameters.maxConditionalStacks
                                    : selectedResolvedSkill.originalSkill.effects[0]?.maxConditionalStacks ??
                                      null;
                                const condMaxStacks =
                                  baseCondMaxStacks !== null &&
                                  (cond.effectParameters.resourceId === 'DECADE_RIDER_CARD' ||
                                    selectedResolvedSkill.originalSkill.effects[0]?.resourceId ===
                                      'DECADE_RIDER_CARD') &&
                                  selectedResolvedSkill.starLevel >= 3
                                    ? Math.max(baseCondMaxStacks, 4)
                                    : baseCondMaxStacks;
                                const directDmgMult =
                                  typeof cond.effectParameters.directDamageMultiplier === 'number'
                                    ? cond.effectParameters.directDamageMultiplier
                                    : null;
                                const activePerStackFactor = (() => {
                                  const override = selectedResolvedSkill.conditionalEffects.find(
                                    (c) => typeof c.effectParameters.perStackBonusFactor === 'number'
                                  );
                                  if (typeof override?.effectParameters.perStackBonusFactor === 'number') {
                                    return override.effectParameters.perStackBonusFactor;
                                  }
                                  return (
                                    selectedResolvedSkill.originalSkill.effects[0]?.perStackBonusFactor ??
                                    null
                                  );
                                })();

                                const condDmgBonusFrac =
                                  typeof cond.effectParameters.conditionalDamageBonusFraction === 'number'
                                    ? cond.effectParameters.conditionalDamageBonusFraction
                                    : null;
                                const activeCondDmgBonusFrac = (() => {
                                  const override = selectedResolvedSkill.conditionalEffects.find(
                                    (c) => typeof c.effectParameters.conditionalDamageBonusFraction === 'number'
                                  );
                                  if (typeof override?.effectParameters.conditionalDamageBonusFraction === 'number') {
                                    return override.effectParameters.conditionalDamageBonusFraction;
                                  }
                                  return (
                                    selectedResolvedSkill.originalSkill.effects.find(
                                      (e) => typeof e.conditionalDamageBonusFraction === 'number'
                                    )?.conditionalDamageBonusFraction ?? null
                                  );
                                })();

                                const condShieldMult =
                                  typeof cond.effectParameters.shieldMultiplier === 'number'
                                    ? cond.effectParameters.shieldMultiplier
                                    : null;
                                const shieldEffectIdx =
                                  condShieldMult !== null
                                    ? selectedResolvedSkill.originalSkill.effects.findIndex(
                                        (e) => e.effectType === 'SHIELD'
                                      )
                                    : -1;
                                const resolvedShieldBase =
                                  shieldEffectIdx >= 0
                                    ? (() => {
                                        const raw =
                                          selectedResolvedSkill.scaledParameters[
                                            `effects[${shieldEffectIdx}].scalingMultiplier`
                                          ];
                                        if (typeof raw === 'number') return raw;
                                        return (
                                          selectedResolvedSkill.originalSkill.effects[shieldEffectIdx]
                                            ?.scalingMultiplier ?? null
                                        );
                                      })()
                                    : null;
                                const requiredShieldStacks =
                                  typeof cond.conditionParameters.requiredStackCount === 'number'
                                    ? cond.conditionParameters.requiredStackCount
                                    : 6;

                                let summary: string | null = cond.displayComparison[0]?.awakened ?? null;
                                if (addHealMult !== null && baseMult !== null) {
                                  summary = `${formatMultiplierAsPercent(baseMult + addHealMult)} Max HP (+${formatMultiplierAsPercent(addHealMult)})`;
                                } else if (condShieldMult !== null) {
                                  if (resolvedShieldBase !== null) {
                                    const boosted = resolvedShieldBase * condShieldMult;
                                    summary = `×${condShieldMult} (${formatMultiplierAsPercent(boosted, 2)} ${t.casterMaxHpLabel} @${requiredShieldStacks} Stacks)`;
                                  } else {
                                    summary = `×${condShieldMult} Shields @${requiredShieldStacks} Stacks`;
                                  }
                                } else if (
                                  perStackFactor !== null &&
                                  baseMult !== null &&
                                  condMaxStacks !== null
                                ) {
                                  const eq = baseMult * (1 + perStackFactor * condMaxStacks);
                                  summary = `+${Math.round(perStackFactor * 100)}%/Stack · ${formatMultiplierAsPercent(eq, 3)} ATK @${condMaxStacks}`;
                                } else if (
                                  condDmgBonusFrac !== null &&
                                  baseMult !== null
                                ) {
                                  const eq = baseMult * (1 + condDmgBonusFrac);
                                  summary = `+${Math.round(condDmgBonusFrac * 100)}% vs SPD Down · ${formatMultiplierAsPercent(eq, 2)} ATK`;
                                } else if (
                                  directDmgMult !== null &&
                                  baseMult !== null &&
                                  activePerStackFactor !== null &&
                                  condMaxStacks !== null
                                ) {
                                  const eq =
                                    baseMult *
                                    (1 + activePerStackFactor * condMaxStacks) *
                                    directDmgMult;
                                  summary = `×${directDmgMult} (${formatMultiplierAsPercent(eq, 3)} ATK @${condMaxStacks})`;
                                } else if (
                                  directDmgMult !== null &&
                                  baseMult !== null &&
                                  activeCondDmgBonusFrac !== null
                                ) {
                                  const eq =
                                    baseMult * (1 + activeCondDmgBonusFrac) * directDmgMult;
                                  summary = `×${directDmgMult} (${formatMultiplierAsPercent(eq, 2)} ATK @6 Stacks)`;
                                } else if (
                                  directDmgMult !== null &&
                                  activePerStackFactor === null &&
                                  activeCondDmgBonusFrac === null
                                ) {
                                  const reqStacks =
                                    typeof cond.conditionParameters.requiredStackCount === 'number'
                                      ? cond.conditionParameters.requiredStackCount
                                      : 6;
                                  const eff0 = selectedResolvedSkill.originalSkill.effects[0];
                                  const dmgStat = eff0?.scalingStat ?? 'DEF';
                                  const additivePerStack =
                                    eff0?.conditionalMultiplierMode === 'ADDITIVE_TO_BASE_COEFFICIENT' &&
                                    typeof eff0.perStackScalingMultiplier === 'number'
                                      ? eff0.perStackScalingMultiplier
                                      : 0;
                                  if (baseMult !== null) {
                                    const eq =
                                      (baseMult + additivePerStack * reqStacks) * directDmgMult;
                                    summary = `×${directDmgMult} (${formatMultiplierAsPercent(eq, additivePerStack > 0 ? 3 : 2)} ${dmgStat} @${reqStacks} Stacks)`;
                                  } else {
                                    summary = `×${directDmgMult} Direct DMG @${reqStacks} Stacks`;
                                  }
                                }

                                return (
                                  <div key={cond.awakeningId} className="leading-snug">
                                    <span className="text-[#D4B477]">★{cond.requiredStar}</span>{' '}
                                    {cond.displayName}
                                    {summary && (
                                      <span className="ml-1 tabular-nums text-[#9299A6]">
                                        ({summary})
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {(selectedResolvedSkill.scalingMappingStatus === 'PENDING' ||
                          selectedResolvedSkill.combatImplementationStatus ===
                            'AWAKENING_PENDING') && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] text-[#9299A6]">
                            {selectedResolvedSkill.scalingMappingStatus === 'PENDING' && (
                              <span>{t.scalingPendingBadge}</span>
                            )}
                            {selectedResolvedSkill.combatImplementationStatus ===
                              'AWAKENING_PENDING' && (
                              <span>· {t.combatPendingBadge}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="py-4 text-center">
                    <div
                      className="mx-auto mb-2 flex h-10 w-10 items-center justify-center border border-[#303642] bg-[#12151B]"
                    >
                      <SkillIcon
                        skillType={selectedSlotMeta.skillType}
                        accentColor="#5A6374"
                        alt={selectedSlotMeta.label}
                        className="h-6 w-6"
                      />
                    </div>
                    <div className="text-[11px] font-semibold text-[#E8E9ED]">
                      {lang === 'th'
                        ? SKILL_SLOT_LABELS_TH[selectedSkillSlot].label
                        : selectedSlotMeta.label}
                    </div>
                    <div className="mt-1 font-pixel text-[8px] tracking-[0.05em] text-[#9299A6]">
                      {t.skillDataUnderDev}
                    </div>
                  </div>
                )}
              </div>

              {/* Skill Preview (Kuuga only) & Skill Upgrade Launchers */}
              <div className="mt-auto flex flex-col gap-1.5 pt-1">
                {canPreviewSelectedSkill && (
                  <button
                    type="button"
                    onClick={handleOpenSkillPreview}
                    className="skill-preview-launch-btn"
                    aria-label={`${t.skillPreviewLaunch} ${selectedSkill?.skillName ?? ''}`.trim()}
                  >
                    <span className="font-pixel text-[9px] tracking-[0.06em] text-[#FFC857]">
                      {t.skillPreviewLaunch} ▶
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSkillUpgradeOpen(true)}
                  className="skill-reservation-launch-btn"
                >
                  <span className="font-pixel text-[9px] tracking-[0.05em] text-[#D4B477]">
                    {isSelectedSkillMaxLevel ? t.maxLevel : t.upgradeSkill}
                  </span>
                  <span className="text-[10px] text-[#9299A6] tabular-nums">
                    LV.{selectedSkillLevel} / {MAX_SKILL_LEVEL}
                  </span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'EQUIPMENT' && (() => {
            const ownerInfo = resolveEquipmentLoadoutOwner(
              rider.id,
              activePreviewForm?.formId ?? null
            );
            const targetCollectibleId = ownerInfo?.collectibleId ?? rider.id;
            const targetLoadout = getRiderEquipmentLoadout(
              roster,
              rider.id,
              activePreviewForm?.formId ?? null
            );
            const targetOwned =
              roster.ownedRiders[targetCollectibleId]?.ownershipStatus === 'OWNED';
            return (
              <>
                <RiderEquipmentSummaryPanel
                  progressionStats={statCalc.layers.progressionStats}
                  loadout={targetLoadout}
                  inventory={effectiveInventory}
                  collectibleId={targetCollectibleId}
                  isOwned={targetOwned}
                  inheritsFromParent={Boolean(ownerInfo?.inheritsFromParent)}
                  isIndependentVariant={Boolean(ownerInfo?.isIndependentVariant)}
                  lang={lang}
                  onOpenInventory={() => {
                    setEquipInitialSlot('ALL');
                    setEquipInventoryOpen(true);
                  }}
                  onOpenSetInfo={() => setEquipSetInfoOpen(true)}
                />
                <EquipmentInventoryOverlay
                  open={equipInventoryOpen}
                  initialSlotFilter={equipInitialSlot}
                  activeRiderId={rider.id}
                  activeRiderName={rider.fullName}
                  activeRiderFormId={activePreviewForm?.formId ?? null}
                  activeRiderOwned={targetOwned}
                  progressionStats={statCalc.layers.progressionStats}
                  currentLoadout={targetLoadout}
                  roster={roster}
                  inventory={effectiveInventory}
                  lang={lang}
                  onClose={() => setEquipInventoryOpen(false)}
                  onCommitInventory={effectiveCommitInventory}
                  onCommitRoster={effectiveCommitRoster}
                />
                <EquipmentModal
                  open={equipSetInfoOpen}
                  title={EQUIPMENT_UI_TEXT[lang].setInfo}
                  onClose={() => setEquipSetInfoOpen(false)}
                  maxWidthClass="max-w-lg"
                  footer={
                    <button
                      type="button"
                      onClick={() => setEquipSetInfoOpen(false)}
                      className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
                    >
                      {EQUIPMENT_UI_TEXT[lang].close}
                    </button>
                  }
                >
                  <div className="divide-y divide-[#303642]/70 text-[11px]">
                    {EQUIPMENT_SET_ORDER.map((setId) => (
                      <div key={setId} className="py-2">
                        <div className="font-semibold text-[#D4B477]">
                          {getLocalizedSetName(setId, lang)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-[#9299A6]">
                          {getLocalizedSetDesc(setId, lang)}
                        </div>
                      </div>
                    ))}
                  </div>
                </EquipmentModal>
              </>
            );
          })()}

          {(activeTab === 'CREST' || activeTab === 'POTENTIAL') && (
            <div className="details-panel-block">
              <div className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
                {t.tabs[activeTab]}
              </div>
              <div className="mt-3 border-t border-[#303642] pt-3">
                <div className="text-xs font-semibold text-[#E8E9ED]">
                  {t.systemUnderDev}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#9299A6]">
                  {activeTab === 'CREST' && t.crestDesc}
                  {activeTab === 'POTENTIAL' && t.potentialDesc}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'FORMS' && (
            <div className="flex flex-col gap-2.5">
              {/* 1. Current Base Form */}
              <div className="details-panel-block">
                <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#D4B477]">
                  {t.currentBaseForm}
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#E8E9ED]">
                      {baseForm?.formName ?? rider.baseForm}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-[#9299A6]">
                      <span
                        className="inline-flex items-center gap-1"
                        style={{ color: ATTRIBUTES[rider.attribute].color }}
                      >
                        <AttributeIcon attribute={rider.attribute} size="xs" />
                        {lang === 'th' ? ATTRIBUTE_LABELS_TH[rider.attribute] : ATTRIBUTES[rider.attribute].displayName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-[#E8E9ED]">
                        <PixelClassIcon riderClass={rider.class} className="h-3 w-3" />
                        {lang === 'th' ? CLASS_LABELS_TH[rider.class] : RIDER_CLASSES[rider.class].displayName}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-[#D4B477]">
                    {isPreviewingAlternate ? 'Base' : 'Active'}
                  </span>
                </div>
                {isPreviewingAlternate && (
                  <button
                    type="button"
                    onClick={() => setPreviewFormId(null)}
                    className="archive-seg-btn mt-2"
                  >
                    Return to Base Preview
                  </button>
                )}
              </div>

              {/* 2. Unlockable Forms (shared progression with parent Rider) */}
              <div className="details-panel-block">
                <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
                  {t.unlockableForms}
                </div>
                {unlockableForms.length > 0 ? (
                  <div className="space-y-2">
                    {unlockableForms.map((form) => {
                      const isUnlocked = Boolean(
                        isOwned && playerRecord?.unlockedForms?.includes(form.formId)
                      );
                      const statusLabel = isUnlocked ? 'Unlocked' : 'Locked';
                      return (
                        <div
                          key={form.formId}
                          className="border border-[#303642] bg-[#12151B] p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#E8E9ED]">
                              {form.formName}
                            </span>
                            <span className="text-[10px] text-[#9299A6]">{statusLabel}</span>
                          </div>
                          {form.assetReferences?.fullArt && (
                            <button
                              type="button"
                              onClick={() => setPreviewFormId(form.formId)}
                              className="archive-seg-btn mt-1.5"
                            >
                              Preview Form
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#9299A6]">
                    {t.additionalFormsUnderDev}
                  </div>
                )}
              </div>

              {/* 3. Independent Rider Variants (separate collectible Riders) */}
              <div className="details-panel-block">
                <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
                  {t.independentVariants}
                </div>
                {independentVariants.length > 0 ? (
                  <div className="space-y-2">
                    {independentVariants.map((variant) => {
                      const linkedOwned = Boolean(
                        variant.independentRiderId &&
                          roster.ownedRiders[variant.independentRiderId]?.ownershipStatus ===
                            'OWNED'
                      );
                      return (
                        <div
                          key={variant.formId}
                          className="border border-[#303642] bg-[#12151B] p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#E8E9ED]">
                              {variant.formName}
                            </span>
                            <span className="text-[10px] text-[#9299A6]">
                              {linkedOwned ? t.owned : t.notOwned}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#9299A6]">
                    {t.additionalFormsUnderDev}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
        </>
        )}
      </div>

      {/* 3. ADVANCED STATS PANEL (Closable overlay, never permanently obstructs Full Art) */}
      {advancedOpen && (
        <div
          className="home-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Advanced Stats"
          onClick={() => setAdvancedOpen(false)}
        >
          <div
            className="details-adv-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#303642] pb-2.5">
              <div>
                <h3 className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
                  {t.advancedStats}
                </h3>
                <div className="mt-0.5 text-[11px] text-[#9299A6]">
                  {rider.fullName} · {isProgressionTargetOwned ? `LV.${statCalc.level} · LB ${getLimitBreakRomanLabel(statCalc.limitBreakStage)}` : t.baseStats}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdvancedOpen(false)}
                className="archive-icon-btn"
                aria-label="Close Advanced Stats"
              >
                <PixelNavGlyph kind="close" />
              </button>
            </div>

            <div className="mt-3 divide-y divide-[#303642]/70">
              {advancedStats.map((stat) => {
                const descKey = stat.key as keyof typeof ADVANCED_STAT_DESCRIPTIONS;
                return (
                  <div key={stat.key} className="py-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#E8E9ED]">{stat.label}</span>
                      <span className="font-semibold text-[#D4B477] tabular-nums">
                        {formatStatValue(statCalc.finalStats, stat.key, stat.unit)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#9299A6]">
                      {ADVANCED_STAT_DESCRIPTIONS[descKey]}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 4. SKILL UPGRADE MODAL (Phase 03.5.4-C — Static Dark Premium Pixel RPG) */}
      {skillUpgradeOpen && (
        <SkillUpgradeModal
          rider={rider}
          activeForm={activePreviewForm}
          slotKey={selectedSkillSlot}
          roster={roster}
          inventory={effectiveInventory}
          onCommitProgression={effectiveCommitProgression}
          onClose={() => setSkillUpgradeOpen(false)}
        />
      )}

      {/* 5. RARITY UPGRADE MODAL (Phase 03.5.3-A — Static Dark Premium Pixel RPG) */}
      {rarityUpgradeOpen && (
        <RarityUpgradeModal
          rider={rider}
          activeForm={activePreviewForm}
          roster={roster}
          inventory={effectiveInventory}
          onCommitProgression={effectiveCommitProgression}
          onClose={() => setRarityUpgradeOpen(false)}
        />
      )}

      {/* 6. STAR ENHANCEMENT MODAL (Phase 03.5.3-B — Static Dark Premium Pixel RPG) */}
      {starEnhancementOpen && (
        <StarEnhancementModal
          rider={rider}
          activeForm={activePreviewForm}
          roster={roster}
          inventory={effectiveInventory}
          onCommitProgression={effectiveCommitProgression}
          onClose={() => setStarEnhancementOpen(false)}
        />
      )}

      {/* 7. READ-ONLY FULL-SCREEN SKILL PREVIEW (Phase 04.9-P0.5 — Kuuga only) */}
      {skillPreviewCtrl.active && (
        <SkillCutsceneStage
          cutscene={skillPreviewCtrl.active}
          backgroundAsset={BURNING_CHURCH_STAGE.backgroundAsset}
          canvasPx={248}
          facing="right"
          forceFullscreen={true}
          holdFinalFrame={true}
          showMinimalControls={true}
          layout="overlay"
          assetValidation={skillPreviewAssetValidation}
          labels={{
            replay: t.skillPreviewReplay,
            pause: t.skillPreviewPause,
            resume: t.skillPreviewResume,
            close: t.skillPreviewClose,
            skip: t.skillPreviewSkip,
            ultimateKicker: t.skillPreviewUltimateKicker,
            passiveKicker: t.skillPreviewPassiveKicker,
            stackLabel: t.skillPreviewStackLabel,
            fallbackNotice: t.skillPreviewFallbackNotice,
            previewTag: t.skillPreviewReadOnlyLabel,
            modeNormal: t.skillPreviewModeNormal,
            modeQuick: t.skillPreviewModeQuick,
            speedLimitedHint: t.skillPreviewSpeedLimitedHint,
            nextModePrefix: t.skillPreviewNextModePrefix,
          }}
          pendingMode={skillPreviewCtrl.pendingMode}
          onReplay={() => skillPreviewCtrl.replay()}
          onTogglePause={() => skillPreviewCtrl.togglePause()}
          onToggleMode={() =>
            skillPreviewCtrl.setMode(
              skillPreviewCtrl.pendingMode === 'quick' ? 'normal' : 'quick'
            )
          }
          onToggleSpeed={() =>
            skillPreviewCtrl.setSpeed(skillPreviewCtrl.active?.speed === 1 ? 2 : 1)
          }
          onCancel={() => skillPreviewCtrl.cancel()}
        />
      )}
    </section>
  );
}
