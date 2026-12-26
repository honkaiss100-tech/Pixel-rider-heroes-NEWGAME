/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useId, useState } from 'react';
import { RIDER_BY_ID, isValidRarity } from './riderDatabase';
import type { RarityId, RiderDefinition } from './riderDatabase';
import { ITEM_BY_ID, getRiderCardItemId } from './progression/itemDatabase';
import type { ItemDefinition } from './progression/itemDatabase';
import { FRAME_PALETTES, FrameSvg, UNASSIGNED_PALETTE } from './RarityFrame';
import type { FramePalette } from './RarityFrame';

export type DynamicRiderCardSize = 'md' | 'sm' | 'xs' | 'micro';

export interface DynamicRiderCardProps {
  /** Authoritative Rider Card inventory item ID (e.g. `rider_card_heisei_01_kuuga`). */
  itemId?: string;
  /** Optional direct Rider definition (used when rendering from StarEnhancementModal or roster). */
  rider?: RiderDefinition;
  /**
   * Immutable Original Rarity override (only if already resolved from base Rider definition).
   * Never pass Current Rarity here; defaults strictly to item/rider Original Rarity.
   */
  originalRarity?: RarityId | null;
  /** Owned duplicate card quantity. Rendered in a separate overlay outside permanent artwork. */
  quantity?: number;
  /** Controls whether the bottom-right quantity overlay renders. */
  showQuantity?: boolean;
  /** Visual size preset preserving strict 2:3 collectible card aspect ratio. */
  size?: DynamicRiderCardSize;
  /** Optional custom class applied to the outer card wrapper. */
  className?: string;
  /** Accessible alt override for the Full Art image. */
  alt?: string;
  /** Native tooltip override. */
  title?: string;
  /** When true, exposes rich native item tooltip (name, Original Rarity, description, qty). */
  showTooltip?: boolean;
  /** Image loading hint. */
  loading?: 'eager' | 'lazy';
}

interface CardMaterialTheme {
  accentBar: string;
  accentHighlight: string;
  headerBg: string;
  nameplateBg: string;
  nameplateBorder: string;
  nameplateTopLine: string;
  nameplateText: string;
  mechanicalTint: string;
  ambientGlow: string;
  titaniumArmor: boolean;
}

const UNASSIGNED_THEME: CardMaterialTheme = {
  accentBar: '#434C5C',
  accentHighlight: '#9299A6',
  headerBg: 'linear-gradient(180deg, #252B36 0%, #12151C 100%)',
  nameplateBg: 'linear-gradient(180deg, #202630 0%, #0D1016 100%)',
  nameplateBorder: '#434C5C',
  nameplateTopLine: '#647084',
  nameplateText: '#C7D5E5',
  mechanicalTint: 'rgba(146, 153, 166, 0.10)',
  ambientGlow: 'rgba(100, 112, 132, 0.16)',
  titaniumArmor: false,
};

const CARD_MATERIAL_THEMES: Readonly<Record<RarityId, CardMaterialTheme>> = {
  R: {
    // Steel blue metallic frame, bronze accents, simple mechanical construction
    accentBar: '#AC8564',
    accentHighlight: '#D4B490',
    headerBg: 'linear-gradient(180deg, #23384D 0%, #101A26 100%)',
    nameplateBg: 'linear-gradient(180deg, #1E2E3F 0%, #0D151F 100%)',
    nameplateBorder: '#AC8564',
    nameplateTopLine: '#A8C6E4',
    nameplateText: '#E4EFF9',
    mechanicalTint: 'rgba(101, 155, 205, 0.14)',
    ambientGlow: 'rgba(101, 155, 205, 0.22)',
    titaniumArmor: false,
  },
  SR: {
    // Violet metallic frame, silver accents, refined mechanical details
    accentBar: '#BFC7D8',
    accentHighlight: '#EDF1F7',
    headerBg: 'linear-gradient(180deg, #352052 0%, #160E24 100%)',
    nameplateBg: 'linear-gradient(180deg, #2A1B40 0%, #110B1C 100%)',
    nameplateBorder: '#BFC7D8',
    nameplateTopLine: '#DCC9FF',
    nameplateText: '#F1EBFF',
    mechanicalTint: 'rgba(153, 103, 213, 0.16)',
    ambientGlow: 'rgba(153, 103, 213, 0.26)',
    titaniumArmor: false,
  },
  SSR: {
    // Golden amber metallic frame, premium gold highlights, layered mechanical corners
    accentBar: '#F0BE59',
    accentHighlight: '#FFF0B2',
    headerBg: 'linear-gradient(180deg, #493112 0%, #1D1307 100%)',
    nameplateBg: 'linear-gradient(180deg, #38250D 0%, #140D05 100%)',
    nameplateBorder: '#F0BE59',
    nameplateTopLine: '#FFF0B2',
    nameplateText: '#FFF4CC',
    mechanicalTint: 'rgba(212, 164, 63, 0.16)',
    ambientGlow: 'rgba(240, 190, 89, 0.24)',
    titaniumArmor: false,
  },
  UR: {
    // Crimson metallic frame, black titanium construction, premium gold accents
    accentBar: '#EBC16B',
    accentHighlight: '#FFE4A1',
    headerBg: 'linear-gradient(180deg, #242934 0%, #11141A 100%)',
    nameplateBg: 'linear-gradient(180deg, #1E222B 0%, #0A0C10 100%)',
    nameplateBorder: '#EBC16B',
    nameplateTopLine: '#EF5364',
    nameplateText: '#FFF0CC',
    mechanicalTint: 'rgba(185, 28, 50, 0.20)',
    ambientGlow: 'rgba(239, 83, 100, 0.26)',
    titaniumArmor: true,
  },
  SECRET: {
    accentBar: '#FFF0B2',
    accentHighlight: '#FFFFFF',
    headerBg: 'linear-gradient(180deg, #2E2448 0%, #141022 100%)',
    nameplateBg: 'linear-gradient(180deg, #241C3A 0%, #0E0B18 100%)',
    nameplateBorder: '#FFF0B2',
    nameplateTopLine: '#A6F4EF',
    nameplateText: '#FFF8D6',
    mechanicalTint: 'rgba(199, 182, 255, 0.18)',
    ambientGlow: 'rgba(166, 244, 239, 0.22)',
    titaniumArmor: false,
  },
};

function formatQuantity(value: number): string {
  return Math.max(0, Math.floor(Number.isFinite(value) ? value : 0)).toLocaleString('en-US');
}

/** Static angular Rider silhouette fallback shown strictly when Full Art fails to load. */
function CardArtSilhouetteFallback({
  palette,
  micro,
}: {
  palette: FramePalette;
  micro: boolean;
}) {
  return (
    <div className="drc-art-fallback" aria-hidden="true">
      <svg
        viewBox="0 0 48 64"
        className={micro ? 'h-[78%] w-auto opacity-80' : 'h-[72%] w-auto opacity-85'}
        shapeRendering="crispEdges"
      >
        <rect x="16" y="4" width="3" height="8" fill={palette.corner} opacity="0.65" />
        <rect x="29" y="4" width="3" height="8" fill={palette.corner} opacity="0.65" />
        <rect x="17" y="10" width="14" height="4" fill="#2A313E" />
        <rect x="14" y="14" width="20" height="15" fill="#222731" />
        <rect x="16" y="18" width="6" height="6" fill={palette.light} opacity="0.5" />
        <rect x="26" y="18" width="6" height="6" fill={palette.light} opacity="0.5" />
        <rect x="15" y="29" width="18" height="4" fill="#181C24" />
        <rect x="8" y="33" width="32" height="8" fill="#222731" />
        <rect x="6" y="37" width="6" height="16" fill="#191E28" />
        <rect x="36" y="37" width="6" height="16" fill="#191E28" />
        <rect x="14" y="41" width="20" height="20" fill="#141820" />
        <rect x="20" y="39" width="8" height="6" fill={palette.main} opacity="0.45" />
      </svg>
    </div>
  );
}

/**
 * Additional static mechanical titanium corner armor & stepped trim overlaid strictly
 * inside the frame margin for collectible cards (UR black titanium construction,
 * SSR layered gold corners, SR silver chamfer rails, R bronze rivets).
 */
function MechanicalFrameAccentSvg({
  rarity,
  palette,
  theme,
}: {
  rarity: RarityId | null;
  palette: FramePalette;
  theme: CardMaterialTheme;
}) {
  return (
    <svg
      viewBox="0 0 120 180"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="pointer-events-none absolute inset-0 z-[4] h-full w-full"
      aria-hidden="true"
    >
      {/* Subtle dark titanium structural armor plates for UR */}
      {theme.titaniumArmor && (
        <g>
          {/* Outer black titanium corner housings */}
          <path fill="#11141B" d="M0,0 H22 V7 H14 V10 H7 V22 H0 Z" />
          <path fill="#11141B" d="M98,0 H120 V22 H113 V10 H106 V7 H98 Z" />
          <path fill="#11141B" d="M0,158 H7 V170 H14 V173 H22 V180 H0 Z" />
          <path fill="#11141B" d="M113,158 H120 V180 H98 V173 H106 V170 H113 Z" />

          {/* Titanium side armor clamp blocks */}
          <rect x="0" y="54" width="6" height="72" fill="#151922" />
          <rect x="114" y="54" width="6" height="72" fill="#151922" />
          <rect x="1" y="58" width="2" height="64" fill="#2A3140" />
          <rect x="117" y="58" width="2" height="64" fill="#2A3140" />

          {/* Gold stepped bevel brackets anchoring the titanium plates */}
          <rect x="2" y="2" width="16" height="2" fill="#EBC16B" />
          <rect x="2" y="2" width="2" height="16" fill="#EBC16B" />
          <rect x="102" y="2" width="16" height="2" fill="#EBC16B" />
          <rect x="116" y="2" width="2" height="16" fill="#EBC16B" />
          <rect x="2" y="176" width="16" height="2" fill="#EBC16B" />
          <rect x="2" y="162" width="2" height="16" fill="#EBC16B" />
          <rect x="102" y="176" width="16" height="2" fill="#EBC16B" />
          <rect x="116" y="162" width="2" height="16" fill="#EBC16B" />

          {/* Crimson core micro-pips on titanium side clamps */}
          <rect x="2" y="64" width="2" height="8" fill="#EF5364" />
          <rect x="2" y="108" width="2" height="8" fill="#EF5364" />
          <rect x="116" y="64" width="2" height="8" fill="#EF5364" />
          <rect x="116" y="108" width="2" height="8" fill="#EF5364" />
        </g>
      )}

      {/* Layered mechanical corner step plates for SSR */}
      {rarity === 'SSR' && (
        <g>
          <rect x="8" y="8" width="10" height="2" fill="#FFF0B2" opacity="0.85" />
          <rect x="8" y="8" width="2" height="10" fill="#FFF0B2" opacity="0.85" />
          <rect x="102" y="8" width="10" height="2" fill="#FFF0B2" opacity="0.85" />
          <rect x="110" y="8" width="2" height="10" fill="#FFF0B2" opacity="0.85" />
          <rect x="8" y="170" width="10" height="2" fill="#F0BE59" opacity="0.85" />
          <rect x="8" y="162" width="2" height="10" fill="#F0BE59" opacity="0.85" />
          <rect x="102" y="170" width="10" height="2" fill="#F0BE59" opacity="0.85" />
          <rect x="110" y="162" width="2" height="10" fill="#F0BE59" opacity="0.85" />
          <rect x="2" y="48" width="3" height="12" fill="#76511F" />
          <rect x="115" y="48" width="3" height="12" fill="#76511F" />
          <rect x="2" y="120" width="3" height="12" fill="#76511F" />
          <rect x="115" y="120" width="3" height="12" fill="#76511F" />
        </g>
      )}

      {/* Refined silver rail notches for SR */}
      {rarity === 'SR' && (
        <g>
          <rect x="8" y="8" width="7" height="2" fill="#BFC7D8" opacity="0.8" />
          <rect x="105" y="8" width="7" height="2" fill="#BFC7D8" opacity="0.8" />
          <rect x="8" y="170" width="7" height="2" fill="#BFC7D8" opacity="0.7" />
          <rect x="105" y="170" width="7" height="2" fill="#BFC7D8" opacity="0.7" />
        </g>
      )}

      {/* Simple bronze corner bolts for R */}
      {rarity === 'R' && (
        <g>
          <rect x="8" y="8" width="3" height="3" fill={palette.corner} />
          <rect x="109" y="8" width="3" height="3" fill={palette.corner} />
          <rect x="8" y="169" width="3" height="3" fill={palette.corner} />
          <rect x="109" y="169" width="3" height="3" fill={palette.corner} />
        </g>
      )}
    </svg>
  );
}

/**
 * Shared Dynamic Collectible Rider Card Template (Phase 03.5.3-B3).
 *
 * Single reusable 2:3 component for all 20 Heisei Rider duplicate cards:
 *  - Always resolves Original Rarity (never Current Rarity).
 *  - Reuses existing non-chibi Rider Full Art (never Battle Chibi sprites).
 *  - Reuses existing `RarityFrame` metallic pixel border & palette definitions.
 *  - Displays NO Level, Star Level, HP, ATK, DEF, or skill information.
 *  - Renders inventory quantity in a separate bottom-right overlay outside card art.
 *  - Strictly static: zero animations, shaders, or timers.
 */
export const DynamicRiderCard = memo(function DynamicRiderCard({
  itemId,
  rider,
  originalRarity,
  quantity,
  showQuantity,
  size = 'md',
  className = '',
  alt,
  title,
  showTooltip = true,
  loading = 'eager',
}: DynamicRiderCardProps) {
  const rawUid = useId();
  const safeUid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  // Resolve card definition & Rider strictly from existing authoritative registries
  const resolvedItemId = itemId ?? (rider ? getRiderCardItemId(rider.id) : undefined);
  const cardDef: ItemDefinition | undefined = resolvedItemId
    ? ITEM_BY_ID[resolvedItemId]
    : undefined;
  const resolvedRider: RiderDefinition | undefined =
    rider ?? (cardDef?.collectibleId ? RIDER_BY_ID[cardDef.collectibleId] : undefined);

  // Strict Original Rarity rule: NEVER read playerRecord.currentRarity
  const candidateRarity =
    originalRarity !== undefined
      ? originalRarity
      : (cardDef?.originalRarity ?? resolvedRider?.rarity ?? null);
  const effectiveOriginalRarity: RarityId | null =
    candidateRarity && isValidRarity(candidateRarity) ? candidateRarity : null;

  const palette = effectiveOriginalRarity
    ? FRAME_PALETTES[effectiveOriginalRarity]
    : UNASSIGNED_PALETTE;
  const theme = effectiveOriginalRarity
    ? CARD_MATERIAL_THEMES[effectiveOriginalRarity]
    : UNASSIGNED_THEME;

  // Reuse existing non-chibi Full Art strictly (no Battle Chibi sprites)
  const fullArtSrc =
    cardDef?.fullArtAsset ??
    resolvedRider?.assets.fullArt ??
    resolvedRider?.assets.portrait ??
    null;

  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [fullArtSrc]);

  const riderDisplayName = resolvedRider?.name ?? cardDef?.shortName ?? 'RIDER';
  const cardTitleText = cardDef?.name ?? `${riderDisplayName} Rider Card`;
  const rarityLabel = effectiveOriginalRarity ?? 'TBD';
  const isMini = size === 'xs' || size === 'micro';
  const displayQty =
    showQuantity ?? (quantity !== undefined && !isMini);
  const qtyValue = quantity !== undefined ? Math.max(0, Math.floor(quantity)) : 0;

  const resolvedTooltip =
    title ??
    (showTooltip
      ? `${cardTitleText} (${rarityLabel})${
          cardDef?.description ? ` — ${cardDef.description}` : ''
        }${quantity !== undefined ? ` · Owned: ×${formatQuantity(qtyValue)}` : ''}`
      : undefined);

  const sizeClass =
    size === 'md'
      ? 'drc-size-md'
      : size === 'sm'
        ? 'drc-size-sm'
        : size === 'xs'
          ? 'drc-size-xs'
          : 'drc-size-micro';

  const rarityClass = effectiveOriginalRarity
    ? `drc-rarity-${effectiveOriginalRarity.toLowerCase()}`
    : 'drc-rarity-unassigned';

  return (
    <div
      className={`drc-root ${sizeClass} ${rarityClass} ${className}`}
      title={resolvedTooltip}
      data-card-id={resolvedItemId ?? ''}
      data-rider-id={resolvedRider?.id ?? ''}
      data-original-rarity={rarityLabel}
      data-card-size={size}
      data-card-type="duplicate_rider_card"
      role="img"
      aria-label={
        alt ??
        `${cardTitleText}, Original Rarity ${rarityLabel}${
          displayQty ? `, quantity ${formatQuantity(qtyValue)}` : ''
        }`
      }
    >
      {/* Permanent 2:3 Collectible Card Surface (kept separate from quantity overlay) */}
      <div className="drc-card-surface">
        {/* Layer 01: Shared Dark Mechanical Background + Subtle Original Rarity Accent */}
        <div
          className="drc-mech-bg"
          style={{
            backgroundImage: [
              `radial-gradient(ellipse 84% 66% at 50% 42%, ${theme.ambientGlow} 0%, rgba(12, 15, 22, 0.25) 60%, #090B10 100%)`,
              `linear-gradient(180deg, ${theme.mechanicalTint} 0%, transparent 26%, transparent 74%, ${theme.mechanicalTint} 100%)`,
              'repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.028) 0px, rgba(255, 255, 255, 0.028) 1px, transparent 1px, transparent 6px)',
              'repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.022) 0px, rgba(255, 255, 255, 0.022) 1px, transparent 1px, transparent 6px)',
            ].join(', '),
          }}
          aria-hidden="true"
        />

        {/* Subtle recessed vertical conduit lines flanking character silhouette */}
        {!isMini && (
          <div className="drc-conduits" aria-hidden="true">
            <span
              className="drc-conduit-line"
              style={{ backgroundColor: palette.main }}
            />
            <span
              className="drc-conduit-line"
              style={{ backgroundColor: palette.main }}
            />
          </div>
        )}

        {/* Layer 02: Top Section — Compact Metallic Decorative Header + Original Rarity Emblem */}
        {isMini ? (
          <div
            className="drc-mini-topbar"
            style={{
              backgroundColor: palette.emblemBg,
              borderBottomColor: theme.accentBar,
            }}
            aria-hidden="true"
          >
            {size === 'xs' && (
              <span
                className="drc-mini-rarity font-pixel"
                style={{ color: palette.emblemText }}
              >
                {rarityLabel}
              </span>
            )}
          </div>
        ) : (
          <div
            className="drc-header"
            style={{
              backgroundImage: theme.headerBg,
              borderBottomColor: theme.accentBar,
            }}
          >
            <span
              className="drc-header-rail"
              style={{ backgroundColor: theme.accentBar }}
              aria-hidden="true"
            />
            <span
              className="drc-rarity-emblem font-pixel"
              style={{
                backgroundColor: palette.emblemBg,
                borderColor: palette.emblemBorder,
                color: palette.emblemText,
              }}
            >
              {rarityLabel}
            </span>
            <span
              className="drc-header-rail"
              style={{ backgroundColor: theme.accentBar }}
              aria-hidden="true"
            />
          </div>
        )}

        {/* Layer 03: Center Section — Existing Non-Chibi Rider Full Art */}
        <div className="drc-art-stage">
          {fullArtSrc && !imgFailed ? (
            <img
              src={fullArtSrc}
              alt={alt ?? `${riderDisplayName} Full Art`}
              draggable={false}
              loading={loading}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="pixel-art drc-art-img"
            />
          ) : (
            <CardArtSilhouetteFallback palette={palette} micro={isMini} />
          )}
          {/* Subtle lower silhouette contrast scrim above metallic nameplate */}
          <div className="drc-art-scrim" aria-hidden="true" />
        </div>

        {/* Layer 04: Bottom Section — Refined Metallic Nameplate (Rider Name only) */}
        {isMini ? (
          <div
            className="drc-mini-basebar"
            style={{
              backgroundImage: theme.nameplateBg,
              borderTopColor: theme.accentBar,
            }}
            aria-hidden="true"
          />
        ) : (
          <div
            className={`drc-nameplate ${displayQty ? 'drc-nameplate-with-qty' : ''}`}
            style={{
              backgroundImage: theme.nameplateBg,
              borderColor: theme.nameplateBorder,
              borderTopColor: theme.nameplateTopLine,
            }}
          >
            <span
              className="drc-rivet"
              style={{ backgroundColor: theme.accentHighlight }}
              aria-hidden="true"
            />
            <span
              className="drc-rider-name"
              style={{ color: theme.nameplateText }}
            >
              {riderDisplayName.toUpperCase()}
            </span>
            {!displayQty && (
              <span
                className="drc-rivet"
                style={{ backgroundColor: theme.accentHighlight }}
                aria-hidden="true"
              />
            )}
          </div>
        )}

        {/* Layer 05: Shared Original Rarity Angular Stepped Metallic Pixel Frame */}
        <div className="drc-frame-layer" aria-hidden="true">
          <FrameSvg
            rarity={effectiveOriginalRarity}
            palette={palette}
            uid={safeUid}
            showDetails={!isMini}
          />
          {!isMini && (
            <MechanicalFrameAccentSvg
              rarity={effectiveOriginalRarity}
              palette={palette}
              theme={theme}
            />
          )}
        </div>
      </div>

      {/* Layer 06: Detached Inventory Quantity Overlay (bottom-right, separate from artwork) */}
      {displayQty && (
        <span
          className="drc-qty-overlay font-pixel tabular-nums"
          style={{ borderColor: theme.accentBar }}
          data-card-qty={qtyValue}
        >
          ×{formatQuantity(qtyValue)}
        </span>
      )}
    </div>
  );
});

export default DynamicRiderCard;
