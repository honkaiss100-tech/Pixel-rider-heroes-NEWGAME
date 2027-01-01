/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  BACKGROUND_REGISTRY,
  DEFAULT_PLAYER_PROFILE,
  LOBBY_MENU_ITEMS,
  RIDER_LOBBY_CONFIGS,
  loadHomePreferences,
  resolveActiveBackground,
  resolveActiveLobby,
  saveHomePreferences,
} from './homeData';
import type {
  BackgroundMatchMode,
  HomePreferences,
  LobbyNavId,
  VisualQuality,
} from './homeData';
import { UI_STRINGS, useLanguage } from './i18n';
import { ProgressionItemIcon } from './ProgressionItemIcon';
import { GOLD_ITEM_ID, ITEM_BY_ID } from './progression/itemDatabase';

interface HomeScreenProps {
  isPortrait: boolean;
  playerGold?: number;
  onReturnToTitle: () => void;
  onOpenHeroes: () => void;
  onOpenGameModes?: () => void;
  onOpenTeam?: () => void;
  onOpenPreBattle?: () => void;
  onOpenInventory?: () => void;
  onOpenSummon?: () => void;
  hasDevBackup?: boolean;
  onDevUnlockAll?: (options: { maxAllRiders: boolean }) => {
    ok: boolean;
    messageTh: string;
    messageEn: string;
  };
  onDevRestoreSave?: () => {
    ok: boolean;
    messageTh: string;
    messageEn: string;
  };
}

type ActiveModal =
  | null
  | { kind: 'customize' }
  | { kind: 'settings' }
  | { kind: 'dev' }
  | { kind: 'notice'; title: string; bodyEn: string; bodyTh: string };

interface EmberParticle {
  id: number;
  left: string;
  bottom: string;
  size: number;
  color: string;
  driftX: string;
  delay: string;
  duration: string;
  desktopOnly: boolean;
}

const GAME_ICON_SRC = '/assets/aistudio/IMG_2827_68b68638.png';

// Single lightweight ember particle layer (20 max desktop, 10 max mobile via CSS)
const EMBER_PARTICLES: readonly EmberParticle[] = [
  { id: 1, left: '12%', bottom: '8%', size: 4, color: '#FFC857', driftX: '18px', delay: '0s', duration: '6.2s', desktopOnly: false },
  { id: 2, left: '22%', bottom: '12%', size: 3, color: '#FF7A1A', driftX: '-14px', delay: '1.1s', duration: '5.8s', desktopOnly: false },
  { id: 3, left: '34%', bottom: '6%', size: 4, color: '#FFF0B3', driftX: '22px', delay: '2.4s', duration: '6.8s', desktopOnly: false },
  { id: 4, left: '49%', bottom: '16%', size: 3, color: '#FF7A1A', driftX: '-16px', delay: '0.6s', duration: '5.4s', desktopOnly: false },
  { id: 5, left: '60%', bottom: '14%', size: 4, color: '#FFC857', driftX: '20px', delay: '3.2s', duration: '6.5s', desktopOnly: false },
  { id: 6, left: '68%', bottom: '18%', size: 3, color: '#EF4444', driftX: '-12px', delay: '1.8s', duration: '5.6s', desktopOnly: false },
  { id: 7, left: '76%', bottom: '10%', size: 4, color: '#FF9A3C', driftX: '16px', delay: '4.1s', duration: '6.9s', desktopOnly: false },
  { id: 8, left: '84%', bottom: '15%', size: 3, color: '#FFC857', driftX: '-20px', delay: '2.9s', duration: '6.0s', desktopOnly: false },
  { id: 9, left: '28%', bottom: '20%', size: 3, color: '#EF4444', driftX: '12px', delay: '3.8s', duration: '5.9s', desktopOnly: false },
  { id: 10, left: '54%', bottom: '8%', size: 4, color: '#FF7A1A', driftX: '-18px', delay: '0.3s', duration: '6.4s', desktopOnly: false },
  { id: 11, left: '8%', bottom: '18%', size: 3, color: '#FF9A3C', driftX: '15px', delay: '2.1s', duration: '6.1s', desktopOnly: true },
  { id: 12, left: '16%', bottom: '24%', size: 3, color: '#FFC857', driftX: '-10px', delay: '4.6s', duration: '7.1s', desktopOnly: true },
  { id: 13, left: '41%', bottom: '10%', size: 3, color: '#FFF0B3', driftX: '14px', delay: '1.5s', duration: '5.7s', desktopOnly: true },
  { id: 14, left: '46%', bottom: '22%', size: 2, color: '#FF7A1A', driftX: '-12px', delay: '3.5s', duration: '6.3s', desktopOnly: true },
  { id: 15, left: '63%', bottom: '24%', size: 3, color: '#FFC857', driftX: '18px', delay: '0.9s', duration: '6.7s', desktopOnly: true },
  { id: 16, left: '72%', bottom: '6%', size: 4, color: '#FF7A1A', driftX: '-16px', delay: '2.7s', duration: '6.0s', desktopOnly: true },
  { id: 17, left: '80%', bottom: '22%', size: 3, color: '#FFF0B3', driftX: '12px', delay: '4.4s', duration: '6.6s', desktopOnly: true },
  { id: 18, left: '90%', bottom: '10%', size: 3, color: '#EF4444', driftX: '-18px', delay: '1.3s', duration: '5.5s', desktopOnly: true },
  { id: 19, left: '57%', bottom: '28%', size: 2, color: '#FF9A3C', driftX: '10px', delay: '3.9s', duration: '6.2s', desktopOnly: true },
  { id: 20, left: '31%', bottom: '4%', size: 3, color: '#FFC857', driftX: '-14px', delay: '0.8s', duration: '6.4s', desktopOnly: true },
];

function PixelIcon({ name }: { name: string }) {
  switch (name) {
    case 'ADVENTURE':
      return (
        <svg viewBox="0 0 16 16" className="h-5 w-5" shapeRendering="crispEdges">
          <rect x="7" y="1" width="2" height="2" fill="#FFF0B3" />
          <rect x="6" y="3" width="4" height="2" fill="#FFC857" />
          <rect x="5" y="5" width="6" height="4" fill="#FF7A1A" />
          <rect x="4" y="7" width="8" height="4" fill="#EF4444" />
          <rect x="6" y="9" width="4" height="4" fill="#FFC857" />
          <rect x="7" y="11" width="2" height="2" fill="#FFF0B3" />
        </svg>
      );
    case 'GAME_MODES':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="2" y="2" width="5" height="5" fill="currentColor" />
          <rect x="9" y="2" width="5" height="5" fill="currentColor" />
          <rect x="2" y="9" width="5" height="5" fill="currentColor" />
          <rect x="9" y="9" width="5" height="5" fill="#FFC857" />
        </svg>
      );
    case 'HEROES':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="6" y="2" width="4" height="4" fill="currentColor" />
          <rect x="4" y="6" width="8" height="5" fill="currentColor" />
          <rect x="5" y="11" width="2" height="3" fill="currentColor" />
          <rect x="9" y="11" width="2" height="3" fill="currentColor" />
        </svg>
      );
    case 'TEAM':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="2" y="4" width="3" height="3" fill="currentColor" />
          <rect x="1" y="8" width="5" height="4" fill="currentColor" />
          <rect x="11" y="4" width="3" height="3" fill="currentColor" />
          <rect x="10" y="8" width="5" height="4" fill="currentColor" />
          <rect x="6" y="2" width="4" height="4" fill="currentColor" />
          <rect x="5" y="7" width="6" height="6" fill="currentColor" />
        </svg>
      );
    case 'SUMMON':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="7" y="1" width="2" height="14" fill="currentColor" />
          <rect x="1" y="7" width="14" height="2" fill="currentColor" />
          <rect x="5" y="5" width="6" height="6" fill="currentColor" />
          <rect x="7" y="7" width="2" height="2" fill="#0B1020" />
        </svg>
      );
    case 'SHOP':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="2" y="3" width="12" height="3" fill="currentColor" />
          <rect x="3" y="6" width="10" height="8" fill="currentColor" />
          <rect x="6" y="9" width="4" height="5" fill="#0B1020" />
        </svg>
      );
    case 'CODEX':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="3" y="2" width="10" height="12" fill="currentColor" />
          <rect x="5" y="4" width="6" height="2" fill="#0B1020" />
          <rect x="5" y="8" width="6" height="1" fill="#0B1020" />
          <rect x="5" y="10" width="4" height="1" fill="#0B1020" />
        </svg>
      );
    case 'missions':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="3" y="2" width="10" height="12" fill="currentColor" />
          <rect x="6" y="1" width="4" height="2" fill="#FFC857" />
          <rect x="5" y="6" width="6" height="1" fill="#0B1020" />
          <rect x="5" y="9" width="6" height="1" fill="#0B1020" />
          <rect x="5" y="11" width="4" height="1" fill="#0B1020" />
        </svg>
      );
    case 'bag':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="6" y="2" width="4" height="2" fill="currentColor" />
          <rect x="3" y="4" width="10" height="10" fill="currentColor" />
          <rect x="5" y="7" width="6" height="2" fill="#0B1020" />
          <rect x="7" y="7" width="2" height="4" fill="#FFC857" />
        </svg>
      );
    case 'mail':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="2" y="4" width="12" height="9" fill="currentColor" />
          <rect x="3" y="5" width="2" height="2" fill="#0B1020" />
          <rect x="5" y="7" width="2" height="2" fill="#0B1020" />
          <rect x="7" y="8" width="2" height="2" fill="#0B1020" />
          <rect x="9" y="7" width="2" height="2" fill="#0B1020" />
          <rect x="11" y="5" width="2" height="2" fill="#0B1020" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges">
          <rect x="6" y="1" width="4" height="14" fill="currentColor" />
          <rect x="1" y="6" width="14" height="4" fill="currentColor" />
          <rect x="3" y="3" width="10" height="10" fill="currentColor" />
          <rect x="6" y="6" width="4" height="4" fill="#0B1020" />
        </svg>
      );
    case 'gems':
      return (
        <svg viewBox="0 0 12 12" className="h-3.5 w-3.5 shrink-0" shapeRendering="crispEdges">
          <rect x="4" y="1" width="4" height="2" fill="#B8F0FF" />
          <rect x="2" y="3" width="8" height="4" fill="#45D9FF" />
          <rect x="4" y="7" width="4" height="2" fill="#1E88C7" />
          <rect x="5" y="9" width="2" height="2" fill="#0E4B78" />
          <rect x="3" y="3" width="2" height="2" fill="#F4F7FF" />
        </svg>
      );
    default:
      return null;
  }
}

export default function HomeScreen({
  isPortrait,
  playerGold,
  onReturnToTitle,
  onOpenHeroes,
  onOpenGameModes,
  onOpenTeam,
  onOpenPreBattle,
  onOpenInventory,
  onOpenSummon,
  hasDevBackup = false,
  onDevUnlockAll,
  onDevRestoreSave,
}: HomeScreenProps) {
  const { lang, setLang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [prefs, setPrefs] = useState<HomePreferences>(loadHomePreferences);
  const [activeNav, setActiveNav] = useState<LobbyNavId>('ADVENTURE');
  const [modal, setModal] = useState<ActiveModal>(null);
  const [devStatusMsg, setDevStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bgImgFailed, setBgImgFailed] = useState(false);
  const [riderImgFailed, setRiderImgFailed] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(
    typeof document !== 'undefined' ? document.hidden : false
  );

  const activeLobby = resolveActiveLobby(prefs.selectedRiderId);
  const activeBackground = resolveActiveBackground(prefs, activeLobby);
  const activeBgSrc =
    prefs.matchMode === 'AUTO'
      ? activeLobby.backgroundAsset
      : activeBackground.imageSrc ?? activeLobby.backgroundAsset;

  const animationsActive = prefs.quality === 'HIGH' && !isPortrait && !isTabHidden;

  const updatePrefs = useCallback((patch: Partial<HomePreferences>) => {
    setPrefs((prev) => {
      const next: HomePreferences = { ...prev, ...patch };
      saveHomePreferences(next);
      return next;
    });
  }, []);

  // Pause decorative animations when tab is hidden
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    setBgImgFailed(false);
  }, [activeBgSrc]);

  useEffect(() => {
    setRiderImgFailed(false);
  }, [activeLobby.characterArtwork]);

  useEffect(() => {
    if (!modal) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [modal]);

  const handleMenuSelect = useCallback(
    (id: LobbyNavId, label: string) => {
      setActiveNav(id);
      if (id === 'HEROES') {
        onOpenHeroes();
        return;
      }
      if (id === 'GAME_MODES' && onOpenGameModes) {
        onOpenGameModes();
        return;
      }
      if (id === 'TEAM' && onOpenTeam) {
        onOpenTeam();
        return;
      }
      if (id === 'ADVENTURE' && onOpenPreBattle) {
        onOpenPreBattle();
        return;
      }
      if (id === 'SUMMON' && onOpenSummon) {
        onOpenSummon();
        return;
      }
      setModal({
        kind: 'notice',
        title: label.toUpperCase(),
        bodyEn: `${label} is reserved for an upcoming development phase and is not implemented in Phase 03.2.`,
        bodyTh: `เมนู ${label} เตรียมไว้สำหรับเฟสถัดไป ยังไม่เปิดใช้งานใน Phase 03.2`,
      });
    },
    [onOpenGameModes, onOpenHeroes, onOpenPreBattle, onOpenSummon, onOpenTeam]
  );

  const handleNotice = useCallback((title: string, bodyEn: string, bodyTh: string) => {
    setModal({ kind: 'notice', title, bodyEn, bodyTh });
  }, []);

  const handleQualityChange = useCallback(
    (quality: VisualQuality) => {
      updatePrefs({ quality });
    },
    [updatePrefs]
  );

  const handleMatchModeChange = useCallback(
    (matchMode: BackgroundMatchMode) => {
      updatePrefs({ matchMode });
    },
    [updatePrefs]
  );

  const riderPlacementStyle = {
    left: `${activeLobby.characterPosition.xPercent}%`,
    height: `${activeLobby.characterPosition.heightPercent}%`,
    aspectRatio: `${activeLobby.artworkWidth} / ${activeLobby.artworkHeight}`,
  } as CSSProperties;

  return (
    <section
      className={`lobby-shell ${!animationsActive ? 'lobby-anim-paused' : ''}`}
      aria-label="PIXEL RIDER HEROES Home Lobby"
    >
      {/* LAYER 1: Full-Bleed HD Pixel Art Background (Kuuga Burning Church) */}
      <div className="lobby-bg-layer" aria-hidden="true">
        <div className={`lobby-bg-motion ${prefs.quality === 'HIGH' ? 'lobby-bg-pan' : ''}`}>
          {activeBgSrc && !bgImgFailed ? (
            <img
              src={activeBgSrc}
              alt={`${activeBackground.name} pixel art background`}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setBgImgFailed(true)}
              className="pixel-art block h-full w-full object-cover object-center"
            />
          ) : (
            <div className="lobby-bg-fallback" />
          )}
        </div>

        {/* LAYER 2: Environmental Lighting, Flame Flicker & Ceiling Smoke */}
        {prefs.quality === 'HIGH' && activeLobby.ambientEffect === 'embers' && (
          <div className="lobby-env-fx" aria-hidden="true">
            <div className="church-fire-flicker" />
            <div className="church-smoke church-smoke-left" />
            <div className="church-smoke church-smoke-right" />
          </div>
        )}

        {/* Measured readability scrims (never opaque boxes) */}
        <div className="lobby-scrims" />
      </div>

      {/* LAYER 3: Frameless Transparent Full Art Rider (Kuuga Mighty Form) */}
      <div className="lobby-rider-layer" aria-label={`${activeLobby.riderName} ${activeLobby.formName}`}>
        <div
          className={`lobby-rider-anchor ${
            prefs.quality === 'HIGH' ? 'lobby-rider-breathe' : ''
          }`}
          style={riderPlacementStyle}
        >
          {activeLobby.characterArtwork && !riderImgFailed ? (
            <>
              <img
                src={activeLobby.characterArtwork}
                alt={`${activeLobby.riderName} ${activeLobby.formName}`}
                width={activeLobby.artworkWidth}
                height={activeLobby.artworkHeight}
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setRiderImgFailed(true)}
                className="pixel-art lobby-rider-art block h-full w-full object-contain"
              />

              {/* Aligned subtle red compound eye & Arcle belt gem glow (moves in lockstep with breathing) */}
              {prefs.quality === 'HIGH' && activeLobby.riderId === 'heisei_01_kuuga' && (
                <svg
                  className="kuuga-energy-svg"
                  viewBox={`0 0 ${activeLobby.artworkWidth} ${activeLobby.artworkHeight}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <radialGradient id="kuuga-red-glow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#FF5232" stopOpacity="0.95" />
                      <stop offset="65%" stopColor="#E11D48" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#E11D48" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <g className="kuuga-eyes-pulse">
                    <ellipse cx="180" cy="236" rx="19" ry="31" fill="url(#kuuga-red-glow)" />
                    <ellipse cx="282" cy="228" rx="36" ry="46" fill="url(#kuuga-red-glow)" />
                  </g>
                  <ellipse
                    cx="348"
                    cy="848"
                    rx="29"
                    ry="29"
                    fill="url(#kuuga-red-glow)"
                    className="kuuga-arcle-pulse"
                  />
                </svg>
              )}
            </>
          ) : (
            <div className="lobby-rider-fallback">
              <img
                src={GAME_ICON_SRC}
                alt="Rider fallback"
                width={64}
                height={64}
                referrerPolicy="no-referrer"
                className="pixel-art mb-3 h-16 w-16 border-2 border-[#FFC857]"
              />
              <span className="font-pixel text-xs text-[#FFC857]">
                {activeLobby.riderName}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* LAYER 4: Foreground Square Pixel Ember Particles (max 20 desktop / 10 mobile) */}
      {prefs.quality === 'HIGH' && activeLobby.ambientEffect === 'embers' && (
        <div className="lobby-embers-layer" aria-hidden="true">
          {EMBER_PARTICLES.map((ember) => {
            const style = {
              left: ember.left,
              bottom: ember.bottom,
              width: `${ember.size}px`,
              height: `${ember.size}px`,
              backgroundColor: ember.color,
              '--em-x': ember.driftX,
              '--em-delay': ember.delay,
              '--em-dur': ember.duration,
            } as CSSProperties;

            return (
              <span
                key={ember.id}
                className={`lobby-ember ${ember.desktopOnly ? 'lobby-ember-desktop-only' : ''}`}
                style={style}
              />
            );
          })}
        </div>
      )}

      {/* LAYER 5: Minimal Floating CZN-Inspired UI Overlay */}
      <div className="lobby-ui-layer">
        {/* TOP LEFT — Compact Floating Player Profile */}
        <div className="lobby-profile" aria-label="Player profile">
          <img
            src={GAME_ICON_SRC}
            alt="Player avatar"
            width={40}
            height={40}
            referrerPolicy="no-referrer"
            className="pixel-art h-10 w-10 shrink-0 border border-[#FFC857]/80 bg-[#0B1020]"
          />
          <div className="lobby-rank-block">
            <span className="text-[9px] font-semibold tracking-wider text-[#C7D5E5]">
              LV
            </span>
            <span className="font-pixel text-base leading-none text-[#F4F7FF] tabular-nums">
              {DEFAULT_PLAYER_PROFILE.rank}
            </span>
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold tracking-wide text-[#F4F7FF] lobby-text-shadow">
              {DEFAULT_PLAYER_PROFILE.name}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="lobby-exp-track" role="progressbar" aria-valuenow={DEFAULT_PLAYER_PROFILE.expPercent} aria-valuemin={0} aria-valuemax={100} aria-label="EXP progress">
                <div
                  className="lobby-exp-fill"
                  style={{ width: `${DEFAULT_PLAYER_PROFILE.expPercent}%` }}
                />
              </div>
              <span className="text-[10px] text-[#C7D5E5] tabular-nums lobby-text-shadow">
                {DEFAULT_PLAYER_PROFILE.expPercent}%
              </span>
            </div>
          </div>
        </div>

        {/* TOP RIGHT — Resources & Secondary Utility Icons */}
        <div className="lobby-top-right">
          <div className="lobby-currencies" aria-label="Resources">
            <span
              className="flex items-center gap-1.5 text-xs font-semibold text-[#FFC857] tabular-nums lobby-text-shadow"
              title={`${ITEM_BY_ID[GOLD_ITEM_ID]?.name} — ${ITEM_BY_ID[GOLD_ITEM_ID]?.description}`}
            >
              <ProgressionItemIcon itemId={GOLD_ITEM_ID} className="h-4 w-4 shrink-0" showTooltip />
              {(playerGold ?? DEFAULT_PLAYER_PROFILE.gold).toLocaleString()}
            </span>
            <span className="text-[#C7D5E5]/35" aria-hidden="true">
              /
            </span>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#45D9FF] tabular-nums lobby-text-shadow">
              <PixelIcon name="gems" />
              {DEFAULT_PLAYER_PROFILE.gems}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="lobby-icon-btn"
              aria-label="Missions"
              title="Missions"
              onClick={() =>
                handleNotice(
                  'MISSIONS',
                  'Missions are reserved for a future phase.',
                  'ระบบภารกิจเตรียมไว้สำหรับเฟสถัดไป'
                )
              }
            >
              <PixelIcon name="missions" />
            </button>
            <button
              type="button"
              className="lobby-icon-btn"
              aria-label={lang === 'th' ? 'คลังอุปกรณ์' : 'Equipment Inventory'}
              title={lang === 'th' ? 'คลังอุปกรณ์' : 'Equipment Inventory'}
              data-action="open-home-inventory"
              onClick={() => {
                if (onOpenInventory) {
                  onOpenInventory();
                } else {
                  handleNotice(
                    'INVENTORY',
                    'Inventory / Bag is reserved for a future phase.',
                    'ระบบกระเป๋าไอเทมเตรียมไว้สำหรับเฟสถัดไป'
                  );
                }
              }}
            >
              <PixelIcon name="bag" />
            </button>
            <button
              type="button"
              className="lobby-icon-btn"
              aria-label="Mail"
              title="Mail"
              onClick={() =>
                handleNotice(
                  'MAIL',
                  'Mail is reserved for a future phase.',
                  'ระบบจดหมายเตรียมไว้สำหรับเฟสถัดไป'
                )
              }
            >
              <PixelIcon name="mail" />
            </button>
            {onDevUnlockAll && (
              <button
                type="button"
                className={`lobby-icon-btn px-2 text-[9px] font-bold tracking-wider ${
                  hasDevBackup
                    ? '!border-[#C9A353] !bg-[#3B2E12] !text-[#F3E6C9]'
                    : '!text-[#C9A353]'
                }`}
                style={{ width: 'auto', minWidth: '40px' }}
                aria-label="DEV Mode"
                title={lang === 'th' ? 'โหมด DEV ปลดล็อกทั้งหมด' : 'DEV Unlock All Mode'}
                data-action="open-dev-modal"
                onClick={() => {
                  setDevStatusMsg(null);
                  setModal({ kind: 'dev' });
                }}
              >
                <span className="font-pixel">DEV</span>
              </button>
            )}
            <button
              type="button"
              className="lobby-icon-btn"
              aria-label="Settings"
              title="Settings"
              onClick={() => setModal({ kind: 'settings' })}
            >
              <PixelIcon name="settings" />
            </button>
          </div>
        </div>

        {/* RIGHT SIDE — Vertical Floating Navigation Menu (CZN composition) */}
        <nav className="lobby-right-nav" aria-label="Main navigation">
          {LOBBY_MENU_ITEMS.map((item) => {
            const isSelected = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleMenuSelect(item.id, item.label)}
                className={`lobby-nav-row ${
                  item.featured ? 'lobby-nav-featured' : ''
                } ${isSelected ? 'lobby-nav-selected' : ''}`}
              >
                <span className="flex flex-col items-end leading-tight">
                  <span
                    className={
                      item.featured
                        ? 'lobby-featured-label'
                        : 'lobby-menu-label'
                    }
                  >
                    {item.label}
                  </span>
                  <span className="lobby-menu-sub">{item.subtitle}</span>
                </span>
                <span
                  className={
                    item.featured
                      ? 'lobby-featured-emblem'
                      : 'lobby-menu-emblem'
                  }
                  aria-hidden="true"
                >
                  <PixelIcon name={item.id} />
                </span>
              </button>
            );
          })}
        </nav>

        {/* BOTTOM LEFT — Lightweight Floating Rider Information */}
        <div className="lobby-rider-meta" aria-label="Active Rider details">
          <div className="text-[10px] font-semibold tracking-[0.14em] text-[#C9A353] lobby-text-shadow">
            {activeLobby.eraLabel}
          </div>
          <h1 className="font-pixel mt-1 text-xs leading-snug tracking-wide text-[#F3E6C9] sm:text-sm lobby-text-shadow">
            {activeLobby.riderName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#C2C8D4] lobby-text-shadow">
            <span className="font-semibold text-[#F3E6C9]">
              {activeLobby.formName}
            </span>
            <span aria-hidden="true" className="text-[#C9A353]/75">
              ·
            </span>
            <span>{activeBackground.name}</span>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              className="lobby-change-btn"
              onClick={() => setModal({ kind: 'customize' })}
            >
              {t.changeRider}
            </button>
            <button
              type="button"
              className="lobby-subtle-btn"
              onClick={onReturnToTitle}
            >
              {t.titleBtn}
            </button>
          </div>
        </div>
      </div>

      {/* LIGHTWEIGHT MODALS (Customize / Settings / Future Notice) */}
      {modal && (
        <div
          className="home-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setModal(null)}
        >
          <div className="home-modal-card" onClick={(e) => e.stopPropagation()}>
            {modal.kind === 'customize' && (
              <>
                <div className="flex items-center justify-between gap-4 border-b border-[#C7D5E5]/20 pb-3">
                  <h2 className="font-pixel text-xs text-[#FFC857] sm:text-sm">
                    LOBBY CUSTOMIZATION
                  </h2>
                  <button
                    type="button"
                    className="home-mini-btn"
                    onClick={() => setModal(null)}
                  >
                    CLOSE
                  </button>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-2 font-pixel text-[10px] text-[#45D9FF]">
                      HOME RIDER
                    </div>
                    <div className="space-y-2">
                      {RIDER_LOBBY_CONFIGS.map((rider) => (
                        <button
                          key={rider.riderId}
                          type="button"
                          onClick={() => updatePrefs({ selectedRiderId: rider.riderId })}
                          className={`home-select-row ${
                            prefs.selectedRiderId === rider.riderId
                              ? 'home-select-row-active'
                              : ''
                          }`}
                        >
                          <span className="font-semibold text-[#F4F7FF]">
                            {rider.riderName}
                          </span>
                          <span className="text-[11px] text-[#C7D5E5]">
                            {rider.formName} · {rider.locationName}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 font-pixel text-[10px] text-[#45D9FF]">
                      BACKGROUND MODE
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleMatchModeChange('AUTO')}
                        className={`home-toggle-btn ${
                          prefs.matchMode === 'AUTO' ? 'home-toggle-btn-active' : ''
                        }`}
                      >
                        AUTO MATCH
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMatchModeChange('CUSTOM')}
                        className={`home-toggle-btn ${
                          prefs.matchMode === 'CUSTOM' ? 'home-toggle-btn-active' : ''
                        }`}
                      >
                        CUSTOM MATCH
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-[#C7D5E5]">
                      {prefs.matchMode === 'AUTO'
                        ? 'Matches each Rider with their signature series scene.'
                        : 'Select Rider and location independently as new scenes unlock.'}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-2 font-pixel text-[10px] text-[#45D9FF]">
                    ENVIRONMENTS (1 / {BACKGROUND_REGISTRY.length} READY)
                  </div>
                  <div className="home-bg-list">
                    {BACKGROUND_REGISTRY.map((bg) => {
                      const isSelected = activeBackground.id === bg.id;
                      return (
                        <button
                          key={bg.id}
                          type="button"
                          disabled={!bg.available || prefs.matchMode === 'AUTO'}
                          onClick={() => updatePrefs({ selectedBackgroundId: bg.id })}
                          className={`home-bg-row ${
                            isSelected ? 'home-bg-row-active' : ''
                          } ${!bg.available ? 'home-bg-row-locked' : ''}`}
                        >
                          <span className="truncate text-left text-xs text-[#F4F7FF]">
                            <span className="mr-1.5 text-[10px] text-[#C7D5E5]/70 tabular-nums">
                              {String(bg.order).padStart(2, '0')}
                            </span>
                            {bg.name}
                          </span>
                          <span className="shrink-0 text-[10px] text-[#C7D5E5]">
                            {bg.available ? 'ACTIVE' : 'SOON'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {modal.kind === 'settings' && (
              <>
                <div className="flex items-center justify-between gap-4 border-b border-[#C7D5E5]/20 pb-3">
                  <h2 className="font-pixel text-xs text-[#FFC857] sm:text-sm">
                    {t.settings}
                  </h2>
                  <button
                    type="button"
                    className="home-mini-btn"
                    onClick={() => setModal(null)}
                  >
                    {t.close}
                  </button>
                </div>

                <div className="mt-4">
                  <div className="mb-2 font-pixel text-[10px] text-[#45D9FF]">
                    {t.languageLabel}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setLang('th')}
                      aria-pressed={lang === 'th'}
                      className={`home-toggle-btn ${
                        lang === 'th' ? 'home-toggle-btn-active' : ''
                      }`}
                    >
                      ภาษาไทย (TH)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLang('en')}
                      aria-pressed={lang === 'en'}
                      className={`home-toggle-btn ${
                        lang === 'en' ? 'home-toggle-btn-active' : ''
                      }`}
                    >
                      ENGLISH (EN)
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-2 font-pixel text-[10px] text-[#45D9FF]">
                    {t.visualQuality}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleQualityChange('HIGH')}
                      className={`home-toggle-btn ${
                        prefs.quality === 'HIGH' ? 'home-toggle-btn-active' : ''
                      }`}
                    >
                      HIGH
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQualityChange('LOW')}
                      className={`home-toggle-btn ${
                        prefs.quality === 'LOW' ? 'home-toggle-btn-active' : ''
                      }`}
                    >
                      LOW
                    </button>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#C7D5E5]">
                    {lang === 'th'
                      ? 'HIGH เปิดเอฟเฟกต์สะเก็ดไฟ แสงไฟโบสถ์ ควัน การหายใจ และแสงตา/เข็มขัด LOW ปิดเอฟเฟกต์เพื่อประหยัดแบตเตอรี่'
                      : 'HIGH enables embers, firelight flicker, smoke, Rider breathing, and eye/belt glow. LOW keeps the scene still for maximum battery life.'}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#C7D5E5]/20 pt-4">
                  {onDevUnlockAll ? (
                    <button
                      type="button"
                      className="home-mini-btn !border-[#C9A353] !text-[#C9A353]"
                      onClick={() => {
                        setDevStatusMsg(null);
                        setModal({ kind: 'dev' });
                      }}
                    >
                      {lang === 'th' ? 'โหมด DEV' : 'DEV MODE'}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    className="pixel-button"
                    onClick={() => {
                      setModal(null);
                      onReturnToTitle();
                    }}
                  >
                    {t.returnToTitle}
                  </button>
                </div>
              </>
            )}

            {modal.kind === 'dev' && (
              <>
                <div className="flex items-center justify-between gap-4 border-b border-[#C9A353]/35 pb-3">
                  <h2 className="font-pixel text-xs text-[#C9A353] sm:text-sm">
                    {lang === 'th' ? 'โหมด DEV — ปลดล็อกทั้งหมด' : 'DEV MODE — UNLOCK ALL'}
                  </h2>
                  <button
                    type="button"
                    className="home-mini-btn"
                    onClick={() => setModal(null)}
                  >
                    {t.close}
                  </button>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[#F3E6C9]/90">
                  {lang === 'th'
                    ? 'ปลดล็อกไรเดอร์และฟอร์มทุกตัว ด่าน Chapter 1 ทั้งหมด ดันเจี้ยน 5 แห่งครบทุกระดับ Gold 99,999,999 ไอเทม/วัตถุดิบทุกชนิดอย่างละ 9,999 และอุปกรณ์ UR ครบ 12 เซ็ต (48 ชิ้น) + SECRET 4 ชิ้น พร้อมขยายคลัง 2,000 ช่อง ระบบจะสำรองเซฟเดิมไว้ให้อัตโนมัติ'
                    : 'Unlocks all Riders & forms, all Chapter 1 stages, all 5 Resource Dungeons (EASY–MASTER), 99,999,999 Gold, 9,999 of every item/material, 48 UR gear (all 12 sets) + 4 SECRET weapons, and 2,000 inventory slots. Your original save is backed up automatically.'}
                </p>

                {hasDevBackup && (
                  <div className="mt-2.5 border border-[#C9A353]/60 bg-[#241E12] px-2.5 py-1.5 text-[11px] text-[#F3E6C9]">
                    {lang === 'th'
                      ? 'มีข้อมูลสำรองเซฟเดิมก่อนเปิดโหมด DEV พร้อมกู้คืนได้ทุกเมื่อ'
                      : 'Pre-DEV save backup detected — you can restore your original save anytime.'}
                  </div>
                )}

                {devStatusMsg && (
                  <div
                    role="status"
                    className={`mt-2.5 border px-2.5 py-1.5 text-[11px] ${
                      devStatusMsg.ok
                        ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
                        : 'border-[#8F3138] bg-[#241315] text-rose-200'
                    }`}
                  >
                    {devStatusMsg.text}
                  </div>
                )}

                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    data-action="dev-unlock-all"
                    className="pixel-button w-full justify-center text-center"
                    onClick={() => {
                      if (!onDevUnlockAll) return;
                      const res = onDevUnlockAll({ maxAllRiders: false });
                      setDevStatusMsg({
                        ok: res.ok,
                        text: lang === 'th' ? res.messageTh : res.messageEn,
                      });
                    }}
                  >
                    {lang === 'th'
                      ? 'ปลดล็อกทั้งหมด + ทรัพยากรเต็ม'
                      : 'UNLOCK ALL + FULL RESOURCES'}
                  </button>

                  <button
                    type="button"
                    data-action="dev-max-all-riders"
                    className="home-toggle-btn home-toggle-btn-active w-full justify-center py-2.5 text-center font-bold"
                    onClick={() => {
                      if (!onDevUnlockAll) return;
                      const res = onDevUnlockAll({ maxAllRiders: true });
                      setDevStatusMsg({
                        ok: res.ok,
                        text: lang === 'th' ? res.messageTh : res.messageEn,
                      });
                    }}
                  >
                    {lang === 'th'
                      ? 'ปลดล็อกทั้งหมด + อัปไรเดอร์ทุกตัว Lv.100 สูงสุด'
                      : 'UNLOCK ALL + MAX ALL RIDERS (LV.100 / UR / 5★)'}
                  </button>

                  {hasDevBackup && onDevRestoreSave && (
                    <button
                      type="button"
                      data-action="dev-restore-save"
                      className="home-mini-btn w-full justify-center border-[#8F3138] py-2 text-center text-[#FCA5A5] hover:bg-[#8F3138]/30"
                      onClick={() => {
                        const res = onDevRestoreSave();
                        setDevStatusMsg({
                          ok: res.ok,
                          text: lang === 'th' ? res.messageTh : res.messageEn,
                        });
                      }}
                    >
                      {lang === 'th'
                        ? 'กู้คืนเซฟเดิมก่อนเปิดโหมด DEV'
                        : 'RESTORE ORIGINAL SAVE'}
                    </button>
                  )}
                </div>
              </>
            )}

            {modal.kind === 'notice' && (
              <>
                <div className="flex items-center justify-between gap-4 border-b border-[#C7D5E5]/20 pb-3">
                  <h2 className="font-pixel text-xs text-[#FFC857] sm:text-sm">
                    {modal.title}
                  </h2>
                  <button
                    type="button"
                    className="home-mini-btn"
                    onClick={() => setModal(null)}
                  >
                    CLOSE
                  </button>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-[#F4F7FF]">
                  {modal.bodyEn}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#C7D5E5]">
                  {modal.bodyTh}
                </p>
                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    className="pixel-button"
                    onClick={() => setModal(null)}
                  >
                    OK
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
