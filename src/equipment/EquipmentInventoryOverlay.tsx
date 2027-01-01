/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { RIDER_BY_ID } from '../riderDatabase';
import type { PlayerRosterSaveData, RiderStats } from '../riderDatabase';
import {
  EQUIPMENT_INVENTORY_CAPACITY_CONFIG,
  EQUIPMENT_SET_ORDER,
  EQUIPMENT_STAT_REGISTRY,
  STANDARD_EQUIPMENT_SLOTS,
  getOwnedEquipmentInstance,
  resolveEquipmentAssignmentMap,
} from '../progression/equipmentDatabase';
import type {
  EquipmentLoadout,
  EquipmentRarity,
  EquipmentSetId,
  EquipmentStatId,
  StandardEquipmentSlot,
} from '../progression/equipmentDatabase';
import {
  equipEquipmentInstance,
  executeEquipmentSale,
  expandEquipmentInventoryCapacity,
  getEquipmentInventoryCapacityStatus,
  getQuickSelectSellableEquipmentIds,
  previewEquipmentSale,
  previewEquipmentTransfer,
  queryEquipmentInventory,
  setEquipmentLockState,
  transferEquipmentInstance,
  unequipEquipmentSlot,
} from '../progression/equipmentManagement';
import type {
  EquipmentInventoryFilters,
  EquipmentSaleSnapshot,
  EquipmentSortField,
  SortDirection,
} from '../progression/equipmentManagement';
import {
  formatEquipmentStatValue,
  resolveEquipmentPreview,
} from '../progression/equipmentPreview';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import type { Language } from '../i18n';
import { RarityFrame } from '../RarityFrame';
import { CategoryRail } from '../inventory/CategoryRail';
import { UniversalItemCard } from '../inventory/UniversalItemCard';
import { UniversalItemDetailsPanel } from '../inventory/UniversalItemDetailsPanel';
import {
  UNIVERSAL_CATEGORY_REGISTRY,
  UNIVERSAL_INVENTORY_TEXT,
  buildUniversalInventoryEntries,
  countEntriesByCategory,
  filterAndSortUniversalEntries,
  getAvailableUniversalSortFields,
  hasActiveUniversalFilters,
} from '../inventory/universalInventoryRegistry';
import type {
  UniversalCategoryId,
  UniversalFilterState,
  UniversalInventoryEntry,
  UniversalSortDirection,
  UniversalSortField,
} from '../inventory/universalInventoryRegistry';
import { EquipmentArtwork, EquipmentSetEmblem } from './EquipmentCard';
import { EquipmentModal } from './EquipmentModal';
import { VirtualizedEquipmentGrid } from './VirtualizedEquipmentGrid';
import { EquipmentComparisonPanel } from './EquipmentComparisonPanel';
import { EquipmentEnhancementModal } from './EquipmentEnhancementModal';
import {
  EQUIPMENT_UI_TEXT,
  ROLL_QUALITY_LABELS,
  getLocalizedSetDesc,
  getLocalizedSetName,
  getLocalizedSlotLabel,
  getLocalizedStatLabel,
} from './equipmentI18n';

const RARITY_ORDER: readonly EquipmentRarity[] = ['R', 'SR', 'SSR', 'UR', 'SECRET'];
const STAT_IDS = Object.keys(EQUIPMENT_STAT_REGISTRY) as EquipmentStatId[];

function genTxId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface EquipmentInventoryOverlayProps {
  open: boolean;
  /** `global` opens the full 3-section Universal Inventory; `rider_picker` opens Equipment-only picker. */
  mode?: 'global' | 'rider_picker';
  initialCategory?: UniversalCategoryId;
  initialSlotFilter: StandardEquipmentSlot | 'ALL';
  activeRiderId: string;
  activeRiderName: string;
  activeRiderFormId: string | null;
  activeRiderOwned: boolean;
  progressionStats: RiderStats;
  currentLoadout: EquipmentLoadout;
  roster: PlayerRosterSaveData;
  inventory: PlayerInventoryState;
  lang: Language;
  onClose: () => void;
  onCommitInventory: (nextInventory: PlayerInventoryState) => { ok: boolean; error?: string };
  onCommitRoster: (nextRoster: PlayerRosterSaveData) => { ok: boolean; error?: string };
  onNavigateToStage?: (stageId: string) => void;
  onNavigateToDungeon?: (dungeonId?: string) => void;
}

/**
 * Full-screen responsive Universal Inventory (Batch 03-H1 Revised) and
 * Rider Equipment Picker sharing one authoritative data/transaction pipeline.
 *
 * Mobile landscape fix:
 *  - Uses `h-[100dvh] flex-col overflow-hidden` shell with safe-area padding.
 *  - Never stacks the Details Panel underneath the grid inside a fixed height.
 *  - Single-row horizontally scrollable subcategory & toolbar strips on narrow widths.
 *  - Persistent right Details Panel on wide landscape (`>= 960px`); on-demand
 *    slide-over drawer on compact landscape (`< 960px`) so the grid keeps 100% height.
 */
export function EquipmentInventoryOverlay({
  open,
  mode = 'rider_picker',
  initialCategory,
  initialSlotFilter,
  activeRiderId,
  activeRiderName,
  activeRiderFormId,
  activeRiderOwned,
  progressionStats,
  currentLoadout,
  roster,
  inventory,
  lang,
  onClose,
  onCommitInventory,
  onCommitRoster,
  onNavigateToStage,
  onNavigateToDungeon,
}: EquipmentInventoryOverlayProps) {
  const t = EQUIPMENT_UI_TEXT[lang];
  const ut = UNIVERSAL_INVENTORY_TEXT[lang];
  const isGlobal = mode === 'global';

  const [activeCategory, setActiveCategory] = useState<UniversalCategoryId>(
    isGlobal ? (initialCategory ?? 'ALL') : 'EQUIPMENT'
  );
  const [activeSubcategory, setActiveSubcategory] = useState<string>(
    initialSlotFilter !== 'ALL' ? initialSlotFilter : 'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [universalRarityFilter, setUniversalRarityFilter] = useState<string[]>([]);
  const [universalSortBy, setUniversalSortBy] = useState<UniversalSortField>('DEFAULT');
  const [universalSortDir, setUniversalSortDir] = useState<UniversalSortDirection>('DESC');

  // Equipment-specific controls (shared by rider_picker & global EQUIPMENT tab)
  const [sortBy, setSortBy] = useState<EquipmentSortField>('ACQUIRED_AT');
  const [sortDirection, setSortDirection] = useState<SortDirection>('DESC');
  const [sortStatId, setSortStatId] = useState<EquipmentStatId>('atk_percent');
  const [advFilters, setAdvFilters] = useState<EquipmentInventoryFilters>({});
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());

  const [selectedEntryKey, setSelectedEntryKey] = useState<string | null>(null);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const scrollTopRef = useRef(0);
  const [savedScrollTop, setSavedScrollTop] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; message: string } | null>(null);

  // Shared Equipment modals
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [setInfoOpen, setSetInfoOpen] = useState(false);
  const [expandOpen, setExpandOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [sellIds, setSellIds] = useState<string[] | null>(null);
  const [rollHistoryOpen, setRollHistoryOpen] = useState(false);
  const [enhanceOpen, setEnhanceOpen] = useState(false);

  // Reset transient state when opened
  useEffect(() => {
    if (open) {
      const nextCat: UniversalCategoryId = isGlobal ? (initialCategory ?? 'ALL') : 'EQUIPMENT';
      setActiveCategory(nextCat);
      setActiveSubcategory(
        !isGlobal || nextCat === 'EQUIPMENT' ? initialSlotFilter : 'ALL'
      );
      setSearchQuery('');
      setUniversalRarityFilter([]);
      setUniversalSortBy('DEFAULT');
      setUniversalSortDir('DESC');
      setFeedback(null);
      setMultiSelectMode(false);
      setCheckedIds(new Set());
      setMobileDetailsOpen(false);
    }
  }, [open, isGlobal, initialCategory, initialSlotFilter]);

  // Escape handling (closes mobile drawer first, then overlay)
  useEffect(() => {
    if (!open) return;
    const anyModalOpen =
      filtersOpen ||
      setInfoOpen ||
      expandOpen ||
      compareOpen ||
      transferOpen ||
      sellIds !== null ||
      rollHistoryOpen ||
      enhanceOpen;
    if (anyModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileDetailsOpen) {
          setMobileDetailsOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    open,
    filtersOpen,
    setInfoOpen,
    expandOpen,
    compareOpen,
    transferOpen,
    sellIds,
    rollHistoryOpen,
    enhanceOpen,
    mobileDetailsOpen,
    onClose,
  ]);

  const capacityStatus = useMemo(
    () => getEquipmentInventoryCapacityStatus(inventory),
    [inventory]
  );

  const assignmentMap = useMemo(
    () => resolveEquipmentAssignmentMap(roster),
    [roster]
  );

  // Build normalized real entries across all owned Equipment & Stackable items
  const allEntries = useMemo(
    () => buildUniversalInventoryEntries(inventory, roster),
    [inventory, roster]
  );

  const categoryCounts = useMemo(
    () => countEntriesByCategory(allEntries),
    [allEntries]
  );

  const entryByKey = useMemo(() => {
    const map = new Map<string, UniversalInventoryEntry>();
    for (const e of allEntries) map.set(e.entryKey, e);
    return map;
  }, [allEntries]);

  const isEquipmentView = !isGlobal || activeCategory === 'EQUIPMENT';
  const activeSlotFilter: StandardEquipmentSlot | 'ALL' =
    isEquipmentView &&
    STANDARD_EQUIPMENT_SLOTS.includes(activeSubcategory as StandardEquipmentSlot)
      ? (activeSubcategory as StandardEquipmentSlot)
      : 'ALL';

  // Authoritative Equipment query (preserves full stat sorting/filtering + 2000+ virtualization)
  const effectiveEquipmentFilters = useMemo<EquipmentInventoryFilters>(() => {
    const base: EquipmentInventoryFilters =
      activeSlotFilter === 'ALL' ? advFilters : { ...advFilters, slots: [activeSlotFilter] };
    return base;
  }, [activeSlotFilter, advFilters]);

  const queryResult = useMemo(() => {
    if (!isEquipmentView) return null;
    const res = queryEquipmentInventory(inventory, roster, {
      filters: effectiveEquipmentFilters,
      sortBy,
      sortDirection,
      sortStatId:
        sortBy === 'MAIN_STAT_VALUE' || sortBy === 'SUB_STAT_VALUE'
          ? sortStatId
          : undefined,
      page: 1,
      pageSize: 2500,
    });
    return res.ok ? res : null;
  }, [isEquipmentView, inventory, roster, effectiveEquipmentFilters, sortBy, sortDirection, sortStatId]);

  const queriedEquipmentItems = useMemo(() => {
    const raw = queryResult?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((it) => {
      const entry = entryByKey.get(`eq:${it.instance.instanceId}`);
      if (!entry) return true;
      return (
        entry.nameEn.toLowerCase().includes(q) ||
        entry.nameTh.toLowerCase().includes(q) ||
        it.instance.setId.toLowerCase().includes(q)
      );
    });
  }, [queryResult, searchQuery, entryByKey]);

  // Universal filtered/sorted entries for ALL / MATERIALS / FRAGMENTS / future categories
  const universalFilterState = useMemo<UniversalFilterState>(
    () => ({
      searchQuery,
      rarities: universalRarityFilter,
    }),
    [searchQuery, universalRarityFilter]
  );

  const visibleUniversalEntries = useMemo(() => {
    if (isEquipmentView) return [];
    return filterAndSortUniversalEntries(allEntries, {
      category: activeCategory,
      subcategory: activeSubcategory,
      filters: universalFilterState,
      sortBy: universalSortBy,
      sortDirection: universalSortDir,
      lang,
    });
  }, [
    isEquipmentView,
    allEntries,
    activeCategory,
    activeSubcategory,
    universalFilterState,
    universalSortBy,
    universalSortDir,
    lang,
  ]);

  const totalOwnedEquipmentCount = Object.keys(inventory.equipmentInstances).length;

  const selectedEntry = selectedEntryKey ? entryByKey.get(selectedEntryKey) ?? null : null;
  const selectedInstanceId =
    selectedEntry?.kind === 'equipment' ? selectedEntry.instance.instanceId : null;
  const selectedInstance = useMemo(
    () => (selectedInstanceId ? getOwnedEquipmentInstance(inventory, selectedInstanceId) : null),
    [inventory, selectedInstanceId]
  );

  const selectedEquippedRiderId = selectedInstanceId
    ? assignmentMap[selectedInstanceId]?.[0]?.collectibleId ?? null
    : null;

  const openModalWithScrollSave = (fn: () => void) => {
    setSavedScrollTop(scrollTopRef.current);
    fn();
  };

  // Clear stale selection if an equipment instance was sold/removed
  useEffect(() => {
    if (selectedEntryKey && !entryByKey.has(selectedEntryKey)) {
      setSelectedEntryKey(null);
      setMobileDetailsOpen(false);
      if (selectedEntryKey.startsWith('eq:')) {
        setFeedback({ kind: 'info', message: t.invalidSelection });
      }
    }
  }, [selectedEntryKey, entryByKey, t.invalidSelection]);

  const handleCategoryChange = (nextCategory: UniversalCategoryId) => {
    setActiveCategory(nextCategory);
    setActiveSubcategory('ALL');
    setSearchQuery('');
    setUniversalRarityFilter([]);
    setMultiSelectMode(false);
    setCheckedIds(new Set());
    setMobileDetailsOpen(false);
    setFeedback(null);
    // Prevent stale Equipment-only sort values on non-Equipment tabs
    const validSorts = getAvailableUniversalSortFields(nextCategory);
    if (!validSorts.includes(universalSortBy)) {
      setUniversalSortBy('DEFAULT');
    }
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setUniversalRarityFilter([]);
    setAdvFilters({});
    setActiveSubcategory('ALL');
    setUniversalSortBy('DEFAULT');
    setUniversalSortDir('DESC');
  };

  const hasActiveEqFilters =
    searchQuery.trim().length > 0 ||
    Boolean(advFilters.rarities?.length) ||
    Boolean(advFilters.setIds?.length) ||
    Boolean(advFilters.equippedState && advFilters.equippedState !== 'ALL') ||
    Boolean(advFilters.lockedState && advFilters.lockedState !== 'ALL') ||
    Boolean(advFilters.sellableState && advFilters.sellableState !== 'ALL');

  const hasActiveFilters = isEquipmentView
    ? hasActiveEqFilters
    : hasActiveUniversalFilters(activeCategory, universalFilterState);

  const handleSelectEntry = (entry: UniversalInventoryEntry) => {
    setSelectedEntryKey(entry.entryKey);
    setMobileDetailsOpen(true);
  };

  const handleSelectEquipmentById = (instanceId: string) => {
    setSelectedEntryKey(`eq:${instanceId}`);
    setMobileDetailsOpen(true);
  };

  const handleToggleCheck = (instanceId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(instanceId)) next.delete(instanceId);
      else next.add(instanceId);
      return next;
    });
  };

  const handleQuickSelect = () => {
    const ids = getQuickSelectSellableEquipmentIds(inventory, roster);
    setMultiSelectMode(true);
    setCheckedIds(new Set(ids));
    if (ids.length === 0) {
      setFeedback({ kind: 'info', message: t.noMatchingItems });
    } else {
      setFeedback(null);
    }
  };

  const handleEquip = () => {
    if (!selectedInstance || !activeRiderOwned) return;
    const res = equipEquipmentInstance(roster, inventory, {
      riderId: activeRiderId,
      formId: activeRiderFormId,
      instanceId: selectedInstance.instanceId,
      persistRosterFn: onCommitRoster,
    });
    if (!res.ok) setFeedback({ kind: 'error', message: res.message });
    else setFeedback(null);
  };

  const handleUnequip = () => {
    if (!selectedInstance || !activeRiderOwned) return;
    const res = unequipEquipmentSlot(roster, {
      riderId: activeRiderId,
      formId: activeRiderFormId,
      slot: selectedInstance.slot,
      persistRosterFn: onCommitRoster,
    });
    if (!res.ok) setFeedback({ kind: 'error', message: res.message });
    else setFeedback(null);
  };

  const handleToggleLock = () => {
    if (!selectedInstance) return;
    const res = setEquipmentLockState(inventory, {
      transactionId: genTxId('lock'),
      instanceId: selectedInstance.instanceId,
      locked: !selectedInstance.locked,
      persistInventoryFn: onCommitInventory,
    });
    if (!res.ok) setFeedback({ kind: 'error', message: res.message });
    else setFeedback(null);
  };

  const transferPreview = useMemo(() => {
    if (!transferOpen || !selectedInstance) return null;
    const res = previewEquipmentTransfer(
      roster,
      inventory,
      selectedInstance.instanceId,
      activeRiderId,
      activeRiderFormId
    );
    return res.ok ? res : null;
  }, [transferOpen, selectedInstance, roster, inventory, activeRiderId, activeRiderFormId]);

  const handleConfirmTransfer = () => {
    if (!selectedInstance) return;
    const res = transferEquipmentInstance(roster, inventory, {
      instanceId: selectedInstance.instanceId,
      targetRiderId: activeRiderId,
      targetFormId: activeRiderFormId,
      confirmed: true,
      persistRosterFn: onCommitRoster,
    });
    if (!res.ok) setFeedback({ kind: 'error', message: res.message });
    else {
      setFeedback(null);
      setTransferOpen(false);
    }
  };

  const comparePreview = useMemo(() => {
    if (!compareOpen || !selectedInstance) return null;
    const projectedLoadout: EquipmentLoadout = {
      ...currentLoadout,
      [selectedInstance.slot]: selectedInstance.instanceId,
    };
    return resolveEquipmentPreview({
      progressionStats,
      currentLoadout,
      projectedLoadout,
      inventory,
      collectibleId: activeRiderId,
      compareSlot: selectedInstance.slot,
      candidateInstance: selectedInstance,
    });
  }, [compareOpen, selectedInstance, currentLoadout, progressionStats, inventory, activeRiderId]);

  const salePreview = useMemo(() => {
    if (!sellIds || sellIds.length === 0) return null;
    return previewEquipmentSale(inventory, roster, sellIds);
  }, [sellIds, inventory, roster]);

  const handleConfirmSale = () => {
    if (!sellIds || !salePreview || !salePreview.allSellable) return;
    const expectedSnapshots: Record<string, EquipmentSaleSnapshot> = {};
    for (const item of salePreview.items) {
      if (item.snapshot) expectedSnapshots[item.instanceId] = item.snapshot;
    }
    const res = executeEquipmentSale(inventory, roster, {
      transactionId: genTxId('sell'),
      instanceIds: sellIds,
      confirmed: true,
      expectedSnapshots,
      persistInventoryFn: onCommitInventory,
    });
    if (!res.ok) setFeedback({ kind: 'error', message: res.message });
    else {
      setFeedback(null);
      setSellIds(null);
      setCheckedIds(new Set());
      setMultiSelectMode(false);
    }
  };

  const handleConfirmExpand = () => {
    const res = expandEquipmentInventoryCapacity(inventory, {
      transactionId: genTxId('exp'),
      persistInventoryFn: onCommitInventory,
    });
    if (!res.ok) setFeedback({ kind: 'error', message: res.message });
    else {
      setFeedback(null);
      setExpandOpen(false);
    }
  };

  const toggleRarityFilter = (r: EquipmentRarity) => {
    setAdvFilters((prev) => {
      const list = new Set(prev.rarities ?? []);
      if (list.has(r)) list.delete(r);
      else list.add(r);
      return { ...prev, rarities: list.size > 0 ? [...list] : undefined };
    });
  };

  const toggleSetFilter = (s: EquipmentSetId) => {
    setAdvFilters((prev) => {
      const list = new Set(prev.setIds ?? []);
      if (list.has(s)) list.delete(s);
      else list.add(s);
      return { ...prev, setIds: list.size > 0 ? [...list] : undefined };
    });
  };

  const handleNavigateToStage = (stageId: string) => {
    if (!onNavigateToStage) return;
    setMobileDetailsOpen(false);
    onClose();
    onNavigateToStage(stageId);
  };

  const handleNavigateToDungeon = (dungeonId?: string) => {
    if (!onNavigateToDungeon) return;
    setMobileDetailsOpen(false);
    onClose();
    onNavigateToDungeon(dungeonId);
  };

  if (!open) return null;

  const activeCategoryMeta = UNIVERSAL_CATEGORY_REGISTRY[activeCategory];
  const universalSortOptions = getAvailableUniversalSortFields(activeCategory);
  const showSubcategories = isEquipmentView || activeCategoryMeta.subcategories.length > 1;
  const displayedItemCount = isEquipmentView
    ? queriedEquipmentItems.length
    : visibleUniversalEntries.length;

  const emptyMessage = (() => {
    if (isEquipmentView) {
      return totalOwnedEquipmentCount === 0 ? t.noEquipment : t.noMatchingItems;
    }
    if (!activeCategoryMeta.implemented && categoryCounts[activeCategory] === 0) {
      return ut.emptyNotImplemented;
    }
    if (hasActiveFilters) return ut.emptyFiltered;
    return ut.emptyCategory;
  })();

  const detailsPanelNode = (onCloseDrawer?: () => void) => (
    <UniversalItemDetailsPanel
      entry={selectedEntry}
      activeRiderId={activeRiderId}
      activeRiderOwned={activeRiderOwned}
      showRiderEquipmentActions={!isGlobal}
      inventory={inventory}
      roster={roster}
      lang={lang}
      onCloseDrawer={onCloseDrawer}
      onEquip={handleEquip}
      onUnequip={handleUnequip}
      onTransfer={() => openModalWithScrollSave(() => setTransferOpen(true))}
      onCompare={() => openModalWithScrollSave(() => setCompareOpen(true))}
      onEnhance={() => openModalWithScrollSave(() => setEnhanceOpen(true))}
      onToggleLock={handleToggleLock}
      onSell={() => {
        if (selectedInstance) {
          openModalWithScrollSave(() => setSellIds([selectedInstance.instanceId]));
        }
      }}
      onOpenRollHistory={() => openModalWithScrollSave(() => setRollHistoryOpen(true))}
      onOpenSetInfo={() => openModalWithScrollSave(() => setSetInfoOpen(true))}
      onNavigateToStage={isGlobal ? handleNavigateToStage : undefined}
      onNavigateToDungeon={isGlobal ? handleNavigateToDungeon : undefined}
    />
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex h-[100dvh] w-full flex-col overflow-hidden bg-[#12151B] text-[#F3E6C9]"
      style={{
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={isGlobal ? ut.title : t.inventoryTitle}
      data-testid="equipment-inventory-overlay"
      data-inventory-mode={mode}
    >
      {/* Compact Single-Row Top Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#303641] bg-[#181C24] px-2.5 py-1.5 sm:px-3 sm:py-2">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <h1 className="font-pixel whitespace-nowrap text-[11px] tracking-[0.06em] text-[#C9A353] sm:text-xs">
            {isGlobal ? ut.title : t.inventoryTitle}
          </h1>
          <span className="hidden truncate text-[10px] text-[#9299A6] sm:inline">
            {isGlobal
              ? `${activeCategoryMeta.label[lang]} · ${displayedItemCount.toLocaleString()} ${ut.itemsShown}`
              : `${activeRiderName}${!activeRiderOwned ? ` · ${t.unownedReadOnly}` : ''}`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] tabular-nums">
            <ProgressionItemIcon itemId="gold" className="h-3.5 w-3.5" />
            <span className="font-semibold text-[#C9A353]">
              {inventory.gold.toLocaleString()}
            </span>
          </div>

          <div
            className={`flex items-center gap-1 border px-2 py-1 text-[10px] tabular-nums ${
              capacityStatus.isOverCapacity || capacityStatus.isFull
                ? 'border-[#8F3138] bg-[#8F3138]/25 text-rose-200'
                : 'border-[#303641] bg-[#0C0E12] text-[#F3E6C9]'
            }`}
          >
            <span className="hidden sm:inline">{t.capacity}:</span>
            <span>
              {capacityStatus.currentCount}/{capacityStatus.capacity}
            </span>
            <button
              type="button"
              onClick={() => openModalWithScrollSave(() => setExpandOpen(true))}
              disabled={!capacityStatus.canExpandMore}
              className="cursor-pointer border-l border-[#303641] pl-1.5 font-semibold text-[#C9A353] hover:text-[#F3E6C9] disabled:cursor-not-allowed disabled:text-[#525C6E]"
            >
              {capacityStatus.canExpandMore ? t.expand : t.maxCapacity}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2.5 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353] sm:px-3 sm:text-[11px]"
          >
            {t.close}
          </button>
        </div>
      </header>

      {/* Main 3-Section Landscape Body: Left Category Rail | Center Collection | Right Details */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* LEFT: Category Navigation Rail (Global mode only) */}
        {isGlobal && (
          <CategoryRail
            activeCategory={activeCategory}
            counts={categoryCounts}
            lang={lang}
            onSelect={handleCategoryChange}
          />
        )}

        {/* CENTER: Subcategories + Toolbar + Item Collection Grid */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#12151B]">
          {/* Subcategory Tabs — single scrollable row so mobile never loses vertical space */}
          {showSubcategories && (
            <div
              className="flex shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-[#303641] bg-[#141820] px-2 py-1"
              role="tablist"
              aria-label={isEquipmentView ? 'Equipment slots' : 'Subcategories'}
            >
              {isEquipmentView ? (
                <>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeSlotFilter === 'ALL'}
                    onClick={() => setActiveSubcategory('ALL')}
                    className={`shrink-0 cursor-pointer whitespace-nowrap px-2.5 py-1 text-[10px] font-semibold ${
                      activeSlotFilter === 'ALL'
                        ? 'bg-[#C9A353] text-[#0C0E12]'
                        : 'border border-[#303641] bg-[#181C24] text-[#9299A6] hover:text-[#F3E6C9]'
                    }`}
                  >
                    {t.allTab}
                  </button>
                  {STANDARD_EQUIPMENT_SLOTS.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      role="tab"
                      aria-selected={activeSlotFilter === slot}
                      onClick={() => setActiveSubcategory(slot)}
                      className={`shrink-0 cursor-pointer whitespace-nowrap px-2.5 py-1 text-[10px] font-semibold ${
                        activeSlotFilter === slot
                          ? 'bg-[#C9A353] text-[#0C0E12]'
                          : 'border border-[#303641] bg-[#181C24] text-[#9299A6] hover:text-[#F3E6C9]'
                      }`}
                    >
                      {getLocalizedSlotLabel(slot, lang)}
                    </button>
                  ))}
                </>
              ) : (
                activeCategoryMeta.subcategories.map((sub) => {
                  const active = activeSubcategory === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveSubcategory(sub.id)}
                      className={`shrink-0 cursor-pointer whitespace-nowrap px-2.5 py-1 text-[10px] font-semibold ${
                        active
                          ? 'bg-[#C9A353] text-[#0C0E12]'
                          : 'border border-[#303641] bg-[#181C24] text-[#9299A6] hover:text-[#F3E6C9]'
                      }`}
                    >
                      {sub.label[lang]}
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* Compact Single-Row Scrollable Controls Toolbar */}
          <div className="flex shrink-0 flex-nowrap items-center justify-between gap-1.5 overflow-x-auto border-b border-[#303641] bg-[#0F1319] px-2 py-1 text-[10px]">
            <div className="flex shrink-0 items-center gap-1.5">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={ut.searchPlaceholder}
                aria-label={ut.searchPlaceholder}
                className="w-[120px] border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9] placeholder:text-[#525C6E] focus:border-[#C9A353] focus:outline-none sm:w-[160px]"
              />

              {isEquipmentView ? (
                <>
                  <select
                    aria-label={t.sortBy}
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as EquipmentSortField)}
                    className="border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9]"
                  >
                    <option value="ACQUIRED_AT">Acquired</option>
                    <option value="RARITY">Rarity</option>
                    <option value="ENHANCEMENT_LEVEL">Enhancement</option>
                    <option value="MAIN_STAT_VALUE">Main Stat</option>
                    <option value="SUB_STAT_VALUE">Sub Stat</option>
                    <option value="SET_ID">Set</option>
                    <option value="NAME">Name</option>
                  </select>

                  {(sortBy === 'MAIN_STAT_VALUE' || sortBy === 'SUB_STAT_VALUE') && (
                    <select
                      aria-label={t.sortStat}
                      value={sortStatId}
                      onChange={(e) => setSortStatId(e.target.value as EquipmentStatId)}
                      className="border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#C9A353]"
                    >
                      {STAT_IDS.map((sid) => (
                        <option key={sid} value={sid}>
                          {getLocalizedStatLabel(sid, lang)}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setSortDirection((d) => (d === 'ASC' ? 'DESC' : 'ASC'))}
                    className="cursor-pointer whitespace-nowrap border border-[#303641] bg-[#181C24] px-2 py-1 font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
                  >
                    {sortDirection === 'ASC' ? t.sortAsc : t.sortDesc}
                  </button>
                </>
              ) : (
                <>
                  <select
                    aria-label={t.sortBy}
                    value={universalSortBy}
                    onChange={(e) => setUniversalSortBy(e.target.value as UniversalSortField)}
                    className="border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9]"
                  >
                    {universalSortOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {ut.sortLabels[opt]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setUniversalSortDir((d) => (d === 'ASC' ? 'DESC' : 'ASC'))}
                    className="cursor-pointer whitespace-nowrap border border-[#303641] bg-[#181C24] px-2 py-1 font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
                  >
                    {universalSortDir === 'ASC' ? t.sortAsc : t.sortDesc}
                  </button>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {isEquipmentView ? (
                <>
                  <button
                    type="button"
                    onClick={() => openModalWithScrollSave(() => setFiltersOpen(true))}
                    className="cursor-pointer whitespace-nowrap border border-[#303641] bg-[#181C24] px-2 py-1 font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
                  >
                    {t.filters}
                  </button>
                  <button
                    type="button"
                    onClick={() => openModalWithScrollSave(() => setSetInfoOpen(true))}
                    className="cursor-pointer whitespace-nowrap border border-[#303641] bg-[#181C24] px-2 py-1 font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
                  >
                    {t.setInfo}
                  </button>
                  <button
                    type="button"
                    onClick={handleQuickSelect}
                    className="cursor-pointer whitespace-nowrap border border-[#303641] bg-[#181C24] px-2 py-1 font-semibold text-[#C9A353] hover:border-[#C9A353]"
                  >
                    {t.quickSelect}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMultiSelectMode((v) => !v);
                      setCheckedIds(new Set());
                    }}
                    className={`cursor-pointer whitespace-nowrap border px-2 py-1 font-semibold ${
                      multiSelectMode
                        ? 'border-[#C9A353] bg-[#C9A353] text-[#0C0E12]'
                        : 'border-[#303641] bg-[#181C24] text-[#F3E6C9] hover:border-[#C9A353]'
                    }`}
                  >
                    {multiSelectMode ? t.doneSelecting : t.multiSelect}
                  </button>
                  {multiSelectMode && checkedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => openModalWithScrollSave(() => setSellIds([...checkedIds]))}
                      className="cursor-pointer whitespace-nowrap border border-rose-500 bg-[#8F3138] px-2.5 py-1 font-bold text-[#F3E6C9]"
                    >
                      {t.sellSelected} ({checkedIds.size})
                    </button>
                  )}
                </>
              ) : (
                activeCategoryMeta.implemented &&
                (['R', 'SR', 'SSR', 'UR'] as const).map((r) => {
                  const active = universalRarityFilter.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        setUniversalRarityFilter((prev) =>
                          prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]
                        )
                      }
                      className={`cursor-pointer whitespace-nowrap border px-2 py-1 text-[9px] font-bold ${
                        active
                          ? 'border-[#C9A353] bg-[#C9A353] text-[#0C0E12]'
                          : 'border-[#303641] bg-[#181C24] text-[#9299A6] hover:text-[#F3E6C9]'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="cursor-pointer whitespace-nowrap border border-[#C9A353]/60 bg-[#181C24] px-2 py-1 font-semibold text-[#C9A353] hover:bg-[#C9A353]/15"
                >
                  {ut.resetFilters}
                </button>
              )}
            </div>
          </div>

          {/* Warnings / Feedback */}
          {(capacityStatus.isOverCapacity || feedback) && (
            <div className="shrink-0 space-y-1 px-2 pt-1.5">
              {capacityStatus.isOverCapacity && (
                <div className="border border-amber-500/60 bg-amber-950/40 px-2.5 py-1 text-[10px] text-amber-200">
                  {t.overCapacityWarning}
                </div>
              )}
              {feedback && (
                <div
                  className={`flex items-center justify-between gap-2 border px-2.5 py-1 text-[10px] ${
                    feedback.kind === 'error'
                      ? 'border-[#8F3138] bg-[#8F3138]/30 text-rose-100'
                      : 'border-[#303641] bg-[#181C24] text-[#F3E6C9]'
                  }`}
                >
                  <span>{feedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    className="cursor-pointer text-[#C9A353]"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Item Grid Scroll Region — ALWAYS has non-zero flex height */}
          <div className="flex min-h-[140px] flex-1 flex-col overflow-hidden p-1.5 sm:p-2">
            {isEquipmentView ? (
              <VirtualizedEquipmentGrid
                items={queriedEquipmentItems}
                selectedInstanceId={selectedInstanceId}
                multiSelectMode={multiSelectMode}
                checkedIds={checkedIds}
                lang={lang}
                initialScrollTop={savedScrollTop}
                onScrollTopChange={(top) => {
                  scrollTopRef.current = top;
                }}
                onSelect={handleSelectEquipmentById}
                onToggleCheck={handleToggleCheck}
                emptyMessage={emptyMessage}
              />
            ) : visibleUniversalEntries.length === 0 ? (
              <div
                className="flex h-full min-h-[140px] flex-col items-center justify-center gap-3 border border-[#303641] bg-[#0C0E12]/60 p-6 text-center"
                data-testid="universal-inventory-empty"
              >
                <p className="max-w-xs text-xs text-[#9299A6]">{emptyMessage}</p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-3 py-1.5 text-[10px] font-bold text-[#0C0E12]"
                  >
                    {ut.resetFilters}
                  </button>
                )}
              </div>
            ) : (
              <div
                className="min-h-[140px] flex-1 overflow-y-auto overflow-x-hidden border border-[#303641] bg-[#0C0E12]/70 p-2"
                data-testid="universal-item-grid"
                data-item-count={visibleUniversalEntries.length}
              >
                <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(98px,1fr))]">
                  {visibleUniversalEntries.map((entry) => (
                    <UniversalItemCard
                      key={entry.entryKey}
                      entry={entry}
                      selected={entry.entryKey === selectedEntryKey}
                      lang={lang}
                      onSelect={handleSelectEntry}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: Persistent Item Details Panel on wide landscape (>= 960px) */}
        <aside className="hidden min-h-0 shrink-0 overflow-hidden border-l border-[#303641] bg-[#181C24] min-[960px]:flex min-[960px]:w-[296px] xl:w-[340px]">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {detailsPanelNode()}
          </div>
        </aside>
      </div>

      {/* COMPACT LANDSCAPE ON-DEMAND DETAILS DRAWER (< 960px) — never crushes grid */}
      {mobileDetailsOpen && selectedEntry && (
        <div
          className="fixed inset-0 z-[110] flex justify-end bg-black/70 min-[960px]:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={ut.detailsTitle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDetailsOpen(false);
          }}
        >
          <div className="flex h-full w-full max-w-[340px] flex-col overflow-hidden border-l-2 border-[#C9A353] bg-[#181C24] shadow-2xl">
            {detailsPanelNode(() => setMobileDetailsOpen(false))}
          </div>
        </div>
      )}

      {/* Shared Equipment Modals (preserved 100%) */}
      <EquipmentModal
        open={compareOpen && Boolean(comparePreview)}
        title={t.compare}
        subtitle={activeRiderName}
        onClose={() => setCompareOpen(false)}
        maxWidthClass="max-w-2xl"
        footer={
          <button
            type="button"
            onClick={() => setCompareOpen(false)}
            className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
          >
            {t.close}
          </button>
        }
      >
        {comparePreview && (
          <EquipmentComparisonPanel
            preview={comparePreview}
            lang={lang}
            currentInstance={
              selectedInstance && currentLoadout[selectedInstance.slot]
                ? getOwnedEquipmentInstance(inventory, currentLoadout[selectedInstance.slot]!)
                : null
            }
            candidateInstance={selectedInstance}
          />
        )}
      </EquipmentModal>

      <EquipmentModal
        open={transferOpen && Boolean(transferPreview)}
        title={t.transferTitle}
        onClose={() => setTransferOpen(false)}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#F3E6C9]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirmTransfer}
              className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
            >
              {t.confirm}
            </button>
          </>
        }
      >
        {transferPreview && (
          <div className="space-y-3 text-xs">
            {selectedInstance && (
              <div className="flex items-center gap-2.5 border border-[#303641] bg-[#0C0E12]/70 p-2">
                <div className="h-10 w-10 shrink-0">
                  <RarityFrame
                    rarity={selectedInstance.rarity}
                    size="icon"
                    animated={false}
                    className="h-full w-full"
                  >
                    <div className="flex h-full w-full items-center justify-center bg-[#12151B]">
                      <EquipmentArtwork
                        setId={selectedInstance.setId}
                        definitionId={selectedInstance.definitionId}
                        slot={selectedInstance.slot}
                        className="h-6 w-6"
                      />
                    </div>
                  </RarityFrame>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-[#F3E6C9]">
                    <EquipmentSetEmblem setId={selectedInstance.setId} className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {getLocalizedSetName(selectedInstance.setId, lang)} ·{' '}
                      {getLocalizedSlotLabel(selectedInstance.slot, lang)}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#9299A6] tabular-nums">
                    {selectedInstance.rarity} · +{selectedInstance.enhancementLevel}
                  </div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 border border-[#303641] bg-[#0C0E12]/70 p-2.5">
              <div>
                <div className="text-[9px] text-[#9299A6]">{t.transferSource}</div>
                <div className="font-semibold text-[#F3E6C9]">
                  {transferPreview.sourceRiderId
                    ? RIDER_BY_ID[transferPreview.sourceRiderId]?.name ?? transferPreview.sourceRiderId
                    : t.unequipped}
                </div>
              </div>
              <div>
                <div className="text-[9px] text-[#9299A6]">{t.transferTarget}</div>
                <div className="font-semibold text-[#C9A353]">
                  {RIDER_BY_ID[transferPreview.targetRiderId]?.name ?? transferPreview.targetRiderId}
                </div>
              </div>
              {transferPreview.displacedInstanceId && (
                <div className="col-span-2 border-t border-[#303641] pt-1.5 text-[10px] text-[#9299A6]">
                  {t.transferDisplaced}: {transferPreview.displacedInstanceId}
                </div>
              )}
            </div>

            {transferPreview.sourceSetBonusPreview && (
              <div className="border border-[#303641] bg-[#0C0E12]/50 p-2.5 text-[11px]">
                <div className="font-semibold text-[#9299A6]">
                  {t.transferSource} — {t.setBonusImpact}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-rose-400">
                  <span>{t.deactivated}:</span>
                  {transferPreview.sourceSetBonusPreview.deactivatedSets.length > 0 ? (
                    transferPreview.sourceSetBonusPreview.deactivatedSets.map((s) => (
                      <span key={s} className="inline-flex items-center gap-1">
                        <EquipmentSetEmblem setId={s} className="h-3.5 w-3.5 shrink-0 opacity-60" />
                        {getLocalizedSetName(s, lang)}
                      </span>
                    ))
                  ) : (
                    <span>—</span>
                  )}
                </div>
              </div>
            )}

            <div className="border border-[#303641] bg-[#0C0E12]/50 p-2.5 text-[11px]">
              <div className="font-semibold text-[#C9A353]">
                {t.transferTarget} — {t.setBonusImpact}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-emerald-400">
                <span>{t.activated}:</span>
                {transferPreview.targetSetBonusPreview.activatedSets.length > 0 ? (
                  transferPreview.targetSetBonusPreview.activatedSets.map((s) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <EquipmentSetEmblem setId={s} className="h-3.5 w-3.5 shrink-0" />
                      {getLocalizedSetName(s, lang)}
                    </span>
                  ))
                ) : (
                  <span>—</span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-rose-400">
                <span>{t.deactivated}:</span>
                {transferPreview.targetSetBonusPreview.deactivatedSets.length > 0 ? (
                  transferPreview.targetSetBonusPreview.deactivatedSets.map((s) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <EquipmentSetEmblem setId={s} className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      {getLocalizedSetName(s, lang)}
                    </span>
                  ))
                ) : (
                  <span>—</span>
                )}
              </div>
            </div>
          </div>
        )}
      </EquipmentModal>

      <EquipmentModal
        open={sellIds !== null && Boolean(salePreview)}
        title={t.sellTitle}
        onClose={() => setSellIds(null)}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSellIds(null)}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#F3E6C9]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirmSale}
              disabled={!salePreview?.allSellable}
              className="cursor-pointer border border-rose-500 bg-[#8F3138] px-4 py-1.5 text-xs font-bold text-[#F3E6C9] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t.confirm}
            </button>
          </>
        }
      >
        {salePreview && (
          <div className="space-y-2.5 text-xs tabular-nums">
            <div className="flex justify-between border-b border-[#303641] pb-2">
              <span className="text-[#9299A6]">{t.sellCount}</span>
              <span className="font-bold text-[#F3E6C9]">{salePreview.items.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9299A6]">{t.goldProceeds}</span>
              <span className="font-bold text-[#C9A353]">
                {salePreview.totalGold.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9299A6]">{t.recoveredExpCredit}</span>
              <span className="font-bold text-emerald-400">
                {salePreview.totalRecoveredExpCredit.toLocaleString()}
              </span>
            </div>
            <div className="text-[10px] text-[#9299A6]">{t.sellNoGoldRefundNote}</div>
            {!salePreview.allSellable && (
              <div className="border border-[#8F3138] bg-[#8F3138]/30 px-2.5 py-1.5 text-[10px] text-rose-200">
                {salePreview.invalidCount} item(s) cannot be sold. Remove protected items and try again.
              </div>
            )}
          </div>
        )}
      </EquipmentModal>

      <EquipmentModal
        open={expandOpen}
        title={t.expandTitle}
        onClose={() => setExpandOpen(false)}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setExpandOpen(false)}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#F3E6C9]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirmExpand}
              disabled={
                !capacityStatus.canExpandMore ||
                inventory.gold < EQUIPMENT_INVENTORY_CAPACITY_CONFIG.expansionCostGold
              }
              className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-1.5 text-xs font-bold text-[#0C0E12] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t.confirm}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs tabular-nums">
          <div className="flex justify-between">
            <span className="text-[#9299A6]">{t.capacity}</span>
            <span className="font-semibold text-[#F3E6C9]">
              {capacityStatus.capacity} →{' '}
              {Math.min(
                capacityStatus.maxCapacity,
                capacityStatus.capacity + capacityStatus.expansionSize
              )}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9299A6]">{t.expandGain}</span>
            <span className="text-emerald-400">+{capacityStatus.expansionSize}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9299A6]">{t.expandCost}</span>
            <span className="font-bold text-[#C9A353]">
              {EQUIPMENT_INVENTORY_CAPACITY_CONFIG.expansionCostGold.toLocaleString()} Gold
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9299A6]">{t.expandRemaining}</span>
            <span className="text-[#F3E6C9]">{capacityStatus.expansionsRemaining}</span>
          </div>
          {inventory.gold < EQUIPMENT_INVENTORY_CAPACITY_CONFIG.expansionCostGold && (
            <div className="text-[10px] font-semibold text-rose-400">{t.insufficientGold}</div>
          )}
        </div>
      </EquipmentModal>

      <EquipmentModal
        open={rollHistoryOpen && Boolean(selectedInstance)}
        title={t.rollHistory}
        subtitle={
          selectedInstance
            ? `${getLocalizedSlotLabel(selectedInstance.slot, lang)} · ${selectedInstance.rarity} · +${selectedInstance.enhancementLevel}`
            : undefined
        }
        onClose={() => setRollHistoryOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setRollHistoryOpen(false)}
            className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
          >
            {t.close}
          </button>
        }
      >
        {selectedInstance && (
          <div className="space-y-2 text-[11px]">
            {selectedInstance.subStats.length === 0 ? (
              <div className="text-[#9299A6]">{t.noSubStats}</div>
            ) : (
              selectedInstance.subStats.map((sub) => (
                <div
                  key={sub.statId}
                  className="border border-[#303641] bg-[#0C0E12]/70 p-2.5"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-[#F3E6C9]">{getLocalizedStatLabel(sub.statId, lang)}</span>
                    <span className="text-[#C9A353] tabular-nums">
                      {formatEquipmentStatValue(sub.statId, sub.value)}
                    </span>
                  </div>
                  {!Array.isArray(sub.rolls) || sub.rolls.length === 0 ? (
                    <div className="mt-1 text-[10px] text-[#C9A353]/85">
                      {t.legacyHistoryIncomplete}
                    </div>
                  ) : (
                    <div className="mt-1.5 space-y-1">
                      {sub.rolls.map((roll, idx) => {
                        const q = ROLL_QUALITY_LABELS[roll.qualityId];
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between text-[10px] tabular-nums"
                          >
                            <span className="text-[#9299A6]">
                              +{roll.enhancementLevel} ·{' '}
                              {roll.source === 'initial' ? t.rollSourceInitial : t.rollSourceMilestone}
                            </span>
                            <span className="flex items-center gap-2">
                              <span className="text-[#F3E6C9]">
                                +{formatEquipmentStatValue(sub.statId, roll.value)}
                              </span>
                              <span style={{ color: q.color }}>{q[lang]}</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </EquipmentModal>

      <EquipmentModal
        open={filtersOpen}
        title={t.filters}
        onClose={() => setFiltersOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAdvFilters({})}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#9299A6]"
            >
              {t.resetFilters}
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
            >
              {t.apply}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[11px]">
          <div>
            <div className="mb-1.5 text-[10px] font-semibold text-[#C9A353]">Rarity</div>
            <div className="flex flex-wrap gap-1.5">
              {RARITY_ORDER.map((r) => {
                const active = Boolean(advFilters.rarities?.includes(r));
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => toggleRarityFilter(r)}
                    className={`cursor-pointer border px-2.5 py-1 text-[10px] font-semibold ${
                      active
                        ? 'border-[#C9A353] bg-[#C9A353] text-[#0C0E12]'
                        : 'border-[#303641] bg-[#0C0E12] text-[#9299A6]'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-semibold text-[#C9A353]">Set</div>
            <div className="flex flex-wrap gap-1.5">
              {EQUIPMENT_SET_ORDER.map((s) => {
                const active = Boolean(advFilters.setIds?.includes(s));
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSetFilter(s)}
                    className={`cursor-pointer border px-2 py-1 text-[10px] font-medium ${
                      active
                        ? 'border-[#C9A353] bg-[#C9A353] text-[#0C0E12]'
                        : 'border-[#303641] bg-[#0C0E12] text-[#9299A6]'
                    }`}
                  >
                    {getLocalizedSetName(s, lang)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-[#9299A6]">Equipped</label>
              <select
                value={advFilters.equippedState ?? 'ALL'}
                onChange={(e) =>
                  setAdvFilters((prev) => ({
                    ...prev,
                    equippedState: e.target.value as EquipmentInventoryFilters['equippedState'],
                  }))
                }
                className="w-full border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9]"
              >
                <option value="ALL">All</option>
                <option value="EQUIPPED">Equipped</option>
                <option value="UNEQUIPPED">Unequipped</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-[#9299A6]">Lock</label>
              <select
                value={advFilters.lockedState ?? 'ALL'}
                onChange={(e) =>
                  setAdvFilters((prev) => ({
                    ...prev,
                    lockedState: e.target.value as EquipmentInventoryFilters['lockedState'],
                  }))
                }
                className="w-full border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9]"
              >
                <option value="ALL">All</option>
                <option value="LOCKED">{t.locked}</option>
                <option value="UNLOCKED">{t.unlocked}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-[#9299A6]">Sellable</label>
              <select
                value={advFilters.sellableState ?? 'ALL'}
                onChange={(e) =>
                  setAdvFilters((prev) => ({
                    ...prev,
                    sellableState: e.target.value as EquipmentInventoryFilters['sellableState'],
                  }))
                }
                className="w-full border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9]"
              >
                <option value="ALL">All</option>
                <option value="SELLABLE">Sellable</option>
                <option value="UNSELLABLE">Protected</option>
              </select>
            </div>
          </div>
        </div>
      </EquipmentModal>

      <EquipmentModal
        open={setInfoOpen}
        title={t.setInfo}
        onClose={() => setSetInfoOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setSetInfoOpen(false)}
            className="cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
          >
            {t.close}
          </button>
        }
      >
        <div className="divide-y divide-[#303641]/70 text-[11px]">
          {EQUIPMENT_SET_ORDER.map((setId) => (
            <div key={setId} className="flex items-start gap-2.5 py-2">
              <EquipmentSetEmblem setId={setId} className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold text-[#C9A353]">{getLocalizedSetName(setId, lang)}</div>
                <div className="mt-0.5 text-[10px] text-[#9299A6]">
                  {getLocalizedSetDesc(setId, lang)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </EquipmentModal>

      <EquipmentEnhancementModal
        open={enhanceOpen}
        instance={selectedInstance}
        inventory={inventory}
        lang={lang}
        onClose={() => setEnhanceOpen(false)}
        onCommitted={() => {
          // onCommitInventory already persisted and refreshed App state via persistInventoryFn
        }}
        persistInventoryFn={onCommitInventory}
      />
    </div>
  );
}
