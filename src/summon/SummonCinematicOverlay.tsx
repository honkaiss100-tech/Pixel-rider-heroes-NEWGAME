/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { AttributeIcon } from '../AttributeIcon';
import { RarityFrame } from '../RarityFrame';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { RARITIES, RIDER_BY_ID } from '../riderDatabase';
import { ATTRIBUTE_LABELS_TH, CLASS_LABELS_TH } from '../i18n';
import type { Language } from '../i18n';
import { UNIVERSAL_RIDER_CARD_ID } from '../progression/itemDatabase';
import {
  CARD_CLASS_DISPLAY_LABELS,
  getSignatureCardById,
} from '../cards/signatureCardRegistry';
import { formatCardModifiersSummary } from '../cards/signatureCardEngine';
import {
  SignatureCardArt,
  SignatureCardBackArt,
} from '../cards/SignatureCardArt';
import type { SummonPullItemResult } from './summonTypes';

export type CinematicShot =
  | 'ACTIVATION'
  | 'CONVERGENCE'
  | 'RARITY_REVEAL'
  | 'SILHOUETTE'
  | 'CUT_IN'
  | 'CONFIRMED';

export interface SummonCinematicOverlayProps {
  results: readonly SummonPullItemResult[];
  lang: Language;
  /** Called once when all reveals complete or player clicks Skip All. */
  onComplete: () => void;
}

/**
 * Pure presentation layer for committed summon results (Riders & Signature Cards).
 * Never determines or modifies summon outcomes.
 * Auto-advances every shot with safe cleanup to prevent softlocks.
 */
export function SummonCinematicOverlay({
  results,
  lang,
  onComplete,
}: SummonCinematicOverlayProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [shot, setShot] = useState<CinematicShot>('ACTIVATION');
  const timersRef = useRef<number[]>([]);
  const completedRef = useRef(false);

  const reducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const currentResult = results[currentIndex] ?? null;
  const isCardReward = currentResult?.rewardKind === 'SIGNATURE_CARD' || Boolean(currentResult?.cardId);
  const rider = !isCardReward && currentResult ? RIDER_BY_ID[currentResult.riderId] : null;
  const cardDef = isCardReward && currentResult?.cardId ? getSignatureCardById(currentResult.cardId) : null;
  const rarityMeta = currentResult ? RARITIES[currentResult.rarity] : RARITIES.SR;
  const isHighRarity = currentResult?.rarity === 'UR' || currentResult?.rarity === 'SECRET';

  const clearTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  const finishAll = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearTimers();
    onComplete();
  };

  const advanceNext = () => {
    clearTimers();
    if (currentIndex + 1 < results.length) {
      setCurrentIndex((i) => i + 1);
    } else {
      finishAll();
    }
  };

  useEffect(() => {
    if (!currentResult) {
      finishAll();
      return;
    }

    clearTimers();

    if (reducedMotion) {
      setShot('CONFIRMED');
      const t = window.setTimeout(() => {
        if (currentIndex + 1 < results.length) setCurrentIndex((i) => i + 1);
        else finishAll();
      }, 2000);
      timersRef.current.push(t);
      return clearTimers;
    }

    const schedule = isHighRarity
      ? [
          { shot: 'ACTIVATION' as const, at: 0 },
          { shot: 'CONVERGENCE' as const, at: 600 },
          { shot: 'RARITY_REVEAL' as const, at: 1250 },
          { shot: 'SILHOUETTE' as const, at: 1900 },
          { shot: 'CUT_IN' as const, at: 2550 },
          { shot: 'CONFIRMED' as const, at: 3250 },
        ]
      : [
          { shot: 'ACTIVATION' as const, at: 0 },
          { shot: 'CONVERGENCE' as const, at: 380 },
          { shot: 'RARITY_REVEAL' as const, at: 800 },
          { shot: 'SILHOUETTE' as const, at: 1220 },
          { shot: 'CUT_IN' as const, at: 1650 },
          { shot: 'CONFIRMED' as const, at: 2050 },
        ];

    setShot('ACTIVATION');
    for (const step of schedule.slice(1)) {
      timersRef.current.push(window.setTimeout(() => setShot(step.shot), step.at));
    }
    const autoEndAt = isHighRarity ? 5400 : 3600;
    timersRef.current.push(window.setTimeout(advanceNext, autoEndAt));

    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, reducedMotion, results.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishAll();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (shot === 'CONFIRMED') advanceNext();
        else {
          clearTimers();
          setShot('CONFIRMED');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, currentIndex]);

  if (!currentResult || (!rider && !cardDef)) return null;

  const showSilhouette = shot === 'SILHOUETTE';
  const showFullReveal = shot === 'CUT_IN' || shot === 'CONFIRMED';
  const showDevice = shot === 'ACTIVATION' || shot === 'CONVERGENCE' || shot === 'RARITY_REVEAL';

  return (
    <div
      className="fixed inset-0 z-[120] flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0C0E12] text-[#F3E6C9]"
      role="dialog"
      aria-modal="true"
      aria-label={
        isCardReward
          ? lang === 'th'
            ? 'ฉากเปิดการ์ดประจำตัว'
            : 'Signature Card Reveal'
          : lang === 'th'
            ? 'ฉากอัญเชิญไรเดอร์'
            : 'Rider Summon Reveal'
      }
      data-testid="summon-cinematic-overlay"
      data-shot={shot}
      data-reward-kind={isCardReward ? 'SIGNATURE_CARD' : 'RIDER'}
      onClick={() => {
        if (shot === 'CONFIRMED') advanceNext();
        else {
          clearTimers();
          setShot('CONFIRMED');
        }
      }}
    >
      {/* Subtle Controlled Rarity Radial Wash */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          background:
            shot === 'ACTIVATION'
              ? 'radial-gradient(circle at 50% 50%, rgba(201,163,83,0.12), #0C0E12 68%)'
              : `radial-gradient(circle at 50% 48%, ${rarityMeta.primaryColor}38, #0C0E12 66%)`,
        }}
        aria-hidden="true"
      />

      {/* Top Controls Bar */}
      <div
        className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-4 py-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-[#C9A353] tabular-nums">
          <span>
            {currentIndex + 1} / {results.length}
          </span>
          <span className="border border-[#303641] bg-[#181C24] px-1.5 py-0.5 text-[9px] text-[#F3E6C9]">
            {isCardReward ? (lang === 'th' ? 'การ์ด' : 'CARD') : lang === 'th' ? 'ไรเดอร์' : 'RIDER'}
          </span>
          {currentResult.pityTriggered !== 'NONE' && (
            <span className="border border-[#C9A353] bg-[#C9A353]/20 px-1.5 py-0.5 text-[9px] text-[#F3E6C9]">
              {currentResult.pityTriggered === 'FEATURED_UR_GUARANTEE'
                ? lang === 'th'
                  ? 'การันตีหน้าตู้'
                  : 'FEATURED GUARANTEE'
                : currentResult.pityTriggered === 'UR_GUARANTEE'
                  ? lang === 'th'
                    ? 'การันตี UR'
                    : 'UR PITY'
                  : lang === 'th'
                    ? 'การันตี SSR+'
                    : 'SSR+ GUARANTEE'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {results.length > 1 && currentIndex + 1 < results.length && (
            <button
              type="button"
              onClick={advanceNext}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-3 py-1 text-[10px] font-semibold text-[#F3E6C9] hover:border-[#C9A353]"
            >
              {lang === 'th' ? 'ข้ามชิ้นนี้' : 'SKIP'}
            </button>
          )}
          <button
            type="button"
            onClick={finishAll}
            data-action="skip-all-summon"
            className="cursor-pointer border border-[#C9A353] bg-[#12151B] px-3 py-1 text-[10px] font-bold text-[#C9A353] hover:bg-[#C9A353] hover:text-[#0C0E12]"
          >
            {results.length > 1
              ? lang === 'th'
                ? 'ข้ามทั้งหมด'
                : 'SKIP ALL'
              : lang === 'th'
                ? 'ดูผลลัพธ์'
                : 'RESULT'}
          </button>
        </div>
      </div>

      {/* Center Stage */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-6">
        {/* SIGNATURE CARD REVEAL: Floating Card Back -> Convergence -> Flip Reveal */}
        {isCardReward && cardDef && (
          <>
            {(showDevice || showSilhouette) && (
              <div className="flex flex-col items-center justify-center gap-5">
                <div
                  className="transition-all duration-500"
                  style={{
                    transform:
                      shot === 'CONVERGENCE'
                        ? 'scale(0.92) rotate(-4deg)'
                        : shot === 'RARITY_REVEAL'
                          ? 'scale(1.06) rotate(0deg)'
                          : shot === 'SILHOUETTE'
                            ? 'scale(1.04) rotateY(90deg)'
                            : 'scale(1)',
                  }}
                >
                  <SignatureCardBackArt
                    accentColor={
                      shot === 'RARITY_REVEAL' || shot === 'SILHOUETTE'
                        ? rarityMeta.primaryColor
                        : '#C9A353'
                    }
                  />
                </div>
                <div
                  className="font-pixel text-[11px] uppercase tracking-[0.18em] transition-colors duration-300"
                  style={{
                    color:
                      shot === 'RARITY_REVEAL' || shot === 'SILHOUETTE'
                        ? rarityMeta.primaryColor
                        : '#F3E6C9',
                  }}
                >
                  {shot === 'ACTIVATION'
                    ? lang === 'th'
                      ? 'เรียกสัญญาณการ์ด...'
                      : 'CARD SIGNAL ACTIVATED'
                    : shot === 'CONVERGENCE'
                      ? lang === 'th'
                        ? 'ผนึกพลังงาน...'
                        : 'ENERGY CONVERGING'
                      : `${currentResult.rarity} ${cardDef.cardKind === 'GENERAL' ? 'GENERAL CARD' : 'SIGNATURE CARD'}`}
                </div>
              </div>
            )}

            {showFullReveal && (
              <div className="flex w-full max-w-3xl items-center justify-center gap-6 sm:gap-10">
                <div className="shrink-0 transition-transform duration-500">
                  <SignatureCardArt
                    cardId={cardDef.cardId}
                    size="xl"
                    mode="cinematic"
                    level={1}
                    rank={1}
                    lang={lang}
                  />
                </div>

                <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-fit">
                      <RarityFrame rarity={currentResult.rarity} size="static" animated={false}>
                        <span className="font-pixel block bg-[#12151B] px-3 py-1 text-xs font-bold text-[#F3E6C9]">
                          {currentResult.rarity}
                        </span>
                      </RarityFrame>
                    </div>
                    <span className="border border-[#C9A353] bg-[#0C0E12] px-2.5 py-1 text-[10px] font-bold text-[#C9A353]">
                      {CARD_CLASS_DISPLAY_LABELS[cardDef.requiredClass][lang]}
                    </span>
                    {currentResult.isNew ? (
                      <span className="border border-emerald-400 bg-emerald-950/70 px-2.5 py-1 text-[10px] font-bold text-emerald-200">
                        {lang === 'th' ? 'ใหม่!' : 'NEW'}
                      </span>
                    ) : (
                      <span className="border border-[#C9A353] bg-[#3B2E12]/80 px-2.5 py-1 text-[10px] font-bold text-[#F3E6C9]">
                        {lang === 'th' ? 'การ์ดซ้ำ (ใช้เลื่อนขั้นได้)' : 'DUPLICATE COPY'}
                      </span>
                    )}
                    {currentResult.isFeatured && (
                      <span className="border border-[#8F3138] bg-[#8F3138]/40 px-2 py-1 text-[10px] font-bold text-[#F3E6C9]">
                        {lang === 'th' ? 'หน้าตู้' : 'FEATURED'}
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold tracking-[0.14em] text-[#C9A353]">
                      {cardDef.localizedSubtitle[lang]}
                    </div>
                    <h2 className="font-pixel mt-1 text-base leading-snug text-[#F3E6C9] sm:text-xl">
                      {cardDef.localizedName[lang]}
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-[#C2C8D4]">
                      {formatCardModifiersSummary(cardDef.passiveEffect.valuesByRank[0], lang).map((m) => (
                        <span key={m} className="border border-[#303641] bg-[#181C24] px-2 py-0.5 text-[#F3E6C9]">
                          {m}
                        </span>
                      ))}
                    </div>
                    {cardDef.passiveEffect.localizedDescription && (
                      <p className="mt-2 max-w-sm text-[11px] leading-snug text-[#F3E6C9]/90">
                        {cardDef.passiveEffect.localizedDescription[lang]}
                      </p>
                    )}
                    {cardDef.signatureRiderId && RIDER_BY_ID[cardDef.signatureRiderId] && (
                      <div className="mt-2 text-[10px] text-[#FFE4A1]">
                        {lang === 'th' ? 'โบนัสประจำตัว:' : 'Signature Bonus:'}{' '}
                        {RIDER_BY_ID[cardDef.signatureRiderId].name}
                      </div>
                    )}
                  </div>

                  {shot === 'CONFIRMED' && (
                    <div className="pt-2 text-[10px] tracking-[0.12em] text-[#9299A6]">
                      {currentIndex + 1 < results.length
                        ? lang === 'th'
                          ? 'แตะหน้าจอเพื่อดูการ์ดถัดไป'
                          : 'TAP ANYWHERE FOR NEXT REVEAL'
                        : lang === 'th'
                          ? 'แตะหน้าจอเพื่อสรุปผล'
                          : 'TAP ANYWHERE FOR SUMMARY'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* RIDER REVEAL: Existing Signal Emblem -> Silhouette -> Cut-In -> Confirmed Rider */}
        {!isCardReward && rider && (
          <>
            {showDevice && (
              <div className="flex flex-col items-center justify-center gap-5">
                <div className="relative flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44">
                  <div
                    className="absolute inset-0 border-2 transition-all duration-500"
                    style={{
                      borderColor:
                        shot === 'RARITY_REVEAL' ? rarityMeta.primaryColor : '#C9A353',
                      transform:
                        shot === 'CONVERGENCE'
                          ? 'rotate(45deg) scale(0.88)'
                          : shot === 'RARITY_REVEAL'
                            ? 'rotate(45deg) scale(1.08)'
                            : 'rotate(45deg) scale(1)',
                      boxShadow:
                        shot === 'RARITY_REVEAL'
                          ? `0 0 28px ${rarityMeta.primaryColor}88`
                          : '0 0 14px rgba(201,163,83,0.28)',
                    }}
                  />
                  <div
                    className="absolute inset-4 border transition-all duration-500"
                    style={{
                      borderColor:
                        shot === 'RARITY_REVEAL' ? rarityMeta.highlightColor : '#303641',
                      transform: shot === 'CONVERGENCE' ? 'scale(0.75)' : 'scale(1)',
                    }}
                  />
                  <div className="flex h-16 w-16 items-center justify-center border-2 border-[#303641] bg-[#12151B]">
                    <span
                      className="font-pixel text-base font-bold transition-colors duration-300"
                      style={{
                        color:
                          shot === 'RARITY_REVEAL' ? rarityMeta.highlightColor : '#C9A353',
                      }}
                    >
                      {shot === 'RARITY_REVEAL' ? currentResult.rarity : 'PR'}
                    </span>
                  </div>
                </div>

                <div
                  className="font-pixel text-[11px] uppercase tracking-[0.18em] transition-colors duration-300"
                  style={{
                    color: shot === 'RARITY_REVEAL' ? rarityMeta.primaryColor : '#F3E6C9',
                  }}
                >
                  {shot === 'ACTIVATION'
                    ? lang === 'th'
                      ? 'เริ่มเชื่อมต่อสัญญาณ...'
                      : 'SIGNAL ACTIVATED'
                    : shot === 'CONVERGENCE'
                      ? lang === 'th'
                        ? 'รวมพลังงาน...'
                        : 'ENERGY CONVERGING'
                      : `${currentResult.rarity} SIGNAL DETECTED`}
                </div>
              </div>
            )}

            {(showSilhouette || showFullReveal) && (
              <div className="flex h-full max-h-[500px] w-full max-w-4xl items-center justify-center gap-6 sm:gap-10">
                <div className="relative flex h-full max-h-[72vh] w-[42%] max-w-[300px] shrink-0 items-center justify-center">
                  <div
                    className="relative h-full w-full"
                    style={{
                      filter: showSilhouette
                        ? 'brightness(0) drop-shadow(0 0 18px ' + rarityMeta.primaryColor + ')'
                        : 'drop-shadow(0 12px 24px rgba(0,0,0,0.65))',
                      transition: 'filter 380ms ease-out',
                    }}
                  >
                    {rider.assets.fullArt && (
                      <img
                        src={rider.assets.fullArt}
                        alt={rider.fullName}
                        draggable={false}
                        className="pixel-art h-full w-full select-none object-contain object-center"
                      />
                    )}
                  </div>
                </div>

                {showFullReveal && (
                  <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-fit">
                        <RarityFrame rarity={currentResult.rarity} size="static" animated={false}>
                          <span className="font-pixel block bg-[#12151B] px-3 py-1 text-xs font-bold text-[#F3E6C9]">
                            {currentResult.rarity}
                          </span>
                        </RarityFrame>
                      </div>
                      {currentResult.isNew ? (
                        <span className="border border-emerald-400 bg-emerald-950/70 px-2.5 py-1 text-[10px] font-bold tracking-wider text-emerald-200">
                          {lang === 'th' ? 'ใหม่!' : 'NEW'}
                        </span>
                      ) : (
                        <span className="border border-[#C9A353] bg-[#3B2E12]/80 px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#F3E6C9]">
                          {lang === 'th' ? 'ตัวซ้ำ' : 'DUPLICATE'}
                        </span>
                      )}
                      {currentResult.isFeatured && (
                        <span className="border border-[#8F3138] bg-[#8F3138]/40 px-2 py-1 text-[10px] font-bold text-[#F3E6C9]">
                          {lang === 'th' ? 'หน้าตู้' : 'FEATURED'}
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold tracking-[0.14em] text-[#C9A353]">
                        {rider.era} ERA
                      </div>
                      <h2 className="font-pixel mt-1 text-base leading-snug text-[#F3E6C9] sm:text-xl">
                        {rider.fullName}
                      </h2>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#C2C8D4]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#F3E6C9]">
                          <AttributeIcon attribute={rider.attribute} size="sm" />
                          {lang === 'th' ? ATTRIBUTE_LABELS_TH[rider.attribute] : rider.attribute}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {lang === 'th' ? CLASS_LABELS_TH[rider.class] : rider.class}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{rider.baseForm}</span>
                      </div>
                    </div>

                    {!currentResult.isNew && currentResult.duplicateCardItemId && (
                      <div className="flex flex-wrap items-center gap-2.5 border border-[#C9A353]/60 bg-[#181C24]/90 px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <ProgressionItemIcon
                            itemId={currentResult.duplicateCardItemId}
                            className="h-7 w-7"
                          />
                          <span className="text-xs font-bold text-[#F3E6C9] tabular-nums">
                            +{currentResult.duplicateCardQuantity}{' '}
                            {lang === 'th' ? 'การ์ดไรเดอร์' : 'Rider Card'}
                          </span>
                        </div>
                        {currentResult.overflowUniversalCardQuantity > 0 && (
                          <div className="flex items-center gap-1.5 border-l border-[#303641] pl-2.5">
                            <ProgressionItemIcon
                              itemId={UNIVERSAL_RIDER_CARD_ID}
                              className="h-7 w-7"
                            />
                            <span className="text-xs font-bold text-[#C9A353] tabular-nums">
                              +{currentResult.overflowUniversalCardQuantity}{' '}
                              {lang === 'th' ? 'การ์ดอเนกประสงค์ (5★)' : 'Universal Card (5★)'}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {shot === 'CONFIRMED' && (
                      <div className="pt-2 text-[10px] tracking-[0.12em] text-[#9299A6]">
                        {currentIndex + 1 < results.length
                          ? lang === 'th'
                            ? 'แตะหน้าจอเพื่อดูไรเดอร์ถัดไป'
                            : 'TAP ANYWHERE FOR NEXT REVEAL'
                          : lang === 'th'
                            ? 'แตะหน้าจอเพื่อสรุปผล'
                            : 'TAP ANYWHERE FOR SUMMARY'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
