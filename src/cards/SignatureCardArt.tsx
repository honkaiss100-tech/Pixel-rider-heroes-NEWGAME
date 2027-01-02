/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Original Premium 2:3 Collectible Card Renderer (Master Batch 04-R2)
 *
 * Light-Cone-inspired original presentation built specifically for PIXEL RIDER HEROES:
 *  - Strict vertical 2:3 proportions with obsidian background, steel & antique gold details.
 *  - Distinct layered pixel-art frames & original corner filigree per rarity:
 *      R   — Steel-blue frame, crisp minimal border.
 *      SR  — Violet frame, refined geometric corner accents.
 *      SSR — Antique gold frame, double layered border & restrained highlights.
 *      UR  — Crimson premium frame, distinctive corner design & subtle shimmer in detail/cinematic mode.
 *  - Displays verified supplied `FINAL` artwork cleanly inside the safe area with zero distortion,
 *    recoloring, or duplicate Rider portraits stamped over the art.
 *  - Overlay metadata (rarity, Class icon, level/rank, lock, EQ) lives in separate DOM layers.
 *  - Shared across Grid, Detail (optional restrained tilt), and Cinematic modes.
 */

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { RiderClassId } from '../riderDatabase';
import {
  CARD_CLASS_DISPLAY_LABELS,
  getSignatureCardById,
} from './signatureCardRegistry';
import type {
  SignatureCardMotifId,
  SignatureCardRarity,
} from './signatureCardRegistry';

export type CardPresentationMode = 'grid' | 'detail' | 'cinematic';

interface RarityFrameTheme {
  readonly outer: string;
  readonly mid: string;
  readonly inner: string;
  readonly corner: string;
  readonly cornerAccent: string;
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly glow: string;
  readonly plateBorder: string;
}

const RARITY_FRAME_STYLE: Readonly<Record<SignatureCardRarity, RarityFrameTheme>> = Object.freeze({
  R: {
    outer: '#6088AD',
    mid: '#2D465E',
    inner: '#1B2A3A',
    corner: '#B8D4EC',
    cornerAccent: '#6088AD',
    badgeBg: '#1C2E40',
    badgeText: '#CBE2F6',
    glow: 'rgba(96, 136, 173, 0.25)',
    plateBorder: '#436482',
  },
  SR: {
    outer: '#9967D5',
    mid: '#5B2E91',
    inner: '#2A1645',
    corner: '#E4D4FF',
    cornerAccent: '#C084FC',
    badgeBg: '#2C1B47',
    badgeText: '#ECE4FF',
    glow: 'rgba(153, 103, 213, 0.32)',
    plateBorder: '#7448AD',
  },
  SSR: {
    outer: '#D4A43F',
    mid: '#8F6820',
    inner: '#3D2A0D',
    corner: '#FFF0B2',
    cornerAccent: '#F3D27A',
    badgeBg: '#3D290D',
    badgeText: '#FFF0B2',
    glow: 'rgba(212, 164, 63, 0.38)',
    plateBorder: '#A97E2A',
  },
  UR: {
    outer: '#C8223C',
    mid: '#7E1228',
    inner: '#E01E7A',
    corner: '#FFE4A1',
    cornerAccent: '#F973A8',
    badgeBg: '#4A0A16',
    badgeText: '#FFE4A1',
    glow: 'rgba(224, 30, 122, 0.48)',
    plateBorder: '#C8223C',
  },
});

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);
  return reduced;
}

function ClassGlyph({ riderClass, color }: { riderClass: RiderClassId; color: string }) {
  if (riderClass === 'DPS') {
    return (
      <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" shapeRendering="crispEdges" aria-hidden="true">
        <path d="M9 1h2v2L8 6l1 1-2 2-1-1-2 2H2v-2l2-2-1-1 2-2 1 1 3-3z" fill={color} />
      </svg>
    );
  }
  if (riderClass === 'TANK') {
    return (
      <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" shapeRendering="crispEdges" aria-hidden="true">
        <path d="M2 1h8v5l-2 2-2 2-2-2-2-2V1z" fill={color} />
        <path d="M4 3h4v3l-2 2-2-2V3z" fill="#0C0E12" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" shapeRendering="crispEdges" aria-hidden="true">
      <path d="M4 1h4v3h3v4H8v3H4V8H1V4h3V1z" fill={color} />
    </svg>
  );
}

/** Original stepped pixel corner ornaments scaled cleanly by rarity tier. */
function PixelCornerOrnaments({ rarity, theme }: { rarity: SignatureCardRarity; theme: RarityFrameTheme }) {
  const isHigh = rarity === 'SSR' || rarity === 'UR';
  const isUr = rarity === 'UR';
  const arm = isUr ? 'h-3.5 w-3.5' : isHigh ? 'h-3 w-3' : rarity === 'SR' ? 'h-2.5 w-2.5' : 'h-2 w-2';

  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden="true">
      {/* Top-Left */}
      <svg viewBox="0 0 16 16" className={`absolute left-0 top-0 ${arm}`} shapeRendering="crispEdges">
        <path d="M0 0h14v2H4v2H2v10H0V0z" fill={theme.corner} />
        {isHigh && <rect x="3" y="3" width="3" height="3" fill={theme.cornerAccent} />}
        {isUr && <rect x="6" y="1" width="3" height="2" fill="#FFE4A1" />}
      </svg>
      {/* Top-Right */}
      <svg viewBox="0 0 16 16" className={`absolute right-0 top-0 ${arm} -scale-x-100`} shapeRendering="crispEdges">
        <path d="M0 0h14v2H4v2H2v10H0V0z" fill={theme.corner} />
        {isHigh && <rect x="3" y="3" width="3" height="3" fill={theme.cornerAccent} />}
        {isUr && <rect x="6" y="1" width="3" height="2" fill="#FFE4A1" />}
      </svg>
      {/* Bottom-Left */}
      <svg viewBox="0 0 16 16" className={`absolute bottom-0 left-0 ${arm} -scale-y-100`} shapeRendering="crispEdges">
        <path d="M0 0h14v2H4v2H2v10H0V0z" fill={theme.corner} />
        {isHigh && <rect x="3" y="3" width="3" height="3" fill={theme.cornerAccent} />}
      </svg>
      {/* Bottom-Right */}
      <svg viewBox="0 0 16 16" className={`absolute bottom-0 right-0 ${arm} -scale-x-100 -scale-y-100`} shapeRendering="crispEdges">
        <path d="M0 0h14v2H4v2H2v10H0V0z" fill={theme.corner} />
        {isHigh && <rect x="3" y="3" width="3" height="3" fill={theme.cornerAccent} />}
      </svg>
    </div>
  );
}

function CardMotifSvg({
  motif,
  primary,
  secondary,
  accent,
}: {
  motif: SignatureCardMotifId;
  primary: string;
  secondary: string;
  accent: string;
}) {
  switch (motif) {
    case 'dimensional_portal':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="6" width="40" height="36" fill="none" stroke={primary} strokeWidth="2" opacity="0.35" />
          <rect x="8" y="4" width="3" height="40" fill={primary} opacity="0.7" />
          <rect x="13" y="8" width="2" height="32" fill={accent} opacity="0.45" />
          <rect x="33" y="8" width="2" height="32" fill={accent} opacity="0.45" />
          <rect x="37" y="4" width="3" height="40" fill={primary} opacity="0.7" />
          <polygon points="24,6 38,24 24,42 10,24" fill={primary} opacity="0.22" stroke={primary} strokeWidth="2" />
          <polygon points="24,11 33,24 24,37 15,24" fill="#120C14" stroke={secondary} strokeWidth="2" />
          <rect x="20" y="19" width="8" height="10" fill={primary} />
          <rect x="22" y="15" width="4" height="18" fill={secondary} />
          <rect x="18" y="23" width="12" height="2" fill={secondary} />
          <rect x="23" y="22" width="2" height="4" fill="#120C14" />
        </svg>
      );
    case 'chrono_gear':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="21" y="4" width="6" height="40" fill={primary} opacity="0.35" />
          <rect x="4" y="21" width="40" height="6" fill={primary} opacity="0.35" />
          <polygon points="24,8 36,14 40,24 36,34 24,40 12,34 8,24 12,14" fill="none" stroke={primary} strokeWidth="3" />
          <circle cx="24" cy="24" r="9" fill="#141218" stroke={secondary} strokeWidth="2" />
          <rect x="23" y="13" width="2" height="12" fill={accent} />
          <rect x="23" y="23" width="8" height="2" fill={secondary} />
          <rect x="22" y="22" width="4" height="4" fill={primary} />
        </svg>
      );
    case 'ancient_seal':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="24,5 40,24 24,43 8,24" fill="none" stroke={secondary} strokeWidth="2" />
          <polygon points="24,10 35,24 24,38 13,24" fill={primary} opacity="0.28" stroke={primary} strokeWidth="2" />
          <path d="M24 13v22M17 19h14M19 28l5-5 5 5" stroke={accent} strokeWidth="2.5" fill="none" />
          <rect x="22" y="21" width="4" height="6" fill={primary} />
        </svg>
      );
    case 'swift_chevron':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <path d="M8 32L24 12l16 20h-7l-9-11-9 11H8z" fill={primary} />
          <path d="M12 38l12-15 12 15h-6l-6-8-6 8h-6z" fill={secondary} />
          <rect x="22" y="6" width="4" height="8" fill={accent} />
        </svg>
      );
    case 'photon_ring':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <circle cx="24" cy="24" r="15" fill="none" stroke={secondary} strokeWidth="2" />
          <circle cx="24" cy="24" r="11" fill="none" stroke={primary} strokeWidth="3" />
          <rect x="10" y="23" width="28" height="2" fill={accent} />
          <rect x="22" y="10" width="4" height="28" fill={primary} opacity="0.5" />
          <rect x="20" y="20" width="8" height="8" fill={primary} />
        </svg>
      );
    case 'radiant_shield':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <path d="M10 10h28v16L24 41 10 26V10z" fill={accent} opacity="0.35" stroke={primary} strokeWidth="3" />
          <path d="M16 15h16v10l-8 9-8-9V15z" fill="#171410" stroke={secondary} strokeWidth="2" />
          <rect x="22" y="17" width="4" height="12" fill={primary} />
          <rect x="19" y="21" width="10" height="3" fill={primary} />
        </svg>
      );
    case 'formula_prism':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="8,36 24,8 24,36" fill={primary} opacity="0.7" />
          <polygon points="40,36 24,8 24,36" fill={secondary} opacity="0.7" />
          <rect x="10" y="20" width="28" height="2" fill={accent} />
          <rect x="14" y="28" width="20" height="2" fill={accent} />
          <polygon points="24,14 30,24 24,34 18,24" fill="#10141C" stroke={accent} strokeWidth="2" />
        </svg>
      );
    case 'twin_archive':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="10" y="10" width="12" height="28" fill={primary} opacity="0.78" />
          <rect x="26" y="10" width="12" height="28" fill={secondary} opacity="0.78" />
          <rect x="22" y="6" width="4" height="36" fill={accent} />
        </svg>
      );
    case 'hope_diamond':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="24,4 42,24 24,44 6,24" fill="none" stroke={primary} strokeWidth="2" />
          <polygon points="24,10 35,24 24,38 13,24" fill={primary} opacity="0.35" stroke={secondary} strokeWidth="2" />
          <polygon points="24,16 30,24 24,32 18,24" fill={accent} />
        </svg>
      );
    case 'mirror_fang':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="8,10 22,24 8,38" fill={secondary} opacity="0.3" stroke={secondary} strokeWidth="2" />
          <polygon points="40,10 26,24 40,38" fill={secondary} opacity="0.3" stroke={secondary} strokeWidth="2" />
          <path d="M18 10l6 14 6-14v28l-6-10-6 10V10z" fill={primary} stroke={accent} strokeWidth="1.5" />
        </svg>
      );
    case 'royal_blade':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="24,5 30,22 24,39 18,22" fill={primary} stroke={accent} strokeWidth="2" />
          <rect x="12" y="28" width="24" height="4" fill={secondary} />
          <rect x="22" y="32" width="4" height="10" fill={secondary} />
        </svg>
      );
    case 'orbital_plate':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="10" y="10" width="28" height="28" fill="none" stroke={primary} strokeWidth="3" />
          <polygon points="24,6 32,18 16,18" fill={secondary} />
          <circle cx="24" cy="28" r="7" fill="none" stroke={accent} strokeWidth="2.5" />
        </svg>
      );
    case 'nocturne_crescent':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <circle cx="22" cy="24" r="14" fill={primary} />
          <circle cx="28" cy="22" r="12" fill="#140E1A" />
          <polygon points="34,12 37,18 43,18 38,22 40,28 34,24 28,28 30,22 25,18 31,18" fill={accent} />
        </svg>
      );
    case 'resonant_drum':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <circle cx="24" cy="24" r="15" fill="none" stroke={primary} strokeWidth="3" />
          <circle cx="24" cy="24" r="9" fill={secondary} opacity="0.28" stroke={secondary} strokeWidth="2" />
          <rect x="10" y="23" width="28" height="2" fill={accent} opacity="0.7" transform="rotate(45 24 24)" />
          <rect x="10" y="23" width="28" height="2" fill={accent} opacity="0.7" transform="rotate(-45 24 24)" />
        </svg>
      );
    case 'ethereal_lantern':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="18" y="8" width="12" height="4" fill={secondary} />
          <rect x="14" y="12" width="20" height="22" fill={primary} opacity="0.32" stroke={primary} strokeWidth="2.5" />
          <polygon points="24,16 30,23 24,30 18,23" fill={accent} />
          <rect x="18" y="34" width="12" height="4" fill={secondary} />
        </svg>
      );
    case 'climax_ticket':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="8" y="14" width="32" height="20" fill="none" stroke={secondary} strokeWidth="2.5" />
          <rect x="12" y="18" width="24" height="12" fill={primary} opacity="0.7" />
          <rect x="16" y="22" width="16" height="4" fill={accent} />
        </svg>
      );
    case 'medal_triad':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <circle cx="24" cy="14" r="7" fill={primary} stroke={secondary} strokeWidth="1.5" />
          <circle cx="16" cy="29" r="7" fill={accent} stroke={secondary} strokeWidth="1.5" />
          <circle cx="32" cy="29" r="7" fill={secondary} stroke="#0C0E12" strokeWidth="1.5" />
        </svg>
      );
    case 'spirit_fist':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="24,6 38,20 32,40 16,40 10,20" fill={primary} opacity="0.35" stroke={secondary} strokeWidth="2" />
          <rect x="17" y="18" width="14" height="12" fill={accent} />
          <rect x="19" y="30" width="10" height="7" fill={secondary} />
        </svg>
      );
    case 'power_strike':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <polygon points="26,6 12,26 22,26 20,42 36,20 26,20" fill={accent} stroke={secondary} strokeWidth="1.5" />
        </svg>
      );
    case 'iron_guard':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <path d="M12 10h24v15L24 39 12 25V10z" fill={primary} opacity="0.45" stroke={secondary} strokeWidth="2.5" />
          <path d="M18 16h12v8l-6 7-6-7v-8z" fill={accent} opacity="0.8" />
        </svg>
      );
    case 'last_stand':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="9" y="14" width="30" height="22" fill="none" stroke={secondary} strokeWidth="2.5" />
          <path d="M24 9v30M15 24h18" stroke={accent} strokeWidth="3.5" />
          <rect x="19" y="19" width="10" height="10" fill={primary} opacity="0.6" />
        </svg>
      );
    case 'healing_light':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <circle cx="24" cy="24" r="14" fill={secondary} opacity="0.25" stroke={secondary} strokeWidth="2" />
          <rect x="21" y="13" width="6" height="22" fill={secondary} />
          <rect x="13" y="21" width="22" height="6" fill={secondary} />
          <rect x="22" y="22" width="4" height="4" fill={accent} />
        </svg>
      );
    case 'swift_aid':
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <path d="M8 28h14l6-12 6 12h6" fill="none" stroke={secondary} strokeWidth="3" />
          <path d="M10 34h18l4-8 4 8h4" fill="none" stroke={accent} strokeWidth="2" opacity="0.7" />
          <polygon points="34,10 42,16 34,22" fill={secondary} />
        </svg>
      );
    case 'golden_fruit':
    case 'shift_wheel':
    case 'pixel_heart':
    case 'archive_blank':
    default:
      return (
        <svg viewBox="0 0 48 48" className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="11" width="26" height="26" fill="none" stroke={primary} strokeWidth="2" strokeDasharray="4 2" />
          <polygon points="24,15 33,24 24,33 15,24" fill="none" stroke={secondary} strokeWidth="2" />
          <rect x="22" y="22" width="4" height="4" fill={accent} />
        </svg>
      );
  }
}

export interface SignatureCardArtProps {
  cardId: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  mode?: CardPresentationMode;
  level?: number;
  rank?: number;
  locked?: boolean;
  equipped?: boolean;
  lang?: 'en' | 'th';
  className?: string;
}

const SIZE_CLASSES: Readonly<Record<NonNullable<SignatureCardArtProps['size']>, string>> = {
  xs: 'w-12 aspect-[2/3]',
  sm: 'w-16 aspect-[2/3]',
  md: 'w-24 aspect-[2/3]',
  lg: 'w-36 aspect-[2/3]',
  xl: 'w-48 aspect-[2/3]',
};

export const SignatureCardArt = memo(function SignatureCardArt({
  cardId,
  size = 'md',
  mode = 'grid',
  level,
  rank,
  locked = false,
  equipped = false,
  lang = 'en',
  className = '',
}: SignatureCardArtProps) {
  const def = getSignatureCardById(cardId);
  const reducedMotion = usePrefersReducedMotion();
  const [tilt, setTilt] = useState<{ rx: number; ry: number; sx: number; sy: number } | null>(null);
  const [imgError, setImgError] = useState(false);

  const allowTilt = mode === 'detail' && !reducedMotion;

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!allowTilt) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      setTilt({
        rx: (0.5 - py) * 10,
        ry: (px - 0.5) * 12,
        sx: px * 100,
        sy: py * 100,
      });
    },
    [allowTilt]
  );

  const handlePointerLeave = useCallback(() => {
    setTilt(null);
  }, []);

  const transformStyle = useMemo(() => {
    if (!allowTilt || !tilt) return undefined;
    return `perspective(650px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`;
  }, [allowTilt, tilt]);

  if (!def) {
    return (
      <div
        className={`flex items-center justify-center border-2 border-[#303641] bg-[#12151B] text-[9px] text-[#9299A6] ${SIZE_CLASSES[size]} ${className}`}
      >
        ?
      </div>
    );
  }

  const theme = RARITY_FRAME_STYLE[def.rarity];
  const compact = size === 'xs' || size === 'sm';
  const tiny = size === 'xs';
  const hasFinalImage = def.artwork.artStatus === 'FINAL' && Boolean(def.artwork.assetPath) && !imgError;
  const isUrAnimated = def.rarity === 'UR' && (mode === 'detail' || mode === 'cinematic') && !reducedMotion;
  const isHighGlow = mode !== 'grid' && (def.rarity === 'SSR' || def.rarity === 'UR');

  return (
    <div
      className={`relative select-none overflow-hidden transition-transform duration-150 ease-out ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: '#0C0E12',
        border: `2px solid ${theme.outer}`,
        boxShadow: isHighGlow
          ? `inset 0 0 0 2px ${theme.mid}, inset 0 0 0 3px ${theme.inner}, 0 0 18px ${theme.glow}`
          : `inset 0 0 0 1px ${theme.mid}, inset 0 0 0 2px ${theme.inner}`,
        transform: transformStyle,
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      data-card-art={def.cardId}
      data-card-rarity={def.rarity}
      data-card-mode={mode}
      data-card-art-status={hasFinalImage ? 'FINAL' : def.artwork.artStatus}
    >
      {/* ARTWORK SAFE AREA (Primary visual focus — strictly separate from UI overlays) */}
      <div className="relative h-full w-full overflow-hidden bg-[#0C0E12]">
        {hasFinalImage ? (
          <img
            src={def.artwork.assetPath!}
            alt={def.localizedName[lang]}
            loading={mode === 'grid' ? 'lazy' : 'eager'}
            decoding="async"
            draggable={false}
            onError={() => setImgError(true)}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <div
            className="relative flex h-full w-full items-center justify-center p-2"
            style={{ backgroundColor: def.artwork.bgColor }}
          >
            {/* Subtle diagonal obsidian sheen */}
            <div
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage: `repeating-linear-gradient(135deg, ${def.artwork.primaryColor} 0px, ${def.artwork.primaryColor} 2px, transparent 2px, transparent 10px)`,
              }}
              aria-hidden="true"
            />
            <div className="relative flex h-full max-h-[68%] w-full max-w-[82%] items-center justify-center">
              <CardMotifSvg
                motif={def.artwork.motif}
                primary={def.artwork.primaryColor}
                secondary={def.artwork.secondaryColor}
                accent={def.artwork.accentColor}
              />
            </div>
          </div>
        )}

        {/* Restrained bottom gradient strictly for name legibility */}
        {!tiny && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%]"
            style={{
              background:
                'linear-gradient(to top, rgba(12,14,18,0.96) 0%, rgba(12,14,18,0.72) 55%, rgba(12,14,18,0) 100%)',
            }}
            aria-hidden="true"
          />
        )}

        {/* Subtle animated highlight on UR cards in Detail / Cinematic mode */}
        {isUrAnimated && (
          <div
            className="pointer-events-none absolute inset-0 z-10 animate-pulse opacity-20"
            style={{
              background:
                'linear-gradient(125deg, transparent 25%, rgba(255,228,161,0.45) 50%, transparent 75%)',
            }}
            aria-hidden="true"
          />
        )}

        {/* Interactive restrained specular highlight in Detail mode */}
        {allowTilt && tilt && (
          <div
            className="pointer-events-none absolute inset-0 z-10 opacity-30"
            style={{
              background: `radial-gradient(circle at ${tilt.sx}% ${tilt.sy}%, rgba(255,240,178,0.55), transparent 55%)`,
            }}
            aria-hidden="true"
          />
        )}
      </div>

      {/* Original Pixel Corner Ornaments */}
      <PixelCornerOrnaments rarity={def.rarity} theme={theme} />

      {/* SEPARATE EDITABLE OVERLAY LAYER: Rarity, Class, Name, Level/Rank, Lock, EQ */}
      <div className="pointer-events-none absolute inset-0 z-30 flex flex-col justify-between p-1">
        {/* Top Row: Rarity + Class Glyph */}
        <div className="flex items-start justify-between gap-0.5">
          <span
            className={`font-pixel border leading-none ${tiny ? 'px-0.5 py-0.5 text-[6px]' : 'px-1 py-0.5 text-[7px]'}`}
            style={{
              backgroundColor: theme.badgeBg,
              color: theme.badgeText,
              borderColor: theme.outer,
            }}
          >
            {def.rarity}
          </span>
          <span
            className="flex items-center justify-center border bg-[#0C0E12]/90 p-0.5"
            style={{ borderColor: theme.plateBorder }}
            title={CARD_CLASS_DISPLAY_LABELS[def.requiredClass][lang]}
          >
            <ClassGlyph riderClass={def.requiredClass} color={theme.corner} />
          </span>
        </div>

        {/* Bottom Plate */}
        {!tiny && (
          <div className="px-0.5 pb-0.5 text-center">
            <div
              className={`truncate font-bold leading-tight text-[#F3E6C9] drop-shadow-[0_1px_1px_rgba(0,0,0,0.95)] ${
                compact ? 'text-[7px]' : size === 'md' ? 'text-[8px]' : 'text-[10px]'
              }`}
            >
              {def.localizedName[lang]}
            </div>
            {(level !== undefined || rank !== undefined) && !compact && (
              <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[7px] font-semibold text-[#FFE4A1] tabular-nums drop-shadow-[0_1px_1px_rgba(0,0,0,0.95)]">
                {level !== undefined && <span>Lv.{level}</span>}
                {rank !== undefined && <span>R{rank}</span>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Independent Lock / Equipped Badges */}
      {locked && (
        <span
          className="pointer-events-none absolute right-1 top-5 z-40 border border-[#C9A353] bg-[#0C0E12]/90 px-0.5 text-[7px] leading-tight text-[#C9A353]"
          title="Locked"
        >
          🔒
        </span>
      )}
      {equipped && (
        <span
          className="pointer-events-none absolute bottom-1 right-1 z-40 border border-emerald-400 bg-emerald-950/95 px-1 text-[6px] font-bold leading-tight text-emerald-200"
          title="Equipped"
        >
          EQ
        </span>
      )}
    </div>
  );
});

/** Original stepped pixel Card Back shown during Card Summon reveal! */
export const SignatureCardBackArt = memo(function SignatureCardBackArt({
  accentColor = '#C9A353',
  className = '',
}: {
  accentColor?: string;
  className?: string;
}) {
  return (
    <div
      className={`relative aspect-[2/3] w-44 overflow-hidden border-2 bg-[#12151B] ${className}`}
      style={{
        borderColor: accentColor,
        boxShadow: `inset 0 0 0 3px #181C24, 0 0 28px ${accentColor}55`,
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage: `repeating-linear-gradient(45deg, ${accentColor} 0px, ${accentColor} 2px, transparent 2px, transparent 10px)`,
        }}
      />
      <div className="relative flex h-full w-full flex-col items-center justify-center p-4">
        <div
          className="flex h-24 w-24 rotate-45 items-center justify-center border-2"
          style={{ borderColor: accentColor, backgroundColor: '#0C0E12' }}
        >
          <span
            className="font-pixel -rotate-45 text-lg font-bold"
            style={{ color: accentColor }}
          >
            PRH
          </span>
        </div>
        <div
          className="font-pixel mt-8 text-[9px] tracking-[0.18em]"
          style={{ color: accentColor }}
        >
          CARD RECORD
        </div>
      </div>
    </div>
  );
});
