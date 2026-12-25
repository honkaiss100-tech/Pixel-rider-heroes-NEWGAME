/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useMemo, useState } from 'react';
import {
  ATTRIBUTES,
  BATTLE_ANIMATION_STATES,
  BATTLE_SPRITE_SCALE_POLICY,
  BATCH_01_BATTLE_RIDER_IDS,
  RIDER_BY_ID,
  RIDER_CLASSES,
  getRiderBaseForm,
  resolveRiderBattleSprite,
} from './riderDatabase';
import type {
  BattleAnimationState,
  BattleFacingDirection,
} from './riderDatabase';
import { BattleSprite } from './BattleSprite';
import type { BattleSpriteAssetReport } from './BattleSprite';

export interface BattleSpriteLabScreenProps {
  onClose: () => void;
}

const SCALE_OPTIONS = [1, 2, 4] as const;
type ScaleOption = (typeof SCALE_OPTIONS)[number];

/**
 * Developer-only quality control preview for Phase 03.4.2-B.
 * Dark Premium Pixel RPG palette: #0C0E12, #181C24, #303642, #D4B477, #E8E9ED.
 * Completely separate from normal gameplay and main navigation.
 */
export default function BattleSpriteLabScreen({
  onClose,
}: BattleSpriteLabScreenProps) {
  const [scale, setScale] = useState<ScaleOption>(() => {
    if (typeof window !== 'undefined' && (window.innerWidth < 1100 || window.innerHeight <= 480)) {
      return 1;
    }
    return 2;
  });
  const [showBaseline, setShowBaseline] = useState(true);
  const [showBounds, setShowBounds] = useState(true);
  const [showAnchor, setShowAnchor] = useState(true);
  const [showChecker, setShowChecker] = useState(true);
  const [facing, setFacing] = useState<BattleFacingDirection>('right');
  const [selectedState, setSelectedState] = useState<BattleAnimationState>('idle');
  const [reports, setReports] = useState<Record<string, BattleSpriteAssetReport>>({});

  const batchRiders = useMemo(
    () =>
      BATCH_01_BATTLE_RIDER_IDS.map((id) => {
        const rider = RIDER_BY_ID[id];
        const baseForm = getRiderBaseForm(id);
        return { rider, baseForm };
      }).filter((entry) => Boolean(entry.rider)),
    []
  );

  const handleReport = useCallback((riderId: string, report: BattleSpriteAssetReport) => {
    setReports((prev) => {
      const existing = prev[riderId];
      if (
        existing &&
        existing.status === report.status &&
        existing.naturalWidth === report.naturalWidth &&
        existing.naturalHeight === report.naturalHeight &&
        existing.assetPath === report.assetPath
      ) {
        return prev;
      }
      return { ...prev, [riderId]: report };
    });
  }, []);

  const loadedCount = useMemo(
    () =>
      batchRiders.filter((entry) => reports[entry.rider.id]?.status === 'loaded').length,
    [batchRiders, reports]
  );

  const canvasPx = BATTLE_SPRITE_SCALE_POLICY.nativeReferenceWidth * scale;
  const baselineFromTopPx = Math.round(canvasPx * BATTLE_SPRITE_SCALE_POLICY.anchorY);
  const slotMinWidth = Math.max(156, canvasPx + 12);

  return (
    <section
      className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[#0C0E12] text-[#E8E9ED]"
      aria-label="Battle Sprite Lab — Heisei Batch 01"
    >
      {/* Compact Header Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#303642] bg-[#181C24] px-3 py-2 sm:px-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-pixel text-[10px] tracking-[0.05em] text-[#D4B477] sm:text-xs">
              BATTLE SPRITE LAB — HEISEI BATCH 01
            </h1>
            <span className="border border-[#303642] bg-[#0C0E12] px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#9299A6]">
              DEV QA
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#9299A6]">
            <span>KUUGA | AGITO | RYUKI | FAIZ | BLADE</span>
            <span className="text-[#303642]">·</span>
            <span className="tabular-nums text-[#E8E9ED]">
              Loaded {loadedCount}/{batchRiders.length}
            </span>
            <span className="text-[#303642]">·</span>
            <span className="tabular-nums">
              Anchor ({BATTLE_SPRITE_SCALE_POLICY.anchorX}, {BATTLE_SPRITE_SCALE_POLICY.anchorY})
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-3 py-1.5 font-pixel text-[9px] text-[#E8E9ED] hover:border-[#D4B477] hover:text-[#D4B477]"
        >
          EXIT LAB
        </button>
      </header>

      {/* Compact Controls Strip */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#303642] bg-[#12151B] px-3 py-1.5 sm:px-4">
        {/* Scale Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[10px] font-semibold tracking-wider text-[#9299A6]">
            SCALE
          </span>
          {SCALE_OPTIONS.map((opt) => {
            const active = scale === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setScale(opt)}
                aria-pressed={active}
                className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold tabular-nums ${
                  active
                    ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                    : 'border-[#303642] bg-[#181C24] text-[#E8E9ED] hover:border-[#D4B477]/70'
                }`}
              >
                {opt}× ({opt * 128}px)
              </button>
            );
          })}
        </div>

        {/* Overlay Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { label: 'Baseline', active: showBaseline, toggle: () => setShowBaseline((v) => !v) },
              { label: 'Bounds', active: showBounds, toggle: () => setShowBounds((v) => !v) },
              { label: 'Anchor', active: showAnchor, toggle: () => setShowAnchor((v) => !v) },
              { label: 'Checker', active: showChecker, toggle: () => setShowChecker((v) => !v) },
            ] as const
          ).map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.toggle}
              aria-pressed={btn.active}
              className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
                btn.active
                  ? 'border-[#D4B477] bg-[#222731] text-[#D4B477]'
                  : 'border-[#303642] bg-[#181C24] text-[#9299A6] hover:text-[#E8E9ED]'
              }`}
            >
              {btn.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setFacing((prev) => (prev === 'right' ? 'left' : 'right'))}
            aria-pressed={facing === 'left'}
            className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
              facing === 'left'
                ? 'border-[#45D9FF] bg-[#222731] text-[#45D9FF]'
                : 'border-[#303642] bg-[#181C24] text-[#E8E9ED] hover:border-[#45D9FF]/70'
            }`}
          >
            Facing: {facing === 'right' ? 'Right' : 'Mirror L'}
          </button>

          <label className="inline-flex items-center gap-1.5 border border-[#303642] bg-[#181C24] px-2 py-0.5 text-[10px]">
            <span className="text-[#9299A6]">State</span>
            <select
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value as BattleAnimationState)}
              className="cursor-pointer bg-[#181C24] text-[10px] font-semibold text-[#E8E9ED] focus:outline-none"
            >
              {BATTLE_ANIMATION_STATES.map((st) => (
                <option key={st} value={st} className="bg-[#181C24] text-[#E8E9ED]">
                  {st === 'idle' ? 'idle (Ready)' : `${st} (Reserved)`}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Scrollable Comparison Stage */}
      <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-4">
        <div
          className={`relative mx-auto w-max min-w-full border border-[#303642] ${
            showChecker ? 'sprite-lab-checker' : 'bg-[#0C0E12]'
          }`}
        >
          {/* Shared Horizontal Ground Baseline across all 5 Riders */}
          {showBaseline && (
            <div
              className="pointer-events-none absolute inset-x-0 z-10 border-t border-[#D4B477]"
              style={{ top: `${baselineFromTopPx + 12}px` }}
              aria-hidden="true"
            >
              <span className="absolute -top-4 left-2 bg-[#0C0E12]/90 px-1 text-[9px] font-semibold text-[#D4B477] tabular-nums">
                BASELINE Y={BATTLE_SPRITE_SCALE_POLICY.exportBaselineY}/512 ({BATTLE_SPRITE_SCALE_POLICY.nativeBaselineY}/128)
              </span>
            </div>
          )}

          <div className="flex flex-nowrap items-start justify-center gap-1 pt-3 pb-2">
            {batchRiders.map(({ rider, baseForm }) => {
              const report = reports[rider.id];
              const meta = resolveRiderBattleSprite(
                rider.id,
                baseForm?.formId ?? null,
                selectedState,
                { allowIdleFallback: false }
              );
              const statusLabel =
                selectedState !== 'idle'
                  ? 'RESERVED'
                  : report?.status === 'loaded'
                    ? 'LOADED'
                    : report?.status === 'error'
                      ? 'ERROR'
                      : report?.status === 'missing'
                        ? 'MISSING'
                        : 'LOADING';
              const statusColor =
                statusLabel === 'LOADED'
                  ? '#22C55E'
                  : statusLabel === 'RESERVED'
                    ? '#D4B477'
                    : statusLabel === 'LOADING'
                      ? '#45D9FF'
                      : '#EF4444';
              const mirrorNote = facing === 'left' && meta && !meta.mirrorAllowed;

              return (
                <div
                  key={rider.id}
                  className="flex shrink-0 flex-col items-center border-r border-[#303642]/50 last:border-r-0"
                  style={{ minWidth: `${slotMinWidth}px` }}
                >
                  {/* Sprite Canvas */}
                  <BattleSprite
                    riderId={rider.id}
                    formId={baseForm?.formId ?? null}
                    animationState={selectedState}
                    facing={facing}
                    scale={scale}
                    debug={true}
                    showCanvasBounds={showBounds}
                    showContentBounds={showBounds}
                    showAnchorMarker={showAnchor}
                    onAssetReport={(rep) => handleReport(rider.id, rep)}
                  />

                  {/* Compact Technical Metadata Panel */}
                  <div className="mt-2 w-full border-t border-[#303642] bg-[#181C24]/95 px-2.5 py-2 text-left text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-pixel text-[9px] text-[#E8E9ED]">
                        {String(rider.eraIndex).padStart(2, '0')}. {rider.name.toUpperCase()}
                      </span>
                      <span
                        className="border px-1 py-0.5 text-[8px] font-bold tracking-wider"
                        style={{
                          borderColor: statusColor,
                          color: statusColor,
                        }}
                      >
                        {statusLabel}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9px] text-[#9299A6]">
                      <span className="text-[#E8E9ED]">{rider.baseForm}</span>
                      <span>·</span>
                      <span className="text-[#D4B477]">{rider.rarity ?? 'TBD'}</span>
                      <span>·</span>
                      <span style={{ color: ATTRIBUTES[rider.attribute].color }}>
                        {ATTRIBUTES[rider.attribute].displayName}
                      </span>
                      <span>·</span>
                      <span>{RIDER_CLASSES[rider.class].displayName}</span>
                    </div>

                    <div className="mt-1.5 space-y-0.5 border-t border-[#303642]/70 pt-1 text-[9px] text-[#9299A6] tabular-nums">
                      <div className="flex justify-between gap-2">
                        <span>Dimensions</span>
                        <span className="text-[#E8E9ED]">
                          {report?.naturalWidth && report?.naturalHeight
                            ? `${report.naturalWidth}×${report.naturalHeight}`
                            : meta
                              ? `${meta.width}×${meta.height}`
                              : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>Bounds</span>
                        <span className="text-[#E8E9ED]">
                          {meta
                            ? `${meta.contentBounds.width}×${meta.contentBounds.height}`
                            : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>Facing</span>
                        <span className={mirrorNote ? 'text-[#D4B477]' : 'text-[#E8E9ED]'}>
                          {mirrorNote ? 'Mirror* (asym.)' : facing}
                        </span>
                      </div>
                      <div className="truncate text-[8px] text-[#9299A6]/85" title={rider.id}>
                        ID: {rider.id}
                      </div>
                      <div
                        className="truncate text-[8px] text-[#9299A6]/85"
                        title={baseForm?.formId ?? 'none'}
                      >
                        Form: {baseForm?.formId ?? 'none'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Concise Scale & Policy Footer Note */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-[#303642] bg-[#181C24] px-3 py-2 text-[10px] text-[#9299A6]">
          <span>
            Scale Policy: Uniform humanoid Battle Chibi proportions (Kuuga master ref). Boss,
            Tank, Rarity, HP, and ATK do not auto-scale sprite size.
          </span>
          <span>
            *Asymmetric weapons/belts marked{' '}
            <span className="text-[#D4B477]">mirrorAllowed: false</span> should receive
            dedicated left-facing sprites in a future phase.
          </span>
        </div>
      </div>
    </section>
  );
}
