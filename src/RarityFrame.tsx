/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useId } from 'react';
import type { ReactNode } from 'react';
import { RARITIES, isValidRarity } from './riderDatabase';
import type { RarityId } from './riderDatabase';

export type RarityFrameSize = 'full' | 'compact' | 'icon' | 'static';

export interface RarityFrameProps {
  /** Confirmed Rarity tier or null for unassigned development state */
  rarity: RarityId | null;
  size?: RarityFrameSize;
  animated?: boolean;
  selected?: boolean;
  owned?: boolean;
  reducedMotion?: boolean;
  isVisible?: boolean;
  className?: string;
  children?: ReactNode;
}

export interface FramePalette {
  outer: string;
  main: string;
  dark: string;
  light: string;
  corner: string;
  gem: string;
  gemHighlight: string;
  emblemBg: string;
  emblemBorder: string;
  emblemText: string;
}

export const UNASSIGNED_PALETTE: FramePalette = {
  outer: '#090B0E',
  main: '#303642',
  dark: '#181C24',
  light: '#525C6E',
  corner: '#434C5C',
  gem: '#647084',
  gemHighlight: '#9299A6',
  emblemBg: '#12151B',
  emblemBorder: '#3B4352',
  emblemText: '#9299A6',
};

export const FRAME_PALETTES: Readonly<Record<RarityId, FramePalette>> = {
  SECRET: {
    outer: '#241B3E',
    main: '#C7B6FF',
    dark: '#69539B',
    light: '#F5E7FF',
    corner: '#A6F4EF',
    gem: '#F5B8DE',
    gemHighlight: '#FFFFFF',
    emblemBg: '#27203F',
    emblemBorder: '#FFF0B2',
    emblemText: '#FFF8D6',
  },
  UR: {
    outer: '#1E060B',
    main: '#B91C32',
    dark: '#5C0D1B',
    light: '#EF5364',
    corner: '#EBC16B',
    gem: '#EF5364',
    gemHighlight: '#FFE4A1',
    emblemBg: '#4A0A16',
    emblemBorder: '#EBC16B',
    emblemText: '#FFE4A1',
  },
  SSR: {
    outer: '#241606',
    main: '#D4A43F',
    dark: '#76511F',
    light: '#FFF0B2',
    corner: '#F0BE59',
    gem: '#FFF0B2',
    gemHighlight: '#FFFFFF',
    emblemBg: '#442D0F',
    emblemBorder: '#FFF0B2',
    emblemText: '#FFF0B2',
  },
  SR: {
    outer: '#140E21',
    main: '#9967D5',
    dark: '#4D2C7A',
    light: '#DCC9FF',
    corner: '#BFC7D8',
    gem: '#B685F0',
    gemHighlight: '#F5E7FF',
    emblemBg: '#2C1B47',
    emblemBorder: '#BFC7D8',
    emblemText: '#ECE4FF',
  },
  R: {
    outer: '#0C1622',
    main: '#659BCD',
    dark: '#294762',
    light: '#A8C6E4',
    corner: '#AC8564',
    gem: '#7FB2DE',
    gemHighlight: '#D4E6F8',
    emblemBg: '#193047',
    emblemBorder: '#AC8564',
    emblemText: '#D6E8FA',
  },
};

export function FrameSvg({
  rarity,
  palette,
  uid,
  showDetails,
}: {
  rarity: RarityId | null;
  palette: FramePalette;
  uid: string;
  showDetails: boolean;
}) {
  const gradId = `rf-grad-${uid}`;
  const isSecret = rarity === 'SECRET';
  const isUr = rarity === 'UR';
  const isSsr = rarity === 'SSR';
  const isSr = rarity === 'SR';
  const isR = rarity === 'R';

  return (
    <svg
      viewBox="0 0 120 180"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <defs>
        {isSecret && (
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5E7FF" />
            <stop offset="28%" stopColor="#A6F4EF" />
            <stop offset="56%" stopColor="#C7B6FF" />
            <stop offset="82%" stopColor="#F5B8DE" />
            <stop offset="100%" stopColor="#FFF0B2" />
          </linearGradient>
        )}
        {isUr && (
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#EF5364" />
            <stop offset="35%" stopColor="#B91C32" />
            <stop offset="75%" stopColor="#7C1121" />
            <stop offset="100%" stopColor="#D99B3D" />
          </linearGradient>
        )}
        {isSsr && (
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFF0B2" />
            <stop offset="38%" stopColor="#F0BE59" />
            <stop offset="72%" stopColor="#D4A43F" />
            <stop offset="100%" stopColor="#8C6226" />
          </linearGradient>
        )}
        {isSr && (
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#DCC9FF" />
            <stop offset="32%" stopColor="#9967D5" />
            <stop offset="72%" stopColor="#6D3FA5" />
            <stop offset="100%" stopColor="#BFC7D8" />
          </linearGradient>
        )}
        {isR && (
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#A8C6E4" />
            <stop offset="45%" stopColor="#659BCD" />
            <stop offset="100%" stopColor="#294762" />
          </linearGradient>
        )}
      </defs>

      {/* Outer crisp pixel shadow outline (transparent center preserved) */}
      <path
        fill={palette.outer}
        fillRule="evenodd"
        d="M4,0 H116 V4 H120 V176 H116 V180 H4 V176 H0 V4 H4 Z M7,7 V173 H113 V7 Z"
      />

      {/* Primary metallic frame body */}
      <path
        fill={rarity ? `url(#${gradId})` : palette.main}
        fillRule="evenodd"
        d="M5,2 H115 V5 H118 V175 H115 V178 H5 V175 H2 V5 H5 Z M8,8 V172 H112 V8 Z"
      />

      {/* Inner stepped dark recess lining */}
      <path
        fill={palette.dark}
        fillRule="evenodd"
        d="M6,6 H114 V174 H6 Z M8,8 V172 H112 V8 Z"
      />

      {/* Crisp inner top-left metallic highlight edge */}
      <rect x="4" y="3" width="112" height="1" fill={palette.light} opacity="0.85" />
      <rect x="3" y="5" width="1" height="168" fill={palette.light} opacity="0.7" />
      {/* Subtle inner bottom-right dark bevel */}
      <rect x="4" y="176" width="112" height="1" fill={palette.dark} opacity="0.9" />
      <rect x="116" y="5" width="1" height="168" fill={palette.dark} opacity="0.8" />

      {/* Top stepped corner plates */}
      <g>
        {/* Top-Left */}
        <rect x="1" y="1" width="14" height="4" fill={palette.corner} />
        <rect x="1" y="1" width="4" height="14" fill={palette.corner} />
        <rect x="4" y="4" width="6" height="6" fill={palette.dark} />
        <rect x="5" y="5" width="4" height="4" fill={palette.gem} />
        <rect x="5" y="5" width="2" height="2" fill={palette.gemHighlight} />

        {/* Top-Right */}
        <rect x="105" y="1" width="14" height="4" fill={palette.corner} />
        <rect x="115" y="1" width="4" height="14" fill={palette.corner} />
        <rect x="110" y="4" width="6" height="6" fill={palette.dark} />
        <rect x="111" y="5" width="4" height="4" fill={palette.gem} />
        <rect x="111" y="5" width="2" height="2" fill={palette.gemHighlight} />

        {/* Bottom-Left */}
        <rect x="1" y="175" width="14" height="4" fill={palette.corner} />
        <rect x="1" y="165" width="4" height="14" fill={palette.corner} />
        <rect x="4" y="170" width="6" height="6" fill={palette.dark} />
        <rect x="5" y="171" width="4" height="4" fill={palette.gem} />
        <rect x="5" y="171" width="2" height="2" fill={palette.gemHighlight} />

        {/* Bottom-Right */}
        <rect x="105" y="175" width="14" height="4" fill={palette.corner} />
        <rect x="115" y="165" width="4" height="14" fill={palette.corner} />
        <rect x="110" y="170" width="6" height="6" fill={palette.dark} />
        <rect x="111" y="171" width="4" height="4" fill={palette.gem} />
        <rect x="111" y="171" width="2" height="2" fill={palette.gemHighlight} />
      </g>

      {/* Tier-specific ornate pixel details (clear of portrait center) */}
      {showDetails && isSecret && (
        <g>
          {/* Top prismatic 4-point cosmic star */}
          <rect x="58" y="0" width="4" height="2" fill="#FFF0B2" />
          <rect x="56" y="2" width="8" height="4" fill="#F5E7FF" />
          <rect x="52" y="3" width="16" height="2" fill="#A6F4EF" />
          <rect x="58" y="6" width="4" height="4" fill="#F5B8DE" />
          <rect x="59" y="3" width="2" height="2" fill="#FFFFFF" />
          {/* Side prismatic crystal inlays */}
          <rect x="1" y="82" width="4" height="16" fill="#A6F4EF" />
          <rect x="2" y="85" width="2" height="10" fill="#F5E7FF" />
          <rect x="115" y="82" width="4" height="16" fill="#F5B8DE" />
          <rect x="116" y="85" width="2" height="10" fill="#FFF0B2" />
          {/* Inner corner step brackets */}
          <rect x="15" y="2" width="8" height="2" fill="#A6F4EF" />
          <rect x="97" y="2" width="8" height="2" fill="#F5B8DE" />
          <rect x="15" y="176" width="8" height="2" fill="#F5B8DE" />
          <rect x="97" y="176" width="8" height="2" fill="#A6F4EF" />
        </g>
      )}

      {showDetails && isUr && (
        <g>
          {/* Top crimson-gold ruby crown jewel */}
          <rect x="54" y="1" width="12" height="5" fill="#EBC16B" />
          <rect x="57" y="0" width="6" height="9" fill="#EBC16B" />
          <rect x="58" y="2" width="4" height="5" fill="#EF5364" />
          <rect x="59" y="2" width="2" height="2" fill="#FFE4A1" />
          {/* Gold winged bevels flanking crest */}
          <rect x="24" y="169" width="10" height="3" fill="#EBC16B" />
          <rect x="20" y="167" width="6" height="2" fill="#FFE4A1" />
          <rect x="86" y="169" width="10" height="3" fill="#EBC16B" />
          <rect x="94" y="167" width="6" height="2" fill="#FFE4A1" />
          {/* Side ruby studs */}
          <rect x="1" y="84" width="5" height="10" fill="#EBC16B" />
          <rect x="2" y="86" width="3" height="6" fill="#EF5364" />
          <rect x="114" y="84" width="5" height="10" fill="#EBC16B" />
          <rect x="115" y="86" width="3" height="6" fill="#EF5364" />
        </g>
      )}

      {showDetails && isSsr && (
        <g>
          {/* Top amber diamond ornament */}
          <rect x="55" y="1" width="10" height="5" fill="#76511F" />
          <rect x="57" y="0" width="6" height="8" fill="#F0BE59" />
          <rect x="58" y="2" width="4" height="4" fill="#FFF0B2" />
          {/* Stepped golden side notches */}
          <rect x="1" y="86" width="4" height="8" fill="#FFF0B2" />
          <rect x="115" y="86" width="4" height="8" fill="#FFF0B2" />
          <rect x="18" y="2" width="10" height="2" fill="#FFF0B2" />
          <rect x="92" y="2" width="10" height="2" fill="#FFF0B2" />
        </g>
      )}

      {showDetails && isSr && (
        <g>
          {/* Silver chamfer trim + violet inlays */}
          <rect x="54" y="2" width="12" height="4" fill="#BFC7D8" />
          <rect x="57" y="1" width="6" height="6" fill="#9967D5" />
          <rect x="58" y="2" width="4" height="3" fill="#DCC9FF" />
          <rect x="1" y="80" width="4" height="18" fill="#BFC7D8" />
          <rect x="2" y="84" width="2" height="10" fill="#9967D5" />
          <rect x="115" y="80" width="4" height="18" fill="#BFC7D8" />
          <rect x="116" y="84" width="2" height="10" fill="#9967D5" />
        </g>
      )}

      {showDetails && isR && (
        <g>
          {/* Riveted industrial bronze corner bolts */}
          <rect x="2" y="2" width="2" height="2" fill="#D4B477" />
          <rect x="116" y="2" width="2" height="2" fill="#D4B477" />
          <rect x="2" y="176" width="2" height="2" fill="#D4B477" />
          <rect x="116" y="176" width="2" height="2" fill="#D4B477" />
          {/* Side bronze clamp plates */}
          <rect x="1" y="86" width="4" height="8" fill="#AC8564" />
          <rect x="115" y="86" width="4" height="8" fill="#AC8564" />
          {/* Top center plate */}
          <rect x="52" y="1" width="16" height="4" fill="#AC8564" />
          <rect x="54" y="2" width="12" height="2" fill="#A8C6E4" />
        </g>
      )}
    </svg>
  );
}

/**
 * Reusable five-tier Pixel Art Rarity Frame architecture.
 * Ready for Rider Cards, Character Details, Team Formation, Summon Results, and Codex.
 */
export function RarityFrame({
  rarity,
  size = 'full',
  animated = true,
  selected = false,
  owned = true,
  reducedMotion = false,
  isVisible = true,
  className = '',
  children,
}: RarityFrameProps) {
  const rawId = useId();
  const safeUid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  const validRarity = rarity && isValidRarity(rarity) ? rarity : null;
  const meta = validRarity ? RARITIES[validRarity] : null;
  const palette = validRarity ? FRAME_PALETTES[validRarity] : UNASSIGNED_PALETTE;

  // External transparent PNG frame asset takes precedence if populated later
  const hasExternalFrameAsset = Boolean(meta?.frameAsset);
  const canAnimate =
    animated &&
    size !== 'static' &&
    size !== 'icon' &&
    !reducedMotion &&
    isVisible &&
    validRarity !== null;

  const showDetails = size !== 'icon';
  const showEmblem = size === 'full' || size === 'static';
  const rarityTierClass = validRarity
    ? `rarity-frame-${validRarity.toLowerCase()}`
    : 'rarity-frame-unassigned';

  return (
    <div
      className={`rarity-frame-root ${rarityTierClass} ${
        canAnimate ? 'rarity-anim-on' : 'rarity-anim-off'
      } ${!owned ? 'rarity-frame-unowned' : ''} ${className}`}
      data-rarity={validRarity ?? 'UNASSIGNED'}
      data-frame-source={hasExternalFrameAsset ? 'asset' : 'svg-fallback'}
    >
      {/* Card interior (portrait, background, icons, text) sits cleanly inside transparent frame */}
      <div className="rarity-frame-content">{children}</div>

      {/* Subtle rarity effect overlays (compositor-only opacity / transform) */}
      {validRarity && showDetails && (
        <div className="rarity-fx-layer" aria-hidden="true">
          {validRarity === 'SECRET' && (
            <>
              <span className="rarity-fx-secret-sheen" />
              <span className="rarity-fx-star rarity-fx-star-1" />
              <span className="rarity-fx-star rarity-fx-star-2" />
              <span className="rarity-fx-star rarity-fx-star-3" />
            </>
          )}
          {validRarity === 'UR' && (
            <>
              <span className="rarity-fx-ur-glow" />
              <span className="rarity-fx-ember rarity-fx-ember-1" />
              <span className="rarity-fx-ember rarity-fx-ember-2" />
              <span className="rarity-fx-ember rarity-fx-ember-3" />
            </>
          )}
          {validRarity === 'SSR' && (
            <>
              <span className="rarity-fx-ssr-sweep" />
              <span className="rarity-fx-glint rarity-fx-glint-1" />
              <span className="rarity-fx-glint rarity-fx-glint-2" />
            </>
          )}
          {validRarity === 'SR' && (
            <>
              <span className="rarity-fx-sr-pulse" />
              <span className="rarity-fx-glint rarity-fx-glint-sr" />
            </>
          )}
          {validRarity === 'R' && <span className="rarity-fx-r-gleam" />}
        </div>
      )}

      {/* Pixel Art Frame border */}
      {hasExternalFrameAsset && meta?.frameAsset ? (
        <img
          src={meta.frameAsset}
          alt=""
          aria-hidden="true"
          draggable={false}
          referrerPolicy="no-referrer"
          className="pixel-art pointer-events-none absolute inset-0 h-full w-full object-fill"
        />
      ) : (
        <FrameSvg
          rarity={validRarity}
          palette={palette}
          uid={safeUid}
          showDetails={showDetails}
        />
      )}

      {/* Layer 09: Bottom Rarity Emblem */}
      {showEmblem && (
        <div
          className={`rarity-emblem-badge ${
            validRarity ? `rarity-emblem-${validRarity.toLowerCase()}` : 'rarity-emblem-none'
          }`}
          style={{
            backgroundColor: palette.emblemBg,
            borderColor: palette.emblemBorder,
            color: palette.emblemText,
          }}
          aria-label={validRarity ? `Rarity ${validRarity}` : 'Rarity unassigned'}
        >
          {meta?.emblemAsset ? (
            <img
              src={meta.emblemAsset}
              alt={validRarity ?? ''}
              className="pixel-art h-3 w-auto object-contain"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="font-pixel leading-none tracking-[0.04em]">
              {validRarity ?? 'TBD'}
            </span>
          )}
        </div>
      )}

      {/* Outer gold pixel reticle when selected — preserves the underlying Rarity Frame */}
      {selected && (
        <div className="rarity-select-reticle" aria-hidden="true">
          <span className="rarity-reticle-corner rarity-reticle-tl" />
          <span className="rarity-reticle-corner rarity-reticle-tr" />
          <span className="rarity-reticle-corner rarity-reticle-bl" />
          <span className="rarity-reticle-corner rarity-reticle-br" />
        </div>
      )}
    </div>
  );
}
