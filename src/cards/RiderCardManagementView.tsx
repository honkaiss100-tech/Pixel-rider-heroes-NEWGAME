/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Dedicated Signature Card Management Menu (Batch 04-R1)
 *
 * Strictly separate from the 4-slot Equipment tab and reserved Crest/Emblem tab.
 * 3-column responsive landscape layout:
 *  - LEFT: Selected Rider, Combat Class, currently assigned Signature Card.
 *  - CENTER: Owned Card collection with Compatible / Class / Rarity filters & Sort.
 *  - RIGHT: Large 2:3 card visual, details, normal passive, Signature Bonus,
 *           stat comparison, compatibility status, Equip / Transfer / Unequip /
 *           Upgrade Level / Rank Up / Lock controls.
 */

import { useMemo, useState } from 'react';
import { RIDER_BY_ID } from '../riderDatabase';
import type {
  PlayerRosterSaveData,
  RiderClassId,
  RiderDefinition,
} from '../riderDatabase';
import { getInventoryItemCount } from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { calculateCharacterStatsForRoster } from '../progression/statCalculator';
import {
  CARD_CLASS_DISPLAY_LABELS,
  CARD_EXP_MATERIAL_ORDER,
  CARD_PROGRESSION_CONFIG,
  getSignatureCardById,
} from './signatureCardRegistry';
import type { CardExpMaterialId, SignatureCardRarity } from './signatureCardRegistry';
import {
  checkCardCompatibility,
  equipSignatureCard,
  formatCardModifiersSummary,
  getAssignedSignatureCardForRider,
  getCardExpRequiredForNextLevel,
  previewSignatureCardLevelUpgrade,
  rankUpSignatureCard,
  resolveSignatureCardContribution,
  setSignatureCardLock,
  unequipSignatureCard,
  upgradeSignatureCardLevel,
} from './signatureCardEngine';
import { SignatureCardArt } from './SignatureCardArt';
import type { Language } from '../i18n';

export interface RiderCardManagementViewProps {
  rider: RiderDefinition;
  roster: PlayerRosterSaveData;
  inventory: PlayerInventoryState;
  isOwned: boolean;
  lang: Language;
  onUpdateInventory: (nextInventory: PlayerInventoryState) => void;
}

type SortMode = 'DEFAULT' | 'RARITY' | 'LEVEL' | 'RANK' | 'NAME';

const RARITY_ORDER_WEIGHT: Readonly<Record<SignatureCardRarity, number>> = {
  UR: 4,
  SSR: 3,
  SR: 2,
  R: 1,
};

export function RiderCardManagementView({
  rider,
  roster,
  inventory,
  isOwned,
  lang,
  onUpdateInventory,
}: RiderCardManagementViewProps) {
  const [compatibleOnly, setCompatibleOnly] = useState(false);
  const [classFilter, setClassFilter] = useState<'ALL' | RiderClassId>('ALL');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | SignatureCardRarity>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('DEFAULT');

  const assignedCard = useMemo(
    () => getAssignedSignatureCardForRider(inventory, rider.id),
    [inventory, rider.id]
  );

  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(
    () => assignedCard?.instanceId ?? Object.keys(inventory.signatureCardInstances ?? {})[0] ?? null
  );
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingTransferId, setPendingTransferId] = useState<string | null>(null);
  const [activeSubModal, setActiveSubModal] = useState<'NONE' | 'UPGRADE' | 'RANKUP'>('NONE');
  const [upgradeMats, setUpgradeMats] = useState<Partial<Record<CardExpMaterialId, number>>>({});
  const [selectedSacrificeIds, setSelectedSacrificeIds] = useState<string[]>([]);

  const allInstances = useMemo(
    () => Object.values(inventory.signatureCardInstances ?? {}),
    [inventory.signatureCardInstances]
  );

  const filteredCards = useMemo(() => {
    const list = allInstances.filter((inst) => {
      const def = getSignatureCardById(inst.cardId);
      if (!def) return false;
      if (compatibleOnly && def.requiredClass !== rider.class) return false;
      if (classFilter !== 'ALL' && def.requiredClass !== classFilter) return false;
      if (rarityFilter !== 'ALL' && def.rarity !== rarityFilter) return false;
      return true;
    });

    return list.sort((a, b) => {
      const da = getSignatureCardById(a.cardId);
      const db = getSignatureCardById(b.cardId);
      if (!da || !db) return 0;
      if (sortMode === 'RARITY') {
        const diff = RARITY_ORDER_WEIGHT[db.rarity] - RARITY_ORDER_WEIGHT[da.rarity];
        if (diff !== 0) return diff;
      } else if (sortMode === 'LEVEL') {
        if (b.level !== a.level) return b.level - a.level;
      } else if (sortMode === 'RANK') {
        if (b.rank !== a.rank) return b.rank - a.rank;
      } else if (sortMode === 'NAME') {
        return da.localizedName[lang].localeCompare(db.localizedName[lang]);
      }
      // Default: equipped on this rider -> compatible -> rarity -> level -> rank
      const aHere = a.assignedRiderId === rider.id ? 1 : 0;
      const bHere = b.assignedRiderId === rider.id ? 1 : 0;
      if (bHere !== aHere) return bHere - aHere;
      const aCompat = da.requiredClass === rider.class ? 1 : 0;
      const bCompat = db.requiredClass === rider.class ? 1 : 0;
      if (bCompat !== aCompat) return bCompat - aCompat;
      const rDiff = RARITY_ORDER_WEIGHT[db.rarity] - RARITY_ORDER_WEIGHT[da.rarity];
      if (rDiff !== 0) return rDiff;
      return b.level - a.level || b.rank - a.rank;
    });
  }, [allInstances, compatibleOnly, classFilter, rarityFilter, sortMode, rider.class, rider.id, lang]);

  const selectedInstance = useMemo(() => {
    if (selectedInstanceId && inventory.signatureCardInstances?.[selectedInstanceId]) {
      return inventory.signatureCardInstances[selectedInstanceId];
    }
    return filteredCards[0] ?? assignedCard ?? null;
  }, [selectedInstanceId, inventory.signatureCardInstances, filteredCards, assignedCard]);

  const selectedDef = selectedInstance ? getSignatureCardById(selectedInstance.cardId) : null;
  const compat = selectedDef ? checkCardCompatibility(selectedDef, rider) : null;

  const isEquippedHere = Boolean(
    selectedInstance && selectedInstance.assignedRiderId === rider.id
  );
  const equippedElsewhereRider =
    selectedInstance?.assignedRiderId && selectedInstance.assignedRiderId !== rider.id
      ? RIDER_BY_ID[selectedInstance.assignedRiderId] ?? null
      : null;

  // Authoritative stat comparison preview (Current vs Selected)
  const currentStatsCalc = useMemo(
    () =>
      calculateCharacterStatsForRoster(rider, roster, {
        inventory,
        signatureCardInstance: assignedCard,
      }),
    [rider, roster, inventory, assignedCard]
  );

  const previewStatsCalc = useMemo(
    () =>
      selectedInstance && compat?.compatible
        ? calculateCharacterStatsForRoster(rider, roster, {
            inventory,
            signatureCardInstance: selectedInstance,
          })
        : null,
    [rider, roster, inventory, selectedInstance, compat]
  );

  const selectedContribution = useMemo(
    () =>
      selectedInstance && selectedDef
        ? resolveSignatureCardContribution(selectedInstance, rider.id)
        : null,
    [selectedInstance, selectedDef, rider.id]
  );

  const duplicateCandidates = useMemo(() => {
    if (!selectedInstance) return [];
    return allInstances.filter(
      (c) => c.cardId === selectedInstance.cardId && c.instanceId !== selectedInstance.instanceId
    );
  }, [allInstances, selectedInstance]);

  const upgradePreview = useMemo(() => {
    if (!selectedInstance) return null;
    return previewSignatureCardLevelUpgrade(selectedInstance, upgradeMats);
  }, [selectedInstance, upgradeMats]);

  const handleEquip = (allowTransfer = false) => {
    if (!selectedInstance) return;
    const res = equipSignatureCard(inventory, roster, selectedInstance.instanceId, rider.id, {
      allowTransfer,
    });
    if (!res.ok) {
      if (res.code === 'CARD_ALREADY_ASSIGNED') {
        setPendingTransferId(selectedInstance.instanceId);
        setFeedback(null);
        return;
      }
      setFeedback({ kind: 'err', text: res.message });
      return;
    }
    setPendingTransferId(null);
    onUpdateInventory(res.nextInventory);
    setFeedback({
      kind: 'ok',
      text: lang === 'th' ? 'ติดตั้งการ์ดประจำตัวสำเร็จ' : 'Signature Card equipped.',
    });
  };

  const handleUnequip = (instanceId: string) => {
    const res = unequipSignatureCard(inventory, instanceId);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.message });
      return;
    }
    onUpdateInventory(res.nextInventory);
    setFeedback({
      kind: 'ok',
      text: lang === 'th' ? 'ถอดการ์ดเรียบร้อยแล้ว' : 'Signature Card unequipped.',
    });
  };

  const handleToggleLock = () => {
    if (!selectedInstance) return;
    const res = setSignatureCardLock(inventory, selectedInstance.instanceId, !selectedInstance.locked);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.message });
      return;
    }
    onUpdateInventory(res.nextInventory);
  };

  const handleCommitUpgrade = () => {
    if (!selectedInstance) return;
    const res = upgradeSignatureCardLevel(inventory, selectedInstance.instanceId, upgradeMats);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.message });
      return;
    }
    onUpdateInventory(res.nextInventory);
    setUpgradeMats({});
    setActiveSubModal('NONE');
    setFeedback({
      kind: 'ok',
      text:
        lang === 'th'
          ? `อัปเกรดการ์ดเป็น Lv.${res.preview.toLevel} สำเร็จ`
          : `Card upgraded to Lv.${res.preview.toLevel}.`,
    });
  };

  const handleCommitRankUp = () => {
    if (!selectedInstance) return;
    const res = rankUpSignatureCard(inventory, selectedInstance.instanceId, selectedSacrificeIds);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.message });
      return;
    }
    onUpdateInventory(res.nextInventory);
    setSelectedSacrificeIds([]);
    setActiveSubModal('NONE');
    setFeedback({
      kind: 'ok',
      text:
        lang === 'th'
          ? `เลื่อนขั้นการ์ดเป็น R${res.newRank} สำเร็จ`
          : `Card ranked up to R${res.newRank}.`,
    });
  };

  const riderClassLabel = CARD_CLASS_DISPLAY_LABELS[rider.class][lang];

  return (
    <div
      className="flex h-full min-h-0 w-full flex-col gap-2 overflow-hidden p-2 text-[#F3E6C9] lg:flex-row"
      data-testid="rider-card-management-view"
    >
      {/* LEFT PANEL: Selected Rider + Class + Currently Equipped Card */}
      <aside className="flex shrink-0 flex-row items-center gap-3 border border-[#303641] bg-[#141820] p-2.5 lg:w-[205px] lg:flex-col lg:items-stretch lg:overflow-y-auto">
        <div className="flex items-center gap-2.5 lg:flex-col lg:text-center">
          <div className="h-14 w-14 shrink-0 overflow-hidden border border-[#303641] bg-[#0C0E12] lg:h-20 lg:w-20">
            {rider.assets.fullArt && (
              <img
                src={rider.assets.fullArt}
                alt={rider.name}
                draggable={false}
                className="pixel-art h-full w-full object-contain object-center"
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-pixel truncate text-[10px] text-[#F3E6C9]">{rider.name}</div>
            <div className="mt-1 inline-block border border-[#C9A353]/60 bg-[#0C0E12] px-1.5 py-0.5 text-[9px] font-bold text-[#C9A353]">
              {riderClassLabel}
            </div>
          </div>
        </div>

        <div className="hidden border-t border-[#303641] pt-2 lg:block">
          <div className="mb-1.5 text-[9px] font-semibold uppercase tracking-wider text-[#9299A6]">
            {lang === 'th' ? 'การ์ดที่ติดตั้งอยู่' : 'Assigned Card'}
          </div>
          {assignedCard ? (
            <div className="flex flex-col items-center gap-2 border border-[#303641] bg-[#0C0E12]/70 p-2">
              <button
                type="button"
                onClick={() => setSelectedInstanceId(assignedCard.instanceId)}
                className="cursor-pointer"
              >
                <SignatureCardArt
                  cardId={assignedCard.cardId}
                  size="sm"
                  level={assignedCard.level}
                  rank={assignedCard.rank}
                  locked={assignedCard.locked}
                  equipped
                  lang={lang}
                />
              </button>
              <div className="w-full text-center text-[10px] font-bold text-[#F3E6C9]">
                {getSignatureCardById(assignedCard.cardId)?.localizedName[lang]}
              </div>
              <div className="text-[9px] text-[#C9A353] tabular-nums">
                Lv.{assignedCard.level} · R{assignedCard.rank}
              </div>
              <button
                type="button"
                onClick={() => handleUnequip(assignedCard.instanceId)}
                className="w-full cursor-pointer border border-[#303641] bg-[#181C24] px-2 py-1 text-[9px] font-semibold text-[#F3E6C9] hover:border-[#8F3138]"
              >
                {lang === 'th' ? 'ถอดการ์ด' : 'UNEQUIP'}
              </button>
            </div>
          ) : (
            <div className="border border-dashed border-[#303641] bg-[#0C0E12]/40 p-3 text-center text-[10px] text-[#9299A6]">
              {lang === 'th' ? 'ยังไม่ได้ติดตั้งการ์ด' : 'No card equipped'}
            </div>
          )}
        </div>
      </aside>

      {/* CENTER PANEL: Owned Signature Card Collection */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col border border-[#303641] bg-[#141820]">
        {/* Filters & Sorting Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#303641] bg-[#181C24] px-2.5 py-2 text-[9px]">
          <button
            type="button"
            onClick={() => setCompatibleOnly((v) => !v)}
            className={`cursor-pointer border px-2 py-1 font-bold ${
              compatibleOnly
                ? 'border-emerald-400 bg-emerald-950/70 text-emerald-200'
                : 'border-[#303641] bg-[#0C0E12] text-[#9299A6] hover:text-[#F3E6C9]'
            }`}
          >
            {lang === 'th' ? 'เฉพาะสายที่ใช้ได้' : 'COMPATIBLE'}
          </button>

          <select
            aria-label="Filter by Class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value as 'ALL' | RiderClassId)}
            className="border border-[#303641] bg-[#0C0E12] px-1.5 py-1 text-[9px] text-[#F3E6C9]"
          >
            <option value="ALL">{lang === 'th' ? 'ทุกสาย' : 'All Classes'}</option>
            <option value="DPS">{CARD_CLASS_DISPLAY_LABELS.DPS[lang]}</option>
            <option value="TANK">{CARD_CLASS_DISPLAY_LABELS.TANK[lang]}</option>
            <option value="SUPPORT">{CARD_CLASS_DISPLAY_LABELS.SUPPORT[lang]}</option>
          </select>

          <select
            aria-label="Filter by Rarity"
            value={rarityFilter}
            onChange={(e) => setRarityFilter(e.target.value as 'ALL' | SignatureCardRarity)}
            className="border border-[#303641] bg-[#0C0E12] px-1.5 py-1 text-[9px] text-[#F3E6C9]"
          >
            <option value="ALL">{lang === 'th' ? 'ทุกระดับ' : 'All Rarities'}</option>
            <option value="UR">UR</option>
            <option value="SSR">SSR</option>
            <option value="SR">SR</option>
            <option value="R">R</option>
          </select>

          <select
            aria-label="Sort cards"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="ml-auto border border-[#303641] bg-[#0C0E12] px-1.5 py-1 text-[9px] text-[#F3E6C9]"
          >
            <option value="DEFAULT">{lang === 'th' ? 'แนะนำ' : 'Recommended'}</option>
            <option value="RARITY">{lang === 'th' ? 'ความหายาก' : 'Rarity'}</option>
            <option value="LEVEL">{lang === 'th' ? 'เลเวล' : 'Level'}</option>
            <option value="RANK">{lang === 'th' ? 'ขั้น' : 'Rank'}</option>
            <option value="NAME">{lang === 'th' ? 'ชื่อ' : 'Name'}</option>
          </select>
        </div>

        {/* Scrollable Card Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {filteredCards.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-[#9299A6]">
              <div>
                {allInstances.length === 0
                  ? lang === 'th'
                    ? 'ยังไม่มีการ์ดประจำตัว รับได้จากตู้อัญเชิญการ์ด'
                    : 'No Signature Cards owned yet. Summon cards from the Signature Card banners.'
                  : lang === 'th'
                    ? 'ไม่พบการ์ดที่ตรงกับตัวกรอง'
                    : 'No cards match the current filter.'}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-3 xl:grid-cols-4">
              {filteredCards.map((inst) => {
                const def = getSignatureCardById(inst.cardId);
                if (!def) return null;
                const active = selectedInstance?.instanceId === inst.instanceId;
                const matchesClass = def.requiredClass === rider.class;
                return (
                  <button
                    key={inst.instanceId}
                    type="button"
                    data-card-instance={inst.instanceId}
                    onClick={() => {
                      setSelectedInstanceId(inst.instanceId);
                      setPendingTransferId(null);
                      setFeedback(null);
                    }}
                    className={`flex flex-col items-center border p-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#C9A353] bg-[#C9A353]/15'
                        : 'border-[#303641] bg-[#0C0E12]/60 hover:border-[#C9A353]/60'
                    } ${matchesClass ? '' : 'opacity-65'}`}
                  >
                    <SignatureCardArt
                      cardId={inst.cardId}
                      size="sm"
                      level={inst.level}
                      rank={inst.rank}
                      locked={inst.locked}
                      equipped={Boolean(inst.assignedRiderId)}
                      lang={lang}
                    />
                    <div className="mt-1 text-[8px] font-semibold text-[#C9A353] tabular-nums">
                      Lv.{inst.level} · R{inst.rank}
                    </div>
                    {!matchesClass && (
                      <div className="text-[7px] font-bold text-rose-400">
                        {lang === 'th' ? 'สายไม่ตรง' : 'WRONG CLASS'}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT PANEL: Selected Card Details, Comparison & Actions */}
      <aside className="flex min-h-0 w-full shrink-0 flex-col border border-[#303641] bg-[#141820] lg:w-[295px] xl:w-[325px]">
        {selectedInstance && selectedDef && compat ? (
          <>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-[11px]">
              {/* Header Artwork + Meta */}
              <div className="flex gap-3">
                <SignatureCardArt
                  cardId={selectedDef.cardId}
                  size="md"
                  mode="detail"
                  level={selectedInstance.level}
                  rank={selectedInstance.rank}
                  locked={selectedInstance.locked}
                  equipped={Boolean(selectedInstance.assignedRiderId)}
                  lang={lang}
                  className="shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-pixel text-[11px] leading-snug text-[#F3E6C9]">
                    {selectedDef.localizedName[lang]}
                  </div>
                  <div className="text-[9px] font-bold text-[#C9A353]">
                    {selectedDef.rarity} · {CARD_CLASS_DISPLAY_LABELS[selectedDef.requiredClass][lang]}
                  </div>
                  <div className="text-[10px] text-[#C2C8D4] tabular-nums">
                    Lv.{selectedInstance.level} / {CARD_PROGRESSION_CONFIG.maxLevel} · R{selectedInstance.rank} / {CARD_PROGRESSION_CONFIG.maxRank}
                  </div>
                  <div className="text-[8px] text-[#9299A6]">
                    {selectedDef.cardKind === 'GENERAL'
                      ? lang === 'th'
                        ? `การ์ดทั่วไป${selectedDef.referenceCode ? ` · ${selectedDef.referenceCode}` : ''}`
                        : `General Card${selectedDef.referenceCode ? ` · ${selectedDef.referenceCode}` : ''}`
                      : selectedDef.artwork.artStatus === 'FINAL'
                        ? lang === 'th'
                          ? 'ภาพการ์ดประจำตัว'
                          : 'Signature Artwork'
                        : lang === 'th'
                          ? 'อาร์ตชั่วคราว (พิกเซลเรขาคณิต)'
                          : 'Minimal pixel emblem art'}
                  </div>
                  {equippedElsewhereRider && (
                    <div className="text-[9px] font-semibold text-amber-300">
                      {lang === 'th'
                        ? `ติดตั้งอยู่กับ ${equippedElsewhereRider.name}`
                        : `Equipped on ${equippedElsewhereRider.name}`}
                    </div>
                  )}
                </div>
              </div>

              {/* Compatibility Status */}
              {!compat.compatible ? (
                <div className="border border-[#8F3138] bg-[#8F3138]/25 px-2.5 py-1.5 text-[10px] text-rose-200">
                  {lang === 'th' ? compat.reasonTh : compat.reasonEn}
                </div>
              ) : compat.isSignatureMatch ? (
                <div className="border border-[#C9A353] bg-[#C9A353]/15 px-2.5 py-1 text-[10px] font-bold text-[#FFE4A1]">
                  {lang === 'th'
                    ? '★ ตรงกับไรเดอร์ประจำการ์ด — เปิดใช้โบนัสประจำตัว'
                    : '★ Signature Match — Signature Bonus Active'}
                </div>
              ) : (
                <div className="border border-emerald-700/70 bg-emerald-950/40 px-2.5 py-1 text-[10px] text-emerald-200">
                  {lang === 'th'
                    ? 'เข้ากันได้กับสายอาชีพ (เปิดใช้พาสซีฟปกติ)'
                    : 'Compatible Class (Normal Passive Active)'}
                </div>
              )}

              {/* Base Stats + Stat Comparison */}
              <div className="border border-[#303641] bg-[#0C0E12]/70 p-2">
                <div className="mb-1 text-[9px] font-bold uppercase tracking-wider text-[#C9A353]">
                  {lang === 'th' ? 'ค่าสถานะการ์ด & เปรียบเทียบ' : 'Stats & Comparison'}
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px] tabular-nums">
                  {(['hp', 'attack', 'defense'] as const).map((statKey) => {
                    const label = statKey === 'hp' ? 'HP' : statKey === 'attack' ? 'ATK' : 'DEF';
                    const cardVal = selectedContribution?.baseStats[statKey] ?? selectedDef.baseStats[statKey];
                    const delta = previewStatsCalc
                      ? previewStatsCalc.finalStats[statKey] - currentStatsCalc.finalStats[statKey]
                      : null;
                    return (
                      <div key={statKey} className="border border-[#303641]/60 bg-[#12151B] p-1.5 text-center">
                        <div className="text-[8px] text-[#9299A6]">{label}</div>
                        <div className="font-bold text-[#F3E6C9]">+{cardVal}</div>
                        {delta !== null && !isEquippedHere && (
                          <div
                            className={`text-[8px] font-semibold ${
                              delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-rose-400' : 'text-[#9299A6]'
                            }`}
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Normal Passive */}
              <div className="border border-[#303641] bg-[#0C0E12]/70 p-2">
                <div className="text-[9px] font-bold text-[#C9A353]">
                  {lang === 'th' ? 'พาสซีฟปกติ' : 'Normal Passive'} · {selectedDef.passiveEffect.localizedName[lang]} (R{selectedInstance.rank})
                </div>
                {selectedDef.passiveEffect.localizedDescription && (
                  <p className="mt-1 text-[10px] leading-snug text-[#F3E6C9]/90">
                    {selectedDef.passiveEffect.localizedDescription[lang]}
                  </p>
                )}
                <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-[#F3E6C9]">
                  {formatCardModifiersSummary(
                    selectedDef.passiveEffect.valuesByRank[selectedInstance.rank - 1],
                    lang
                  ).map((line) => (
                    <span key={line} className="border border-[#303641] bg-[#181C24] px-1.5 py-0.5">
                      {line}
                    </span>
                  ))}
                </div>
              </div>

              {/* Signature Bonus */}
              {selectedDef.signatureBonus && (
                <div
                  className={`border p-2 ${
                    compat.isSignatureMatch
                      ? 'border-[#C9A353] bg-[#C9A353]/10'
                      : 'border-[#303641] bg-[#0C0E12]/40 opacity-80'
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] font-bold">
                    <span className={compat.isSignatureMatch ? 'text-[#FFE4A1]' : 'text-[#9299A6]'}>
                      {lang === 'th' ? 'โบนัสประจำตัว' : 'Signature Bonus'} ·{' '}
                      {selectedDef.signatureBonus.localizedName[lang]}
                    </span>
                    <span className="text-[8px] text-[#9299A6]">
                      {selectedDef.signatureRiderId
                        ? RIDER_BY_ID[selectedDef.signatureRiderId]?.name ?? selectedDef.signatureRiderId
                        : ''}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-[#F3E6C9]">
                    {formatCardModifiersSummary(
                      selectedDef.signatureBonus.valuesByRank[selectedInstance.rank - 1],
                      lang
                    ).map((line) => (
                      <span key={line} className="border border-[#303641] bg-[#181C24] px-1.5 py-0.5">
                        {line}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[9px] text-[#9299A6]">
                {lang === 'th' ? 'แหล่งที่มา:' : 'Source:'} {selectedInstance.acquisitionSource}
              </div>

              {pendingTransferId === selectedInstance.instanceId && (
                <div className="border border-[#C9A353] bg-[#3B2E12]/70 p-2 text-[10px]">
                  <div>
                    {lang === 'th'
                      ? `ยืนยันย้ายการ์ดจาก ${equippedElsewhereRider?.name ?? ''} มาให้ ${rider.name}?`
                      : `Transfer this card from ${equippedElsewhereRider?.name ?? 'another Rider'} to ${rider.name}?`}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleEquip(true)}
                      className="flex-1 cursor-pointer border border-[#C9A353] bg-[#C9A353] px-2 py-1 font-bold text-[#0C0E12]"
                    >
                      {lang === 'th' ? 'ยืนยันย้าย' : 'CONFIRM'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingTransferId(null)}
                      className="flex-1 cursor-pointer border border-[#303641] bg-[#181C24] px-2 py-1 font-semibold text-[#F3E6C9]"
                    >
                      {lang === 'th' ? 'ยกเลิก' : 'CANCEL'}
                    </button>
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  className={`border px-2 py-1 text-[10px] ${
                    feedback.kind === 'ok'
                      ? 'border-emerald-500 bg-emerald-950/60 text-emerald-200'
                      : 'border-[#8F3138] bg-[#8F3138]/30 text-rose-200'
                  }`}
                >
                  {feedback.text}
                </div>
              )}
            </div>

            {/* Action Buttons Footer */}
            <div className="grid shrink-0 grid-cols-2 gap-1.5 border-t border-[#303641] bg-[#181C24] p-2">
              {isEquippedHere ? (
                <button
                  type="button"
                  onClick={() => handleUnequip(selectedInstance.instanceId)}
                  className="col-span-2 cursor-pointer border border-[#8F3138] bg-[#8F3138]/30 px-3 py-1.5 text-[10px] font-bold text-[#F3E6C9] hover:bg-[#8F3138]/50"
                >
                  {lang === 'th' ? 'ถอดการ์ด' : 'UNEQUIP CARD'}
                </button>
              ) : (
                <button
                  type="button"
                  data-action="equip-signature-card"
                  disabled={!isOwned || !compat.compatible}
                  onClick={() => handleEquip(false)}
                  className="col-span-2 cursor-pointer border border-[#C9A353] bg-[#C9A353] px-3 py-1.5 text-[10px] font-bold text-[#0C0E12] hover:bg-[#dfc078] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {assignedCard
                    ? equippedElsewhereRider
                      ? lang === 'th'
                        ? 'ย้ายและเปลี่ยนการ์ด'
                        : 'TRANSFER & REPLACE'
                      : lang === 'th'
                        ? 'เปลี่ยนการ์ด'
                        : 'REPLACE CARD'
                    : equippedElsewhereRider
                      ? lang === 'th'
                        ? 'ย้ายมาติดตั้ง'
                        : 'TRANSFER & EQUIP'
                      : lang === 'th'
                        ? 'ติดตั้งการ์ด'
                        : 'EQUIP CARD'}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setUpgradeMats({});
                  setActiveSubModal('UPGRADE');
                }}
                disabled={selectedInstance.level >= CARD_PROGRESSION_CONFIG.maxLevel}
                className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-1.5 text-[9px] font-bold text-[#F3E6C9] hover:border-[#C9A353] disabled:opacity-40"
              >
                {lang === 'th' ? 'อัปเลเวล' : 'UPGRADE'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedSacrificeIds([]);
                  setActiveSubModal('RANKUP');
                }}
                disabled={selectedInstance.rank >= CARD_PROGRESSION_CONFIG.maxRank}
                className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-1.5 text-[9px] font-bold text-[#F3E6C9] hover:border-[#C9A353] disabled:opacity-40"
              >
                {lang === 'th' ? 'เลื่อนขั้น (R)' : 'RANK UP'}
              </button>
              <button
                type="button"
                onClick={handleToggleLock}
                className="col-span-2 cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[9px] font-semibold text-[#C9A353] hover:border-[#C9A353]"
              >
                {selectedInstance.locked
                  ? lang === 'th'
                    ? 'ปลดล็อกการ์ด'
                    : 'UNLOCK CARD'
                  : lang === 'th'
                    ? 'ล็อกการ์ดป้องกันการใช้ซ้ำ'
                    : 'LOCK CARD'}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-[#9299A6]">
            {lang === 'th' ? 'เลือกการ์ดเพื่อดูรายละเอียด' : 'Select a Signature Card to inspect.'}
          </div>
        )}
      </aside>

      {/* SUB-MODAL: UPGRADE CARD LEVEL */}
      {activeSubModal === 'UPGRADE' && selectedInstance && selectedDef && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-3"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md border-2 border-[#C9A353] bg-[#181C24] p-4 text-xs text-[#F3E6C9]">
            <div className="mb-3 flex items-center justify-between border-b border-[#303641] pb-2">
              <h3 className="font-pixel text-[11px] text-[#C9A353]">
                {lang === 'th' ? 'อัปเกรดเลเวลการ์ด' : 'UPGRADE CARD LEVEL'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveSubModal('NONE')}
                className="cursor-pointer border border-[#303641] px-2 py-0.5 text-[10px]"
              >
                {lang === 'th' ? 'ปิด' : 'CLOSE'}
              </button>
            </div>
            <div className="space-y-2">
              <div className="text-[11px] text-[#C2C8D4] tabular-nums">
                Lv.{selectedInstance.level} →{' '}
                <strong className="text-emerald-400">
                  Lv.{upgradePreview?.toLevel ?? selectedInstance.level}
                </strong>{' '}
                (EXP: {selectedInstance.currentExp}/{getCardExpRequiredForNextLevel(selectedInstance.level)})
              </div>
              {upgradePreview && (
                <div className="grid grid-cols-3 gap-1.5 border border-[#303641] bg-[#0C0E12]/70 p-2 text-center text-[10px] tabular-nums">
                  <div>
                    <div className="text-[8px] text-[#9299A6]">HP</div>
                    <div>
                      {upgradePreview.beforeStats.hp} →{' '}
                      <span className="text-emerald-400">{upgradePreview.afterStats.hp}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[#9299A6]">ATK</div>
                    <div>
                      {upgradePreview.beforeStats.attack} →{' '}
                      <span className="text-emerald-400">{upgradePreview.afterStats.attack}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[8px] text-[#9299A6]">DEF</div>
                    <div>
                      {upgradePreview.beforeStats.defense} →{' '}
                      <span className="text-emerald-400">{upgradePreview.afterStats.defense}</span>
                    </div>
                  </div>
                </div>
              )}
              <div className="border border-[#303641] bg-[#0C0E12]/50 p-2 text-[9px] text-[#C2C8D4]">
                <span className="font-bold text-[#C9A353]">
                  {selectedDef.passiveEffect.localizedName[lang]}:
                </span>{' '}
                {selectedDef.passiveEffect.localizedDescription
                  ? selectedDef.passiveEffect.localizedDescription[lang]
                  : formatCardModifiersSummary(
                      selectedDef.passiveEffect.valuesByRank[selectedInstance.rank - 1],
                      lang
                    ).join(' · ')}
              </div>
              {CARD_EXP_MATERIAL_ORDER.map((matId) => {
                const owned = getInventoryItemCount(inventory, matId);
                const qty = upgradeMats[matId] ?? 0;
                const label =
                  matId === 'card_data_basic'
                    ? lang === 'th'
                      ? 'ข้อมูลการ์ด (พื้นฐาน) +150'
                      : 'Basic Card Data (+150)'
                    : matId === 'card_data_advanced'
                      ? lang === 'th'
                        ? 'ข้อมูลการ์ด (ขั้นสูง) +600'
                        : 'Adv. Card Data (+600)'
                      : lang === 'th'
                        ? 'ข้อมูลการ์ด (พรีเมียม) +2,400'
                        : 'Prem. Card Data (+2,400)';
                return (
                  <div key={matId} className="flex items-center justify-between border border-[#303641] bg-[#0C0E12] px-2.5 py-2">
                    <div>
                      <div className="text-[10px] font-semibold">{label}</div>
                      <div className="text-[9px] text-[#9299A6] tabular-nums">
                        {lang === 'th' ? 'มีอยู่:' : 'Owned:'} {owned}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <button
                        type="button"
                        onClick={() =>
                          setUpgradeMats((prev) => ({
                            ...prev,
                            [matId]: Math.max(0, (prev[matId] ?? 0) - 1),
                          }))
                        }
                        className="h-6 w-6 cursor-pointer border border-[#303641] bg-[#181C24]"
                      >
                        -
                      </button>
                      <span className="w-6 text-center font-bold">{qty}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setUpgradeMats((prev) => ({
                            ...prev,
                            [matId]: Math.min(owned, (prev[matId] ?? 0) + 1),
                          }))
                        }
                        className="h-6 w-6 cursor-pointer border border-[#303641] bg-[#181C24]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center justify-between pt-1 text-[10px] tabular-nums">
                <span className="text-[#9299A6]">Gold: {inventory.gold.toLocaleString()}</span>
                <span className="font-bold text-[#C9A353]">
                  Cost: {(upgradePreview?.goldCost ?? 0).toLocaleString()} Gold
                </span>
              </div>
              <button
                type="button"
                disabled={!upgradePreview || upgradePreview.expGained <= 0 || inventory.gold < upgradePreview.goldCost}
                onClick={handleCommitUpgrade}
                className="mt-2 w-full cursor-pointer border border-[#C9A353] bg-[#C9A353] py-2 font-bold text-[#0C0E12] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {lang === 'th' ? 'ยืนยันอัปเกรด' : 'CONFIRM UPGRADE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-MODAL: RANK UP (DUPLICATE COPIES) */}
      {activeSubModal === 'RANKUP' && selectedInstance && selectedDef && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-3"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md border-2 border-[#C9A353] bg-[#181C24] p-4 text-xs text-[#F3E6C9]">
            <div className="mb-3 flex items-center justify-between border-b border-[#303641] pb-2">
              <h3 className="font-pixel text-[11px] text-[#C9A353]">
                {lang === 'th' ? 'เลื่อนขั้นการ์ด (RANK UP)' : 'RANK UP CARD'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveSubModal('NONE')}
                className="cursor-pointer border border-[#303641] px-2 py-0.5 text-[10px]"
              >
                {lang === 'th' ? 'ปิด' : 'CLOSE'}
              </button>
            </div>
            <div className="mb-2 text-[10px] text-[#C2C8D4]">
              R{selectedInstance.rank} →{' '}
              <strong className="text-emerald-400">
                R{Math.min(CARD_PROGRESSION_CONFIG.maxRank, selectedInstance.rank + selectedSacrificeIds.length)}
              </strong>{' '}
              ({lang === 'th' ? 'เลือกการ์ดซ้ำที่ปลดล็อกและไม่ได้ติดตั้ง' : 'Select unlocked, unequipped duplicates'})
            </div>
            <div className="max-h-52 space-y-1.5 overflow-y-auto">
              {duplicateCandidates.length === 0 ? (
                <div className="py-6 text-center text-[#9299A6]">
                  {lang === 'th' ? 'ไม่มีการ์ดซ้ำสำหรับเลื่อนขั้น' : 'No duplicate copies available.'}
                </div>
              ) : (
                duplicateCandidates.map((dup) => {
                  const blocked = dup.locked || Boolean(dup.assignedRiderId);
                  const checked = selectedSacrificeIds.includes(dup.instanceId);
                  return (
                    <button
                      key={dup.instanceId}
                      type="button"
                      disabled={blocked}
                      onClick={() => {
                        setSelectedSacrificeIds((prev) =>
                          prev.includes(dup.instanceId)
                            ? prev.filter((id) => id !== dup.instanceId)
                            : prev.length < CARD_PROGRESSION_CONFIG.maxRank - selectedInstance.rank
                              ? [...prev, dup.instanceId]
                              : prev
                        );
                      }}
                      className={`flex w-full items-center justify-between border px-2.5 py-2 text-left text-[10px] ${
                        checked
                          ? 'border-[#C9A353] bg-[#C9A353]/20'
                          : 'border-[#303641] bg-[#0C0E12]'
                      } ${blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                    >
                      <span>
                        {selectedDef.localizedName[lang]} · Lv.{dup.level} · R{dup.rank}
                      </span>
                      <span className="text-[9px] text-[#C9A353]">
                        {dup.locked
                          ? lang === 'th'
                            ? 'ล็อกอยู่'
                            : 'LOCKED'
                          : dup.assignedRiderId
                            ? lang === 'th'
                              ? 'ติดตั้งอยู่'
                              : 'EQUIPPED'
                            : checked
                              ? '✓'
                              : '+'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <button
              type="button"
              disabled={selectedSacrificeIds.length === 0}
              onClick={handleCommitRankUp}
              className="mt-3 w-full cursor-pointer border border-[#C9A353] bg-[#C9A353] py-2 font-bold text-[#0C0E12] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {lang === 'th' ? 'ยืนยันเลื่อนขั้น' : 'CONFIRM RANK UP'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
