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
import { EquipmentArtwork, EquipmentSetEmblem } from './EquipmentCard';
import { EquipmentModal } from './EquipmentModal';
import { VirtualizedEquipmentGrid } from './VirtualizedEquipmentGrid';
import { EquipmentDetailsPanel } from './EquipmentDetailsPanel';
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
}

/**
 * Full-screen Phase 03.5.5-F Equipment Inventory Overlay.
 * Preserves Rider context, selected instance ID, slot filter, advanced filters,
 * sorting, and grid scroll position across related modals.
 */
export function EquipmentInventoryOverlay({
  open,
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
}: EquipmentInventoryOverlayProps) {
  const t = EQUIPMENT_UI_TEXT[lang];

  const [slotTab, setSlotTab] = useState<StandardEquipmentSlot | 'ALL'>(initialSlotFilter);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<EquipmentSortField>('ACQUIRED_AT');
  const [sortDirection, setSortDirection] = useState<SortDirection>('DESC');
  const [sortStatId, setSortStatId] = useState<EquipmentStatId>('atk_percent');
  const [advFilters, setAdvFilters] = useState<EquipmentInventoryFilters>({});
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const scrollTopRef = useRef(0);
  const [savedScrollTop, setSavedScrollTop] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; message: string } | null>(null);

  // Shared modals
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [setInfoOpen, setSetInfoOpen] = useState(false);
  const [expandOpen, setExpandOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [sellIds, setSellIds] = useState<string[] | null>(null);
  const [rollHistoryOpen, setRollHistoryOpen] = useState(false);
  const [enhanceOpen, setEnhanceOpen] = useState(false);

  // Sync slot tab when opened from a specific equipment slot
  useEffect(() => {
    if (open) {
      setSlotTab(initialSlotFilter);
      setFeedback(null);
      setMultiSelectMode(false);
      setCheckedIds(new Set());
    }
  }, [open, initialSlotFilter]);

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
        onClose();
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

  const effectiveFilters = useMemo<EquipmentInventoryFilters>(() => {
    if (slotTab === 'ALL') return advFilters;
    return { ...advFilters, slots: [slotTab] };
  }, [slotTab, advFilters]);

  const queryResult = useMemo(() => {
    const res = queryEquipmentInventory(inventory, roster, {
      filters: effectiveFilters,
      sortBy,
      sortDirection,
      sortStatId:
        sortBy === 'MAIN_STAT_VALUE' || sortBy === 'SUB_STAT_VALUE'
          ? sortStatId
          : undefined,
      page: 1,
      pageSize: 2500, // Virtualized grid handles up to 2000+ smoothly
    });
    return res.ok ? res : null;
  }, [inventory, roster, effectiveFilters, sortBy, sortDirection, sortStatId]);

  const queriedItems = queryResult?.items ?? [];
  const totalOwnedCount = Object.keys(inventory.equipmentInstances).length;

  const selectedInstance = useMemo(
    () => getOwnedEquipmentInstance(inventory, selectedInstanceId),
    [inventory, selectedInstanceId]
  );

  const selectedEquippedRiderId = selectedInstanceId
    ? assignmentMap[selectedInstanceId]?.[0]?.collectibleId ?? null
    : null;

  // Keep scrollTop synced when returning from modal
  const openModalWithScrollSave = (fn: () => void) => {
    setSavedScrollTop(scrollTopRef.current);
    fn();
  };

  // Clear stale selection if instance no longer exists
  useEffect(() => {
    if (selectedInstanceId && !selectedInstance) {
      setSelectedInstanceId(null);
      setFeedback({ kind: 'info', message: t.invalidSelection });
    }
  }, [selectedInstanceId, selectedInstance, t.invalidSelection]);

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
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.message });
    } else {
      setFeedback(null);
    }
  };

  const handleUnequip = () => {
    if (!selectedInstance || !activeRiderOwned) return;
    const res = unequipEquipmentSlot(roster, {
      riderId: activeRiderId,
      formId: activeRiderFormId,
      slot: selectedInstance.slot,
      persistRosterFn: onCommitRoster,
    });
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.message });
    } else {
      setFeedback(null);
    }
  };

  const handleToggleLock = () => {
    if (!selectedInstance) return;
    const res = setEquipmentLockState(inventory, {
      transactionId: genTxId('lock'),
      instanceId: selectedInstance.instanceId,
      locked: !selectedInstance.locked,
      persistInventoryFn: onCommitInventory,
    });
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.message });
    } else {
      setFeedback(null);
    }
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
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.message });
    } else {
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
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.message });
    } else {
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
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.message });
    } else {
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

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-[#0C0E12] text-[#E8E9ED]"
      style={{
        paddingLeft: 'max(0.5rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
        paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t.inventoryTitle}
      data-testid="equipment-inventory-overlay"
    >
      {/* Top Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#303642] bg-[#181C24] px-3 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="font-pixel whitespace-nowrap text-[11px] tracking-[0.06em] text-[#D4B477] sm:text-xs">
            {t.inventoryTitle}
          </h1>
          <span className="truncate text-[10px] text-[#9299A6]">
            {activeRiderName}
            {!activeRiderOwned ? ` · ${t.unownedReadOnly}` : ''}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1.5 border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] tabular-nums">
            <ProgressionItemIcon itemId="gold" className="h-3.5 w-3.5" />
            <span className="font-semibold text-[#D4B477]">
              {inventory.gold.toLocaleString()}
            </span>
          </div>

          <div
            className={`flex items-center gap-1.5 border px-2 py-1 text-[10px] tabular-nums ${
              capacityStatus.isOverCapacity || capacityStatus.isFull
                ? 'border-rose-500/70 bg-rose-950/40 text-rose-300'
                : 'border-[#303642] bg-[#0C0E12] text-[#E8E9ED]'
            }`}
          >
            <span>
              {t.capacity}: {capacityStatus.currentCount}/{capacityStatus.capacity}
            </span>
            <button
              type="button"
              onClick={() => openModalWithScrollSave(() => setExpandOpen(true))}
              disabled={!capacityStatus.canExpandMore}
              className="cursor-pointer border-l border-[#303642] pl-1.5 font-semibold text-[#D4B477] hover:text-[#FFF0B2] disabled:cursor-not-allowed disabled:text-[#525C6E]"
            >
              {capacityStatus.canExpandMore ? t.expand : t.maxCapacity}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-3 py-1 text-[11px] font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
          >
            {t.close}
          </button>
        </div>
      </header>

      {/* Toolbar: Slot Tabs + Sort + Filters + Multi-Select */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#303642] bg-[#12161D] px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Equipment slots">
          <button
            type="button"
            role="tab"
            aria-selected={slotTab === 'ALL'}
            onClick={() => setSlotTab('ALL')}
            className={`cursor-pointer whitespace-nowrap px-2.5 py-1 text-[10px] font-semibold ${
              slotTab === 'ALL'
                ? 'bg-[#D4B477] text-[#0C0E12]'
                : 'border border-[#303642] bg-[#181C24] text-[#9299A6] hover:text-[#E8E9ED]'
            }`}
          >
            {t.allTab}
          </button>
          {STANDARD_EQUIPMENT_SLOTS.map((slot) => (
            <button
              key={slot}
              type="button"
              role="tab"
              aria-selected={slotTab === slot}
              onClick={() => setSlotTab(slot)}
              className={`cursor-pointer whitespace-nowrap px-2.5 py-1 text-[10px] font-semibold ${
                slotTab === slot
                  ? 'bg-[#D4B477] text-[#0C0E12]'
                  : 'border border-[#303642] bg-[#181C24] text-[#9299A6] hover:text-[#E8E9ED]'
              }`}
            >
              {getLocalizedSlotLabel(slot, lang)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <select
            aria-label={t.sortBy}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as EquipmentSortField)}
            className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#E8E9ED]"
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
              className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#D4B477]"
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
            className="cursor-pointer border border-[#303642] bg-[#181C24] px-2 py-1 font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
          >
            {sortDirection === 'ASC' ? t.sortAsc : t.sortDesc}
          </button>

          <button
            type="button"
            onClick={() => openModalWithScrollSave(() => setFiltersOpen(true))}
            className="cursor-pointer border border-[#303642] bg-[#181C24] px-2 py-1 font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
          >
            {t.filters}
          </button>

          <button
            type="button"
            onClick={() => openModalWithScrollSave(() => setSetInfoOpen(true))}
            className="cursor-pointer border border-[#303642] bg-[#181C24] px-2 py-1 font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
          >
            {t.setInfo}
          </button>

          <button
            type="button"
            onClick={handleQuickSelect}
            className="cursor-pointer border border-[#303642] bg-[#181C24] px-2 py-1 font-semibold text-[#D4B477] hover:border-[#D4B477]"
          >
            {t.quickSelect}
          </button>

          <button
            type="button"
            onClick={() => {
              setMultiSelectMode((v) => !v);
              setCheckedIds(new Set());
            }}
            className={`cursor-pointer border px-2 py-1 font-semibold ${
              multiSelectMode
                ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                : 'border-[#303642] bg-[#181C24] text-[#E8E9ED] hover:border-[#D4B477]'
            }`}
          >
            {multiSelectMode ? t.doneSelecting : t.multiSelect}
          </button>

          {multiSelectMode && checkedIds.size > 0 && (
            <button
              type="button"
              onClick={() => openModalWithScrollSave(() => setSellIds([...checkedIds]))}
              className="cursor-pointer border border-rose-500 bg-rose-600/80 px-2.5 py-1 font-bold text-white"
            >
              {t.sellSelected} ({checkedIds.size})
            </button>
          )}
        </div>
      </div>

      {/* Warnings / Feedback */}
      {(capacityStatus.isOverCapacity || feedback) && (
        <div className="shrink-0 space-y-1 px-3 pt-2">
          {capacityStatus.isOverCapacity && (
            <div className="border border-amber-500/60 bg-amber-950/40 px-3 py-1.5 text-[10px] text-amber-200">
              {t.overCapacityWarning}
            </div>
          )}
          {feedback && (
            <div
              className={`flex items-center justify-between gap-2 border px-3 py-1.5 text-[10px] ${
                feedback.kind === 'error'
                  ? 'border-rose-500/60 bg-rose-950/40 text-rose-200'
                  : 'border-[#303642] bg-[#181C24] text-[#E8E9ED]'
              }`}
            >
              <span>{feedback.message}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="cursor-pointer text-[#D4B477]"
              >
                ×
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Split: Virtualized Grid + Persistent Details Panel */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 p-2 md:grid-cols-[1fr_320px] lg:grid-cols-[1fr_360px]">
        <VirtualizedEquipmentGrid
          items={queriedItems}
          selectedInstanceId={selectedInstanceId}
          multiSelectMode={multiSelectMode}
          checkedIds={checkedIds}
          lang={lang}
          initialScrollTop={savedScrollTop}
          onScrollTopChange={(top) => {
            scrollTopRef.current = top;
          }}
          onSelect={(id) => setSelectedInstanceId(id)}
          onToggleCheck={handleToggleCheck}
          emptyMessage={totalOwnedCount === 0 ? t.noEquipment : t.noMatchingItems}
        />

        <EquipmentDetailsPanel
          instance={selectedInstance}
          equippedRiderId={selectedEquippedRiderId}
          activeRiderId={activeRiderId}
          activeRiderOwned={activeRiderOwned}
          inventory={inventory}
          roster={roster}
          lang={lang}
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
        />
      </div>

      {/* Shared Modals */}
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
            className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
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
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#E8E9ED]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirmTransfer}
              className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
            >
              {t.confirm}
            </button>
          </>
        }
      >
        {transferPreview && (
          <div className="space-y-3 text-xs">
            {selectedInstance && (
              <div className="flex items-center gap-2.5 border border-[#303642] bg-[#0C0E12]/70 p-2">
                <div className="h-10 w-10 shrink-0">
                  <RarityFrame
                    rarity={selectedInstance.rarity}
                    size="icon"
                    animated={false}
                    className="h-full w-full"
                  >
                    <div className="flex h-full w-full items-center justify-center bg-[#12161D]">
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
                  <div className="flex items-center gap-1.5 font-semibold text-[#E8E9ED]">
                    <EquipmentSetEmblem setId={selectedInstance.setId} className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {getLocalizedSetName(selectedInstance.setId, lang)} · {getLocalizedSlotLabel(selectedInstance.slot, lang)}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#9299A6] tabular-nums">
                    {selectedInstance.rarity} · +{selectedInstance.enhancementLevel}
                  </div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 border border-[#303642] bg-[#0C0E12]/70 p-2.5">
              <div>
                <div className="text-[9px] text-[#9299A6]">{t.transferSource}</div>
                <div className="font-semibold text-[#E8E9ED]">
                  {transferPreview.sourceRiderId
                    ? RIDER_BY_ID[transferPreview.sourceRiderId]?.name ?? transferPreview.sourceRiderId
                    : t.unequipped}
                </div>
              </div>
              <div>
                <div className="text-[9px] text-[#9299A6]">{t.transferTarget}</div>
                <div className="font-semibold text-[#D4B477]">
                  {RIDER_BY_ID[transferPreview.targetRiderId]?.name ?? transferPreview.targetRiderId}
                </div>
              </div>
              {transferPreview.displacedInstanceId && (
                <div className="col-span-2 border-t border-[#303642] pt-1.5 text-[10px] text-[#9299A6]">
                  {t.transferDisplaced}: {transferPreview.displacedInstanceId}
                </div>
              )}
            </div>

            {transferPreview.sourceSetBonusPreview && (
              <div className="border border-[#303642] bg-[#0C0E12]/50 p-2.5 text-[11px]">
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

            <div className="border border-[#303642] bg-[#0C0E12]/50 p-2.5 text-[11px]">
              <div className="font-semibold text-[#D4B477]">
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
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#E8E9ED]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirmSale}
              disabled={!salePreview?.allSellable}
              className="cursor-pointer border border-rose-500 bg-rose-600 px-4 py-1.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t.confirm}
            </button>
          </>
        }
      >
        {salePreview && (
          <div className="space-y-2.5 text-xs tabular-nums">
            <div className="flex justify-between border-b border-[#303642] pb-2">
              <span className="text-[#9299A6]">{t.sellCount}</span>
              <span className="font-bold text-[#E8E9ED]">{salePreview.items.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9299A6]">{t.goldProceeds}</span>
              <span className="font-bold text-[#D4B477]">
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
              <div className="border border-rose-500/60 bg-rose-950/40 px-2.5 py-1.5 text-[10px] text-rose-300">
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
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#E8E9ED]"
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
              className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t.confirm}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs tabular-nums">
          <div className="flex justify-between">
            <span className="text-[#9299A6]">{t.capacity}</span>
            <span className="font-semibold text-[#E8E9ED]">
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
            <span className="font-bold text-[#D4B477]">
              {EQUIPMENT_INVENTORY_CAPACITY_CONFIG.expansionCostGold.toLocaleString()} Gold
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#9299A6]">{t.expandRemaining}</span>
            <span className="text-[#E8E9ED]">{capacityStatus.expansionsRemaining}</span>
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
            className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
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
                  className="border border-[#303642] bg-[#0C0E12]/70 p-2.5"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-[#E8E9ED]">{getLocalizedStatLabel(sub.statId, lang)}</span>
                    <span className="text-[#D4B477] tabular-nums">
                      {formatEquipmentStatValue(sub.statId, sub.value)}
                    </span>
                  </div>
                  {!Array.isArray(sub.rolls) || sub.rolls.length === 0 ? (
                    <div className="mt-1 text-[10px] text-[#D4B477]/85">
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
                              <span className="text-[#E8E9ED]">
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
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-1.5 text-xs font-semibold text-[#9299A6]"
            >
              {t.resetFilters}
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
            >
              {t.apply}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[11px]">
          <div>
            <div className="mb-1.5 text-[10px] font-semibold text-[#D4B477]">Rarity</div>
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
                        ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                        : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[10px] font-semibold text-[#D4B477]">Set</div>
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
                        ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                        : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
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
                className="w-full border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#E8E9ED]"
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
                className="w-full border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#E8E9ED]"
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
                className="w-full border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#E8E9ED]"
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
            className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-1.5 text-xs font-bold text-[#0C0E12]"
          >
            {t.close}
          </button>
        }
      >
        <div className="divide-y divide-[#303642]/70 text-[11px]">
          {EQUIPMENT_SET_ORDER.map((setId) => (
            <div key={setId} className="flex items-start gap-2.5 py-2">
              <EquipmentSetEmblem setId={setId} className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold text-[#D4B477]">{getLocalizedSetName(setId, lang)}</div>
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
