/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo, useRef, useState } from 'react';
import { AttributeIcon } from '../AttributeIcon';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { RarityFrame } from '../RarityFrame';
import { RARITIES, RIDER_BY_ID } from '../riderDatabase';
import type { PlayerRosterSaveData } from '../riderDatabase';
import {
  UNIVERSAL_RIDER_CARD_ID,
  getInventoryItemCount,
} from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { LanguageToggle, useLanguage } from '../i18n';
import {
  calculateBannerDropRates,
  getActiveSummonBanners,
} from './summonRegistry';
import {
  executeSummonTransaction,
  generateSummonTransactionId,
  getBannerPityState,
} from './summonEngine';
import type { SummonReceipt } from './summonTypes';
import { SummonCinematicOverlay } from './SummonCinematicOverlay';

export interface SummonScreenProps {
  roster: PlayerRosterSaveData;
  inventory: PlayerInventoryState;
  /** Atomic commit handler — MUST persist both roster and inventory or reject cleanly. */
  onCommitSummon: (
    nextRoster: PlayerRosterSaveData,
    nextInventory: PlayerInventoryState
  ) => { ok: boolean; error?: string };
  onInspectRider?: (riderId: string) => void;
  onBack: () => void;
  onHome: () => void;
}

type ActiveSummonModal =
  | null
  | { kind: 'rates' }
  | { kind: 'guarantee' }
  | { kind: 'history' }
  | { kind: 'result'; receipt: SummonReceipt };

export default function SummonScreen({
  roster,
  inventory,
  onCommitSummon,
  onInspectRider,
  onBack,
  onHome,
}: SummonScreenProps) {
  const { lang } = useLanguage();
  const banners = useMemo(() => getActiveSummonBanners(), []);
  const [selectedBannerId, setSelectedBannerId] = useState<string>(
    () => banners[0]?.bannerId ?? ''
  );
  const [showcaseIndex, setShowcaseIndex] = useState(0);
  const [activeModal, setActiveModal] = useState<ActiveSummonModal>(null);
  const [cinematicReceipt, setCinematicReceipt] = useState<SummonReceipt | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const txLockRef = useRef(false);

  const activeBanner = useMemo(
    () => banners.find((b) => b.bannerId === selectedBannerId) ?? banners[0] ?? null,
    [banners, selectedBannerId]
  );

  const pity = useMemo(
    () => (activeBanner ? getBannerPityState(inventory, activeBanner.bannerId) : null),
    [inventory, activeBanner]
  );

  const ticketCount = activeBanner
    ? getInventoryItemCount(inventory, activeBanner.ticketItemId)
    : 0;

  const dropRates = useMemo(
    () => (activeBanner ? calculateBannerDropRates(activeBanner) : null),
    [activeBanner]
  );

  const historyList = useMemo(() => {
    const raw = inventory.summonState?.history ?? [];
    return [...raw].reverse();
  }, [inventory.summonState?.history]);

  const showcaseRiderId =
    activeBanner?.showcaseRiderIds[showcaseIndex % (activeBanner.showcaseRiderIds.length || 1)] ??
    activeBanner?.eligibleRiderIds[0];
  const showcaseRider = showcaseRiderId ? RIDER_BY_ID[showcaseRiderId] : null;

  const handleSummon = (quantity: 1 | 10) => {
    if (!activeBanner || txLockRef.current || cinematicReceipt) return;
    const cost = quantity === 10 ? activeBanner.multiCost : activeBanner.singleCost;
    if (ticketCount < cost) {
      setErrorMsg(
        lang === 'th'
          ? `ตั๋วไม่เพียงพอ (ต้องใช้ ${cost} ใบ มีอยู่ ${ticketCount} ใบ)`
          : `Insufficient tickets (requires ${cost}, owned ${ticketCount}).`
      );
      return;
    }

    txLockRef.current = true;
    setErrorMsg(null);
    try {
      const txId = generateSummonTransactionId(activeBanner.bannerId);
      const tx = executeSummonTransaction(roster, inventory, {
        transactionId: txId,
        bannerId: activeBanner.bannerId,
        quantity,
      });

      if (!tx.ok) {
        setErrorMsg(tx.message);
        return;
      }

      const persisted = onCommitSummon(tx.nextRoster, tx.nextInventory);
      if (!persisted.ok) {
        setErrorMsg(persisted.error ?? 'Failed to save summon transaction.');
        return;
      }

      // Present committed result via cinematic reveal (animation never affects outcome)
      setCinematicReceipt(tx.receipt);
    } finally {
      txLockRef.current = false;
    }
  };

  if (!activeBanner || !pity || !dropRates) {
    return (
      <section className="flex h-[100dvh] w-full flex-col items-center justify-center bg-[#12151B] p-6 text-[#F3E6C9]">
        <p className="text-sm text-[#9299A6]">
          {lang === 'th' ? 'ไม่มีตู้อัญเชิญที่เปิดให้บริการ' : 'No active summon banners available.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 cursor-pointer border border-[#C9A353] bg-[#C9A353] px-4 py-2 text-xs font-bold text-[#0C0E12]"
        >
          {lang === 'th' ? 'ย้อนกลับ' : 'BACK'}
        </button>
      </section>
    );
  }

  const ssrProgressPct = Math.min(
    100,
    Math.round((pity.pullsSinceSsr / activeBanner.guarantee.ssrGuaranteeThreshold) * 100)
  );
  const urProgressPct = Math.min(
    100,
    Math.round((pity.pullsSinceUr / activeBanner.guarantee.urHardPityThreshold) * 100)
  );

  return (
    <section
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#12151B] text-[#F3E6C9]"
      style={{
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      aria-label={lang === 'th' ? 'ระบบอัญเชิญไรเดอร์' : 'Summon Recruitment'}
      data-testid="summon-screen"
    >
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#303641] bg-[#181C24] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2.5 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
          >
            {lang === 'th' ? '← กลับ' : '← BACK'}
          </button>
          <div className="min-w-0">
            <h1 className="font-pixel truncate text-[11px] tracking-[0.06em] text-[#C9A353] sm:text-xs">
              {lang === 'th' ? 'อัญเชิญไรเดอร์' : 'SUMMON RECRUITMENT'}
            </h1>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div
            className="flex items-center gap-1.5 border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] tabular-nums"
            data-testid="summon-ticket-balance"
          >
            <ProgressionItemIcon itemId={activeBanner.ticketItemId} className="h-4 w-4" />
            <span className="font-bold text-[#F3E6C9]">{ticketCount.toLocaleString()}</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal({ kind: 'rates' })}
            className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
          >
            {lang === 'th' ? 'อัตราออก' : 'RATES'}
          </button>
          <button
            type="button"
            onClick={() => setActiveModal({ kind: 'guarantee' })}
            className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
          >
            {lang === 'th' ? 'การันตี' : 'PITY'}
          </button>
          <button
            type="button"
            onClick={() => setActiveModal({ kind: 'history' })}
            className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
          >
            {lang === 'th' ? 'ประวัติ' : 'HISTORY'}
          </button>
          <LanguageToggle />
          <button
            type="button"
            onClick={onHome}
            className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2.5 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
          >
            {lang === 'th' ? 'หน้าหลัก' : 'HOME'}
          </button>
        </div>
      </header>

      {/* Main Landscape Body: Left Banner Selector | Center Showcase */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* LEFT: Banner Rail */}
        <aside className="flex w-[148px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-[#303641] bg-[#141820] p-2 sm:w-[196px]">
          {banners.map((banner) => {
            const active = banner.bannerId === activeBanner.bannerId;
            const thumbRider = RIDER_BY_ID[banner.showcaseRiderIds[0] ?? ''];
            const qty = getInventoryItemCount(inventory, banner.ticketItemId);
            return (
              <button
                key={banner.bannerId}
                type="button"
                data-banner-tab={banner.bannerId}
                onClick={() => {
                  setSelectedBannerId(banner.bannerId);
                  setShowcaseIndex(0);
                  setErrorMsg(null);
                }}
                className={`relative flex w-full cursor-pointer items-center gap-2 border p-2 text-left transition-colors ${
                  active
                    ? 'border-[#C9A353] bg-[#C9A353]/15'
                    : 'border-[#303641] bg-[#181C24] hover:border-[#C9A353]/60'
                }`}
              >
                {active && (
                  <span
                    className="absolute inset-y-0 left-0 w-[3px]"
                    style={{ backgroundColor: banner.accentColor }}
                  />
                )}
                <div className="h-11 w-11 shrink-0 overflow-hidden border border-[#303641] bg-[#0C0E12]">
                  {thumbRider?.assets.fullArt && (
                    <img
                      src={thumbRider.assets.fullArt}
                      alt={thumbRider.name}
                      draggable={false}
                      className="pixel-art h-full w-full object-cover object-top"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-bold text-[#F3E6C9]">
                    {banner.localizedName[lang]}
                  </div>
                  <div className="mt-0.5 truncate text-[9px] text-[#9299A6]">
                    {banner.type === 'FEATURED'
                      ? lang === 'th'
                        ? 'เรตอัปพิเศษ'
                        : 'FEATURED'
                      : lang === 'th'
                        ? 'ถาวร'
                        : 'PERMANENT'}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[9px] font-semibold text-[#C9A353] tabular-nums">
                    <ProgressionItemIcon itemId={banner.ticketItemId} className="h-3 w-3" />
                    <span>{qty}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* CENTER: Showcase Artwork + Featured Strip + Pity Bars */}
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#12151B]">
          {/* Subtle Controlled Ambient Glow */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 66% 46%, ${activeBanner.accentColor}26, transparent 58%)`,
            }}
            aria-hidden="true"
          />

          <div className="relative z-10 flex min-h-0 flex-1 items-center justify-between gap-4 overflow-hidden px-4 py-2 sm:px-6">
            {/* Banner Text & Pity Telemetry */}
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 overflow-y-auto pr-2">
              <div>
                <div
                  className="text-[10px] font-semibold uppercase tracking-[0.14em]"
                  style={{ color: activeBanner.accentColor }}
                >
                  {activeBanner.localizedSubtitle[lang]}
                </div>
                <h2 className="font-pixel mt-1 text-sm leading-snug text-[#F3E6C9] sm:text-lg">
                  {activeBanner.localizedName[lang]}
                </h2>
                <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-[#C2C8D4]">
                  {activeBanner.localizedDescription[lang]}
                </p>
              </div>

              {/* Showcase Switcher Chips */}
              {activeBanner.showcaseRiderIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeBanner.showcaseRiderIds.map((rid, idx) => {
                    const r = RIDER_BY_ID[rid];
                    if (!r) return null;
                    const active = idx === showcaseIndex % activeBanner.showcaseRiderIds.length;
                    return (
                      <button
                        key={rid}
                        type="button"
                        onClick={() => setShowcaseIndex(idx)}
                        className={`flex cursor-pointer items-center gap-1.5 border px-2 py-1 text-[10px] font-semibold ${
                          active
                            ? 'border-[#C9A353] bg-[#C9A353]/20 text-[#F3E6C9]'
                            : 'border-[#303641] bg-[#181C24]/80 text-[#9299A6] hover:text-[#F3E6C9]'
                        }`}
                      >
                        <AttributeIcon attribute={r.attribute} size="sm" />
                        <span>{r.name}</span>
                        <span className="text-[9px] text-[#C9A353]">{r.rarity}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Transparent Guarantee / Pity Counters */}
              <div className="max-w-sm space-y-2 border border-[#303641] bg-[#0C0E12]/75 p-2.5">
                <div className="flex items-center justify-between text-[10px] tabular-nums">
                  <span className="text-[#9299A6]">
                    {lang === 'th' ? 'การันตี SSR+ (ทุก 10 ครั้ง)' : 'SSR+ Guarantee (10)'}
                  </span>
                  <span className="font-bold text-[#F3E6C9]">
                    {pity.pullsSinceSsr} / {activeBanner.guarantee.ssrGuaranteeThreshold}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#181C24]">
                  <div
                    className="h-full bg-[#D4A43F]"
                    style={{ width: `${ssrProgressPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[10px] tabular-nums">
                  <span className="text-[#9299A6]">
                    {lang === 'th' ? 'การันตี UR สูงสุด (50 ครั้ง)' : 'UR Guarantee (50)'}
                  </span>
                  <span className="font-bold text-[#C9A353]">
                    {pity.pullsSinceUr} / {activeBanner.guarantee.urHardPityThreshold}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#181C24]">
                  <div
                    className="h-full bg-[#B91C32]"
                    style={{ width: `${urProgressPct}%` }}
                  />
                </div>

                {activeBanner.guarantee.enableFeaturedUrGuarantee && (
                  <div className="pt-0.5 text-[9px] font-semibold text-[#C9A353]">
                    {pity.urFeaturedGuaranteed
                      ? lang === 'th'
                        ? 'UR ครั้งถัดไป: การันตีตัวหน้าตู้ 100%'
                        : 'Next UR: GUARANTEED Featured Rider'
                      : lang === 'th'
                        ? 'UR หน้าตู้: โอกาส 70% (ถ้าหลุดเรต ครั้งต่อไปการันตี)'
                        : 'Featured UR: 70% chance (off-banner guarantees next UR)'}
                  </div>
                )}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="max-w-sm border border-[#8F3138] bg-[#8F3138]/30 px-2.5 py-1.5 text-[10px] text-rose-100"
                >
                  {errorMsg}
                </div>
              )}
            </div>

            {/* Large Frameless Rider Artwork */}
            {showcaseRider?.assets.fullArt && (
              <div className="hidden h-full max-h-[68vh] w-[42%] max-w-[340px] shrink-0 items-end justify-center sm:flex">
                <img
                  src={showcaseRider.assets.fullArt}
                  alt={showcaseRider.fullName}
                  draggable={false}
                  className="pixel-art h-full w-full object-contain object-bottom drop-shadow-[0_12px_28px_rgba(0,0,0,0.75)] select-none"
                />
              </div>
            )}
          </div>

          {/* BOTTOM ACTION BAR: SUMMON ×1 / SUMMON ×10 */}
          <footer className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-t border-[#303641] bg-[#181C24] px-4 py-2.5">
            <div className="hidden items-center gap-2 text-[10px] text-[#9299A6] sm:flex tabular-nums">
              <span>
                {lang === 'th' ? 'สุ่มสะสมทั้งหมด:' : 'Total pulls:'}{' '}
                <strong className="text-[#F3E6C9]">{pity.totalPulls}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {lang === 'th' ? 'UR:' : 'UR:'} {dropRates.rarityPercents.UR ?? 0}%
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {lang === 'th' ? 'SSR:' : 'SSR:'} {dropRates.rarityPercents.SSR ?? 0}%
              </span>
            </div>

            <div className="ml-auto flex items-center gap-2.5">
              <button
                type="button"
                data-action="summon-1"
                disabled={ticketCount < activeBanner.singleCost}
                onClick={() => handleSummon(1)}
                className="flex cursor-pointer items-center gap-2 border border-[#303641] bg-[#12151B] px-4 py-2 text-xs font-bold text-[#F3E6C9] hover:border-[#C9A353] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span>{lang === 'th' ? 'อัญเชิญ ×1' : 'SUMMON ×1'}</span>
                <span className="inline-flex items-center gap-1 border-l border-[#303641] pl-2 text-[10px] text-[#C9A353] tabular-nums">
                  <ProgressionItemIcon itemId={activeBanner.ticketItemId} className="h-3.5 w-3.5" />
                  {activeBanner.singleCost}
                </span>
              </button>

              <button
                type="button"
                data-action="summon-10"
                disabled={ticketCount < activeBanner.multiCost}
                onClick={() => handleSummon(10)}
                className="flex cursor-pointer items-center gap-2 border border-[#C9A353] bg-[#C9A353] px-4 py-2 text-xs font-bold text-[#0C0E12] hover:bg-[#dfc078] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span>{lang === 'th' ? 'อัญเชิญ ×10' : 'SUMMON ×10'}</span>
                <span className="inline-flex items-center gap-1 border-l border-[#0C0E12]/30 pl-2 text-[10px] tabular-nums">
                  <ProgressionItemIcon itemId={activeBanner.ticketItemId} className="h-3.5 w-3.5" />
                  {activeBanner.multiCost}
                </span>
              </button>
            </div>
          </footer>
        </main>
      </div>

      {/* CINEMATIC REVEAL OVERLAY */}
      {cinematicReceipt && (
        <SummonCinematicOverlay
          results={cinematicReceipt.results}
          lang={lang}
          onComplete={() => {
            const done = cinematicReceipt;
            setCinematicReceipt(null);
            setActiveModal({ kind: 'result', receipt: done });
          }}
        />
      )}

      {/* MODALS: Rates / Pity / History / Result Summary */}
      {activeModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModal(null);
          }}
        >
          <div className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden border-2 border-[#C9A353] bg-[#181C24] text-[#F3E6C9]">
            <header className="flex shrink-0 items-center justify-between border-b border-[#303641] bg-[#12151B] px-4 py-2.5">
              <h3 className="font-pixel text-xs text-[#C9A353]">
                {activeModal.kind === 'rates'
                  ? lang === 'th'
                    ? 'อัตราการดรอป (DROP RATES)'
                    : 'DROP RATES'
                  : activeModal.kind === 'guarantee'
                    ? lang === 'th'
                      ? 'ระบบการันตี (GUARANTEE)'
                      : 'GUARANTEE & PITY RULES'
                    : activeModal.kind === 'history'
                      ? lang === 'th'
                        ? 'ประวัติการอัญเชิญ'
                        : 'SUMMON HISTORY'
                      : lang === 'th'
                        ? `สรุปผลการอัญเชิญ (${activeModal.receipt.quantity} ครั้ง)`
                        : `SUMMON RESULTS (×${activeModal.receipt.quantity})`}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="cursor-pointer border border-[#303641] bg-[#181C24] px-2.5 py-1 text-[10px] font-semibold text-[#F3E6C9]"
              >
                {lang === 'th' ? 'ปิด' : 'CLOSE'}
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
              {activeModal.kind === 'rates' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    {(['UR', 'SSR', 'SR'] as const).map((tier) => (
                      <div
                        key={tier}
                        className="border border-[#303641] bg-[#0C0E12] p-2.5 text-center"
                      >
                        <div
                          className="font-pixel text-xs"
                          style={{ color: RARITIES[tier].primaryColor }}
                        >
                          {tier}
                        </div>
                        <div className="mt-1 text-sm font-bold text-[#F3E6C9]">
                          {(dropRates.rarityPercents[tier] ?? 0).toFixed(2)}%
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="text-right text-[10px] text-[#9299A6] tabular-nums">
                    {lang === 'th' ? 'ผลรวมความน่าจะเป็น:' : 'Total probability:'}{' '}
                    <strong className="text-emerald-400">
                      {dropRates.totalRarityPercent.toFixed(2)}%
                    </strong>
                  </div>
                  <div className="divide-y divide-[#303641]/60 border border-[#303641] bg-[#0C0E12]/60">
                    {dropRates.riderRates.map((rr) => (
                      <div
                        key={rr.riderId}
                        className="flex items-center justify-between px-3 py-1.5 text-[11px]"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="w-8 font-bold"
                            style={{ color: RARITIES[rr.rarity].primaryColor }}
                          >
                            {rr.rarity}
                          </span>
                          <span className="text-[#F3E6C9]">{rr.fullName}</span>
                          {rr.isFeatured && (
                            <span className="border border-[#C9A353] px-1 text-[8px] font-bold text-[#C9A353]">
                              UP
                            </span>
                          )}
                        </span>
                        <span className="font-semibold text-[#F3E6C9] tabular-nums">
                          {rr.ratePercent.toFixed(3)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeModal.kind === 'guarantee' && (
                <div className="space-y-3 text-[11px] leading-relaxed text-[#C2C8D4]">
                  <div className="border border-[#303641] bg-[#0C0E12] p-3">
                    <div className="font-semibold text-[#C9A353]">
                      {lang === 'th' ? 'การันตี SSR+ ทุก 10 ครั้ง' : 'SSR+ Guarantee (Every 10 Pulls)'}
                    </div>
                    <p className="mt-1">
                      {lang === 'th'
                        ? 'หากสุ่มติดต่อกัน 9 ครั้งไม่ได้รับ SSR หรือ UR ครั้งที่ 10 จะได้รับการันตีระดับ SSR ขึ้นไปทันที'
                        : 'If 9 consecutive pulls do not yield SSR or UR, the 10th pull guarantees at least SSR (UR chance remains active).'}
                    </p>
                  </div>
                  <div className="border border-[#303641] bg-[#0C0E12] p-3">
                    <div className="font-semibold text-[#C9A353]">
                      {lang === 'th' ? 'การันตี UR ทุก 50 ครั้ง' : 'UR Hard Pity (50 Pulls)'}
                    </div>
                    <p className="mt-1">
                      {lang === 'th'
                        ? 'หากสุ่มติดต่อกัน 49 ครั้งไม่ได้รับ UR ครั้งที่ 50 จะการันตี UR ทันที และรีเซ็ตตัวนับเป็น 0'
                        : 'Every 50th consecutive pull without a UR guarantees a UR Rider and resets the counter to 0.'}
                    </p>
                  </div>
                  <div className="border border-[#303641] bg-[#0C0E12] p-3">
                    <div className="font-semibold text-[#C9A353]">
                      {lang === 'th' ? 'นโยบายไรเดอร์ซ้ำ (Duplicate Policy)' : 'Duplicate Conversion Policy'}
                    </div>
                    <p className="mt-1">
                      {lang === 'th'
                        ? 'ไรเดอร์ที่ครอบครองอยู่แล้วจะไม่ถูกรีเซ็ตเลเวลหรืออุปกรณ์ และจะแปลงเป็น "การ์ดไรเดอร์ 1 ใบ" ในกระเป๋ารวม หากไรเดอร์ตัวนั้นมี 5★ สูงสุดแล้ว จะได้รับโบนัส "การ์ดอเนกประสงค์ 1 ใบ" เพิ่มเติม'
                        : 'Owned Riders never lose level, EXP, stars, skills, or gear. Duplicates grant +1 Rider Card in Universal Inventory. Duplicates of 5★ Max-Star Riders also grant +1 bonus Universal Rider Card.'}
                    </p>
                  </div>
                </div>
              )}

              {activeModal.kind === 'history' && (
                <div className="space-y-1.5">
                  {historyList.length === 0 ? (
                    <div className="py-8 text-center text-[#9299A6]">
                      {lang === 'th' ? 'ยังไม่มีประวัติการอัญเชิญ' : 'No summon history recorded yet.'}
                    </div>
                  ) : (
                    historyList.map((entry) => {
                      const r = RIDER_BY_ID[entry.riderId];
                      return (
                        <div
                          key={entry.entryId}
                          className="flex items-center justify-between gap-2 border border-[#303641] bg-[#0C0E12]/70 px-3 py-2 text-[11px]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="w-9 shrink-0 font-bold"
                              style={{ color: RARITIES[entry.rarity].primaryColor }}
                            >
                              {entry.rarity}
                            </span>
                            <span className="truncate font-semibold text-[#F3E6C9]">
                              {r?.fullName ?? entry.riderId}
                            </span>
                            {entry.isNew ? (
                              <span className="text-[9px] font-bold text-emerald-400">NEW</span>
                            ) : (
                              <span className="text-[9px] text-[#C9A353]">
                                +1 Card
                                {entry.overflowUniversalCardQuantity > 0
                                  ? ` +${entry.overflowUniversalCardQuantity} Univ`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[9px] text-[#9299A6] tabular-nums">
                            {new Date(entry.pulledAt).toLocaleString()}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {activeModal.kind === 'result' && (
                <div className="space-y-4">
                  <div
                    className={`grid gap-2 ${
                      activeModal.receipt.quantity === 1
                        ? 'mx-auto max-w-[160px] grid-cols-1'
                        : 'grid-cols-2 sm:grid-cols-5'
                    }`}
                    data-testid="summon-result-grid"
                  >
                    {activeModal.receipt.results.map((res) => {
                      const r = RIDER_BY_ID[res.riderId];
                      if (!r) return null;
                      return (
                        <button
                          key={`${activeModal.receipt.transactionId}_${res.drawIndex}`}
                          type="button"
                          onClick={() => {
                            if (onInspectRider) {
                              setActiveModal(null);
                              onInspectRider(res.riderId);
                            }
                          }}
                          className="cursor-pointer text-left transition-transform hover:scale-[1.02]"
                        >
                          <RarityFrame rarity={res.rarity} size="static" animated={false}>
                            <div className="flex flex-col items-center gap-1 bg-[#12151B] p-1.5 pb-4">
                              <div className="flex w-full items-center justify-between text-[8px] font-bold">
                                <span style={{ color: RARITIES[res.rarity].primaryColor }}>
                                  {res.rarity}
                                </span>
                                {res.isNew ? (
                                  <span className="text-emerald-400">NEW</span>
                                ) : (
                                  <span className="text-[#C9A353]">DUP</span>
                                )}
                              </div>
                              <div className="h-16 w-full overflow-hidden">
                                {r.assets.fullArt && (
                                  <img
                                    src={r.assets.fullArt}
                                    alt={r.name}
                                    draggable={false}
                                    className="pixel-art h-full w-full object-contain object-center"
                                  />
                                )}
                              </div>
                              <div className="w-full truncate text-center text-[10px] font-semibold text-[#F3E6C9]">
                                {r.name}
                              </div>
                              {!res.isNew && res.duplicateCardItemId && (
                                <div className="flex items-center gap-1 text-[8px] text-[#C9A353]">
                                  <ProgressionItemIcon
                                    itemId={res.duplicateCardItemId}
                                    className="h-3.5 w-3.5"
                                  />
                                  <span>+{res.duplicateCardQuantity}</span>
                                  {res.overflowUniversalCardQuantity > 0 && (
                                    <>
                                      <ProgressionItemIcon
                                        itemId={UNIVERSAL_RIDER_CARD_ID}
                                        className="h-3.5 w-3.5"
                                      />
                                      <span>+{res.overflowUniversalCardQuantity}</span>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </RarityFrame>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
