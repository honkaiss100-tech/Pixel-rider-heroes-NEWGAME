/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import HomeScreen from './HomeScreen';
import HeroesScreen, { DEFAULT_ARCHIVE_STATE } from './HeroesScreen';
import type { ArchiveState } from './HeroesScreen';
import RiderDetailsScreen from './RiderDetailsScreen';
import BattleSpriteLabScreen from './BattleSpriteLabScreen';
import BattleScreen from './BattleScreen';
import TeamFormationScreen from './TeamFormationScreen';
import GameModeScreen from './modes/GameModeScreen';
import type { GameModeCardId } from './modes/GameModeScreen';
import DungeonSelectScreen from './modes/DungeonSelectScreen';
import DungeonDetailScreen from './modes/DungeonDetailScreen';
import type { ResourceDungeonId } from './progression/equipmentDatabase';
import {
  STARTER_RIDER_ID,
  createDevAllRidersRoster,
  loadPlayerRoster,
  savePlayerRoster,
} from './riderDatabase';
import type { PlayerRosterSaveData } from './riderDatabase';
import {
  loadPlayerInventory,
  savePlayerInventory,
} from './progression/itemDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import {
  loadTeamFormationState,
  saveTeamFormationState,
} from './teamFormation';
import type {
  AutoSaveStatus,
  BattleEntrySnapshot,
  TeamFormationMode,
  TeamFormationState,
} from './teamFormation';

type Screen =
  | 'title'
  | 'home'
  | 'heroes'
  | 'details'
  | 'spritelab'
  | 'team'
  | 'battle'
  | 'modes'
  | 'dungeons'
  | 'dungeonDetail';

interface CoverFrame {
  width: number;
  height: number;
  left: number;
  top: number;
}

interface FloatingCrystal {
  id: number;
  left: string;
  top: string;
  width: number;
  height: number;
  delay: string;
  duration: string;
}

interface AmbientParticle {
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  delay: string;
  duration: string;
  desktopOnly: boolean;
}

interface SparkBurstItem {
  id: number;
  x0: string;
  y0: string;
  x1: string;
  y1: string;
  color: string;
}

const GAME_ICON_SRC = '/assets/aistudio/IMG_2827_68b68638.png';
const TITLE_ARTWORK_SRC = '/assets/aistudio/IMG_2877_1c0dd6e3.png';
const TITLE_ARTWORK_WIDTH = 1344;
const TITLE_ARTWORK_HEIGHT = 756;
const TITLE_ARTWORK_RATIO = TITLE_ARTWORK_WIDTH / TITLE_ARTWORK_HEIGHT;
// Keep the bottom crop below the PRESS START pixel highlight (ends at 95.7% height)
const MAX_BOTTOM_CROP_RATIO = 0.036;

// Total start transition <= 800ms (220ms sparkle highlight + 380ms fade = 600ms)
const START_SPARK_MS = 220;
const FADE_DURATION_MS = 380;
const RETURN_FADE_DURATION_MS = 280;

// Exact SVG polygons inside the 1344x756 title artwork
const LEFT_EYE_POINTS = '406,248 424,248 442,260 448,273 434,276 414,268 405,257';
const RIGHT_EYE_POINTS = '488,226 514,226 526,238 522,256 508,270 484,274 474,266 475,246';
const LOGO_CLIP_POINTS =
  '340,582 398,524 470,522 478,489 980,489 940,522 894,552 872,652 830,644 776,596 736,608 694,658 652,608 606,612 536,582';

// 4 small purple pixel crystals placed in open sky zones (clear of Riders, logo, and PRESS START)
const FLOATING_CRYSTALS: readonly FloatingCrystal[] = [
  { id: 1, left: '5.2%', top: '40%', width: 12, height: 16, delay: '0s', duration: '5.4s' },
  { id: 2, left: '32.6%', top: '9.2%', width: 10, height: 14, delay: '1.1s', duration: '6.0s' },
  { id: 3, left: '61.6%', top: '15.5%', width: 12, height: 16, delay: '2.3s', duration: '5.2s' },
  { id: 4, left: '92.4%', top: '31%', width: 10, height: 14, delay: '3.4s', duration: '5.8s' },
];

// 10 core particles (always rendered) + 10 desktop-only particles = 20 max desktop / 10 max mobile
const AMBIENT_PARTICLES: readonly AmbientParticle[] = [
  { id: 1, left: '6%', top: '52%', size: 4, color: '#45D9FF', delay: '0.4s', duration: '7.6s', desktopOnly: false },
  { id: 2, left: '12%', top: '26%', size: 3, color: '#FFC857', delay: '1.6s', duration: '8.2s', desktopOnly: false },
  { id: 3, left: '23%', top: '76%', size: 4, color: '#C06EFF', delay: '2.8s', duration: '7.0s', desktopOnly: false },
  { id: 4, left: '36%', top: '18%', size: 3, color: '#F4F7FF', delay: '0.9s', duration: '6.8s', desktopOnly: false },
  { id: 5, left: '47%', top: '14%', size: 4, color: '#FFC857', delay: '3.5s', duration: '8.0s', desktopOnly: false },
  { id: 6, left: '63%', top: '24%', size: 3, color: '#45D9FF', delay: '2.1s', duration: '7.4s', desktopOnly: false },
  { id: 7, left: '78%', top: '16%', size: 4, color: '#C06EFF', delay: '0.7s', duration: '7.8s', desktopOnly: false },
  { id: 8, left: '89%', top: '42%', size: 3, color: '#FFC857', delay: '3.1s', duration: '8.6s', desktopOnly: false },
  { id: 9, left: '94%', top: '62%', size: 4, color: '#45D9FF', delay: '1.2s', duration: '7.2s', desktopOnly: false },
  { id: 10, left: '18%', top: '64%', size: 3, color: '#F4F7FF', delay: '4.0s', duration: '6.6s', desktopOnly: false },
  { id: 11, left: '4%', top: '16%', size: 3, color: '#C06EFF', delay: '2.4s', duration: '8.4s', desktopOnly: true },
  { id: 12, left: '9%', top: '82%', size: 5, color: '#FFC857', delay: '1.1s', duration: '7.5s', desktopOnly: true },
  { id: 13, left: '29%', top: '10%', size: 3, color: '#45D9FF', delay: '4.4s', duration: '7.1s', desktopOnly: true },
  { id: 14, left: '41%', top: '42%', size: 3, color: '#F4F7FF', delay: '2.9s', duration: '6.9s', desktopOnly: true },
  { id: 15, left: '54%', top: '10%', size: 4, color: '#FFC857', delay: '1.8s', duration: '8.1s', desktopOnly: true },
  { id: 16, left: '68%', top: '12%', size: 3, color: '#C06EFF', delay: '3.7s', duration: '7.7s', desktopOnly: true },
  { id: 17, left: '83%', top: '28%', size: 4, color: '#F4F7FF', delay: '0.5s', duration: '7.3s', desktopOnly: true },
  { id: 18, left: '91%', top: '18%', size: 3, color: '#45D9FF', delay: '2.6s', duration: '8.3s', desktopOnly: true },
  { id: 19, left: '96%', top: '82%', size: 5, color: '#C06EFF', delay: '1.4s', duration: '7.9s', desktopOnly: true },
  { id: 20, left: '72%', top: '78%', size: 3, color: '#FFC857', delay: '4.2s', duration: '6.7s', desktopOnly: true },
];

const START_SPARKS: readonly SparkBurstItem[] = [
  { id: 1, x0: '-110px', y0: '-12px', x1: '-148px', y1: '-32px', color: '#FFC857' },
  { id: 2, x0: '-92px', y0: '14px', x1: '-128px', y1: '30px', color: '#45D9FF' },
  { id: 3, x0: '-38px', y0: '-18px', x1: '-52px', y1: '-42px', color: '#F4F7FF' },
  { id: 4, x0: '24px', y0: '-18px', x1: '36px', y1: '-42px', color: '#FFC857' },
  { id: 5, x0: '86px', y0: '-14px', x1: '122px', y1: '-34px', color: '#45D9FF' },
  { id: 6, x0: '108px', y0: '12px', x1: '146px', y1: '28px', color: '#F4F7FF' },
  { id: 7, x0: '-12px', y0: '18px', x1: '-18px', y1: '38px', color: '#C06EFF' },
  { id: 8, x0: '48px', y0: '18px', x1: '66px', y1: '36px', color: '#FFC857' },
];

function computeCoverFrame(viewportWidth: number, viewportHeight: number): CoverFrame {
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return {
      width: TITLE_ARTWORK_WIDTH,
      height: TITLE_ARTWORK_HEIGHT,
      left: 0,
      top: 0,
    };
  }

  const viewportRatio = viewportWidth / viewportHeight;
  if (viewportRatio >= TITLE_ARTWORK_RATIO) {
    // Wider viewport: match width so no side borders remain; clamp bottom crop to preserve PRESS START.
    const width = viewportWidth;
    const height = width / TITLE_ARTWORK_RATIO;
    const overflowY = Math.max(0, height - viewportHeight);
    const maxBottomCrop = height * MAX_BOTTOM_CROP_RATIO;
    const bottomCrop = Math.min(overflowY / 2, maxBottomCrop);
    const topCrop = overflowY - bottomCrop;
    return {
      width,
      height,
      left: 0,
      top: -topCrop,
    };
  }

  // Narrower viewport (e.g., 4:3 iPad / 3:2 tablet): match height and center horizontally.
  const height = viewportHeight;
  const width = height * TITLE_ARTWORK_RATIO;
  return {
    width,
    height,
    left: (viewportWidth - width) / 2,
    top: 0,
  };
}

function checkIsPortrait(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (window.matchMedia) {
    return window.matchMedia('(orientation: portrait)').matches;
  }
  return window.innerHeight > window.innerWidth;
}

function requestLandscapeOrientation(): void {
  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
      | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      const result = orientation.lock('landscape');
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Browsers commonly reject lock outside fullscreen or on unsupported devices.
        });
      }
    }
  } catch {
    // Gracefully fall back to the portrait rotate-device overlay.
  }
}

function RotateDeviceOverlay() {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B1020] px-6 text-center text-[#F4F7FF]"
      role="alert"
      aria-live="polite"
    >
      <img
        src={GAME_ICON_SRC}
        alt="PIXEL RIDER HEROES"
        width={72}
        height={72}
        referrerPolicy="no-referrer"
        className="pixel-art mb-6 h-18 w-18 border-2 border-[#45D9FF]"
      />
      <div
        className="rotate-icon-anim mb-6 flex h-12 w-12 items-center justify-center border-2 border-[#FFC857] bg-[#152238]"
        aria-hidden="true"
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#FFC857"
          strokeWidth="2"
          strokeLinecap="square"
        >
          <rect x="7" y="2" width="10" height="20" />
          <path d="M11 18h2" />
        </svg>
      </div>
      <h1 className="font-pixel text-sm leading-relaxed tracking-wide text-[#FFC857]">
        ROTATE DEVICE
      </h1>
      <p className="mt-3 max-w-xs text-sm leading-relaxed text-[#C7D5E5]">
        Please rotate your device to landscape mode to play PIXEL RIDER HEROES.
      </p>
      <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-[#C7D5E5]">
        กรุณาหมุนหน้าจอเป็นแนวนอนเพื่อเล่นเกม
      </p>
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const devParam = params.get('dev');
      if (devParam === 'sprites') {
        return 'spritelab';
      }
      if (devParam === 'battle') {
        return 'battle';
      }
    }
    return 'title';
  });
  const [previousScreen, setPreviousScreen] = useState<Screen>('home');
  const persistedRosterRef = useRef<PlayerRosterSaveData | null>(null);
  const [roster, setRoster] = useState<PlayerRosterSaveData>(() => {
    const base = loadPlayerRoster();
    persistedRosterRef.current = base;
    return import.meta.env.DEV ? createDevAllRidersRoster(base) : base;
  });
  const [inventory, setInventory] = useState<PlayerInventoryState>(() =>
    loadPlayerInventory()
  );
  const [teamState, setTeamState] = useState<TeamFormationState>(() =>
    loadTeamFormationState(roster)
  );
  const [teamMode, setTeamMode] = useState<TeamFormationMode>('home');
  const [teamSaveStatus, setTeamSaveStatus] = useState<AutoSaveStatus>('idle');
  const [teamSaveError, setTeamSaveError] = useState<string | null>(null);
  const [activeBattleSnapshot, setActiveBattleSnapshot] =
    useState<BattleEntrySnapshot | null>(null);
  const [archiveState, setArchiveState] = useState<ArchiveState>(DEFAULT_ARCHIVE_STATE);
  // Lightweight UI-only navigation state (never persisted into player save data)
  const [selectedModeId, setSelectedModeId] = useState<GameModeCardId>('resource_dungeons');
  const [selectedDungeonId, setSelectedDungeonId] =
    useState<ResourceDungeonId>('assault_training_grounds');
  const modeScrollLeftRef = useRef(0);
  const dungeonScrollLeftRef = useRef(0);
  const teamReturnScreenRef = useRef<Screen>('home');
  const [isStartActivating, setIsStartActivating] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [isPortrait, setIsPortrait] = useState<boolean>(checkIsPortrait);
  const [artworkFailed, setArtworkFailed] = useState(false);
  const [coverFrame, setCoverFrame] = useState<CoverFrame>(() =>
    computeCoverFrame(
      typeof window !== 'undefined' ? window.innerWidth : TITLE_ARTWORK_WIDTH,
      typeof window !== 'undefined' ? window.innerHeight : TITLE_ARTWORK_HEIGHT
    )
  );

  const shellRef = useRef<HTMLElement | null>(null);
  const transitionLockRef = useRef(false);
  const sparkTimerRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);
  const hasNavigatedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (sparkTimerRef.current !== null) {
      window.clearTimeout(sparkTimerRef.current);
      sparkTimerRef.current = null;
    }
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  }, []);

  const handleStart = useCallback(() => {
    if (transitionLockRef.current || screen !== 'title') {
      return;
    }

    requestLandscapeOrientation();
    transitionLockRef.current = true;
    hasNavigatedRef.current = true;
    setIsStartActivating(true);
    clearTimers();

    // 1) Brief pixel highlight/sparkle (220ms), 2) fade out (380ms), 3) switch to Home (600ms total <= 800ms)
    sparkTimerRef.current = window.setTimeout(() => {
      sparkTimerRef.current = null;
      setIsFadingOut(true);

      transitionTimerRef.current = window.setTimeout(() => {
        setScreen('home');
        setIsStartActivating(false);
        setIsFadingOut(false);
        transitionLockRef.current = false;
        transitionTimerRef.current = null;
      }, FADE_DURATION_MS);
    }, START_SPARK_MS);
  }, [clearTimers, screen]);

  const handleUpdateArchiveState = useCallback((patch: Partial<ArchiveState>) => {
    setArchiveState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleOpenHeroes = useCallback(() => {
    if (transitionLockRef.current || screen === 'heroes') {
      return;
    }
    setPreviousScreen(screen === 'details' ? 'home' : screen);
    hasNavigatedRef.current = true;
    setScreen('heroes');
  }, [screen]);

  const handleOpenRiderDetails = useCallback(
    (riderId: string) => {
      if (transitionLockRef.current) {
        return;
      }
      setArchiveState((prev) => ({ ...prev, selectedRiderId: riderId }));
      setPreviousScreen(screen === 'details' ? previousScreen : screen);
      hasNavigatedRef.current = true;
      setScreen('details');
    },
    [previousScreen, screen]
  );

  const handleSelectDetailsRider = useCallback((riderId: string) => {
    setArchiveState((prev) => ({ ...prev, selectedRiderId: riderId }));
  }, []);

  const handleDetailsBack = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen(previousScreen === 'title' ? 'home' : previousScreen);
  }, [previousScreen]);

  const handleNavigateHome = useCallback(() => {
    if (transitionLockRef.current || screen === 'home') {
      return;
    }
    setPreviousScreen(screen);
    hasNavigatedRef.current = true;
    setScreen('home');
  }, [screen]);

  const handleArchiveBack = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen('home');
  }, []);

  const handleOpenSpriteLab = useCallback(() => {
    if (transitionLockRef.current || screen === 'spritelab') {
      return;
    }
    setPreviousScreen(screen);
    setScreen('spritelab');
  }, [screen]);

  const handleCloseSpriteLab = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen(previousScreen === 'spritelab' ? 'home' : previousScreen);
  }, [previousScreen]);

  const persistTeamState = useCallback((next: TeamFormationState) => {
    setTeamSaveStatus('saving');
    setTeamSaveError(null);
    const result = saveTeamFormationState(next);
    if (result.ok) {
      setTeamSaveStatus('saved');
    } else {
      setTeamSaveStatus('error');
      setTeamSaveError(result.error ?? 'Failed to save team.');
    }
  }, []);

  const handleUpdateTeamState = useCallback(
    (next: TeamFormationState) => {
      setTeamState(next);
      persistTeamState(next);
    },
    [persistTeamState]
  );

  const handleRetrySaveTeam = useCallback(() => {
    persistTeamState(teamState);
  }, [persistTeamState, teamState]);

  /**
   * Atomically persists progression transactions (roster + inventory).
   * Rolls back both stores if either save fails, and avoids writing dev-only
   * overlay Riders into the player's real localStorage roster.
   */
  const handleCommitProgression = useCallback(
    (
      nextRoster: PlayerRosterSaveData,
      nextInventory: PlayerInventoryState,
      targetRiderId: string
    ): { ok: boolean; error?: string } => {
      const prevPersistedRoster = persistedRosterRef.current ?? loadPlayerRoster();
      const prevInventory = inventory;

      const isRealOwnedRider =
        prevPersistedRoster.ownedRiders[targetRiderId]?.ownershipStatus === 'OWNED';
      const updatedRecord = nextRoster.ownedRiders[targetRiderId];

      const nextPersistedRoster: PlayerRosterSaveData =
        isRealOwnedRider && updatedRecord
          ? {
              ...prevPersistedRoster,
              ownedRiders: {
                ...prevPersistedRoster.ownedRiders,
                [targetRiderId]: updatedRecord,
              },
            }
          : prevPersistedRoster;

      if (isRealOwnedRider) {
        const rosterSave = savePlayerRoster(nextPersistedRoster);
        if (!rosterSave.ok) {
          return { ok: false, error: rosterSave.error ?? 'Failed to save roster.' };
        }
      }

      const invSave = savePlayerInventory(nextInventory);
      if (!invSave.ok) {
        if (isRealOwnedRider) {
          savePlayerRoster(prevPersistedRoster);
        }
        return { ok: false, error: invSave.error ?? 'Failed to save inventory.' };
      }

      persistedRosterRef.current = nextPersistedRoster;
      setRoster(nextRoster);
      setInventory(nextInventory);
      void prevInventory;
      return { ok: true };
    },
    [inventory]
  );

  /** Single-key inventory commit handler used by Phase 03.5.5-E/C3 Equipment UI. */
  const handleCommitInventory = useCallback(
    (nextInventory: PlayerInventoryState): { ok: boolean; error?: string } => {
      const saveRes = savePlayerInventory(nextInventory);
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error ?? 'Failed to save inventory.' };
      }
      setInventory(nextInventory);
      return { ok: true };
    },
    []
  );

  /** Single-key roster commit handler used by Phase 03.5.5-E Equipment assignment/transfer. */
  const handleCommitRoster = useCallback(
    (nextRoster: PlayerRosterSaveData): { ok: boolean; error?: string } => {
      const prevPersistedRoster = persistedRosterRef.current ?? loadPlayerRoster();
      const nextOwned: PlayerRosterSaveData['ownedRiders'] = {
        ...prevPersistedRoster.ownedRiders,
      };
      let changedRealRider = false;
      for (const [id, rec] of Object.entries(nextRoster.ownedRiders)) {
        if (prevPersistedRoster.ownedRiders[id]?.ownershipStatus === 'OWNED') {
          nextOwned[id] = rec;
          changedRealRider = true;
        }
      }
      const nextPersistedRoster: PlayerRosterSaveData = changedRealRider
        ? { ...prevPersistedRoster, ownedRiders: nextOwned }
        : prevPersistedRoster;

      if (changedRealRider) {
        const saveRes = savePlayerRoster(nextPersistedRoster);
        if (!saveRes.ok) {
          return { ok: false, error: saveRes.error ?? 'Failed to save roster.' };
        }
      }
      persistedRosterRef.current = nextPersistedRoster;
      setRoster(nextRoster);
      return { ok: true };
    },
    []
  );

  const handleOpenGameModes = useCallback(() => {
    if (transitionLockRef.current || screen === 'modes') {
      return;
    }
    setPreviousScreen(screen);
    hasNavigatedRef.current = true;
    setScreen('modes');
  }, [screen]);

  const handleCloseModes = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen('home');
  }, []);

  const handleOpenDungeons = useCallback(() => {
    if (transitionLockRef.current || screen === 'dungeons') {
      return;
    }
    setPreviousScreen(screen);
    hasNavigatedRef.current = true;
    setScreen('dungeons');
  }, [screen]);

  const handleCloseDungeons = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen('modes');
  }, []);

  const handleOpenDungeonDetail = useCallback(
    (dungeonId: ResourceDungeonId) => {
      if (transitionLockRef.current) {
        return;
      }
      setSelectedDungeonId(dungeonId);
      setPreviousScreen(screen);
      hasNavigatedRef.current = true;
      setScreen('dungeonDetail');
    },
    [screen]
  );

  const handleCloseDungeonDetail = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen('dungeons');
  }, []);

  const handleOpenTeamHome = useCallback(() => {
    if (transitionLockRef.current || screen === 'team') {
      return;
    }
    teamReturnScreenRef.current = screen === 'modes' ? 'modes' : 'home';
    setTeamMode('home');
    setPreviousScreen(screen);
    hasNavigatedRef.current = true;
    setScreen('team');
  }, [screen]);

  const handleOpenTeamPrepFromDungeon = useCallback(() => {
    if (transitionLockRef.current || screen === 'team') {
      return;
    }
    teamReturnScreenRef.current = 'dungeonDetail';
    setTeamMode('home');
    setPreviousScreen(screen);
    hasNavigatedRef.current = true;
    setScreen('team');
  }, [screen]);

  const handleOpenPreBattle = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    teamReturnScreenRef.current = screen === 'modes' ? 'modes' : 'home';
    setTeamMode('prebattle');
    setPreviousScreen(screen);
    hasNavigatedRef.current = true;
    setScreen('team');
  }, [screen]);

  const handleCloseTeam = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen(teamReturnScreenRef.current);
  }, []);

  const handleStartBattleWithSnapshot = useCallback(
    (snapshot: BattleEntrySnapshot) => {
      if (transitionLockRef.current || screen === 'battle') {
        return;
      }
      setActiveBattleSnapshot(snapshot);
      setPreviousScreen('team');
      hasNavigatedRef.current = true;
      setScreen('battle');
    },
    [screen]
  );

  const handleOpenBattlePreview = useCallback(() => {
    if (transitionLockRef.current || screen === 'battle') {
      return;
    }
    setActiveBattleSnapshot(null);
    setPreviousScreen(screen);
    setScreen('battle');
  }, [screen]);

  const handleCloseBattlePreview = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setActiveBattleSnapshot(null);
    setScreen(previousScreen === 'battle' ? 'home' : previousScreen);
  }, [previousScreen]);

  const handleReturnToTitle = useCallback(() => {
    if (transitionLockRef.current || screen === 'title') {
      return;
    }

    transitionLockRef.current = true;
    hasNavigatedRef.current = true;
    setIsFadingOut(true);
    clearTimers();

    transitionTimerRef.current = window.setTimeout(() => {
      setScreen('title');
      setIsStartActivating(false);
      setIsFadingOut(false);
      transitionLockRef.current = false;
      transitionTimerRef.current = null;
    }, RETURN_FADE_DURATION_MS);
  }, [clearTimers, screen]);

  // Keep full-bleed 16:9 artwork frame and orientation synchronized across all devices
  useEffect(() => {
    const updateLayout = () => {
      setIsPortrait(checkIsPortrait());
      const rect = shellRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        setCoverFrame(computeCoverFrame(rect.width, rect.height));
      } else {
        setCoverFrame(computeCoverFrame(window.innerWidth, window.innerHeight));
      }
    };

    updateLayout();

    const mediaQuery = window.matchMedia
      ? window.matchMedia('(orientation: portrait)')
      : null;

    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', updateLayout);
      } else {
        mediaQuery.addListener(updateLayout);
      }
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && shellRef.current
        ? new ResizeObserver(() => updateLayout())
        : null;
    if (resizeObserver && shellRef.current) {
      resizeObserver.observe(shellRef.current);
    }

    window.addEventListener('resize', updateLayout);
    window.addEventListener('orientationchange', updateLayout);

    return () => {
      resizeObserver?.disconnect();
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', updateLayout);
        } else {
          mediaQuery.removeListener(updateLayout);
        }
      }
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('orientationchange', updateLayout);
    };
  }, []);

  // Global keyboard activation on title screen (Enter / Space)
  useEffect(() => {
    if (screen !== 'title' || isPortrait) {
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || transitionLockRef.current) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        handleStart();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleStart, isPortrait, screen]);

  // Restore focus to PRESS START when returning from Home (avoid overriding gold blink on first paint)
  useEffect(() => {
    if (isPortrait) {
      return;
    }
    if (screen === 'title' && hasNavigatedRef.current) {
      startButtonRef.current?.focus({ preventScroll: true });
    }
  }, [isPortrait, screen]);

  // Clean up any pending transition timers on unmount
  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const handleStartKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (event.repeat) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        event.stopPropagation();
        handleStart();
      }
    },
    [handleStart]
  );

  const coverFrameStyle: CSSProperties = {
    width: `${coverFrame.width}px`,
    height: `${coverFrame.height}px`,
    left: `${coverFrame.left}px`,
    top: `${coverFrame.top}px`,
  };

  return (
    <main ref={shellRef} className="viewport-shell" aria-label="PIXEL RIDER HEROES">
      {screen === 'title' ? (
        <section
          className={`title-fullbleed ${isPortrait ? 'animations-paused' : ''}`}
          aria-label="Title screen"
        >
          {!artworkFailed ? (
            <div className="artwork-cover-frame" style={coverFrameStyle}>
              {/* Original stationary pixel art title screen */}
              <img
                src={TITLE_ARTWORK_SRC}
                alt="PIXEL RIDER HEROES title artwork with PRESS START"
                width={TITLE_ARTWORK_WIDTH}
                height={TITLE_ARTWORK_HEIGHT}
                decoding="async"
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setArtworkFailed(true)}
                className="pixel-art title-artwork-enter block h-full w-full"
              />

              {/* Lightweight pixel-art atmosphere layers locked strictly to the rendered artwork */}
              <div className="ambient-layer" aria-hidden="true">
                {/* Shared inline clip definitions (zero extra network requests) */}
                <svg
                  className="pointer-events-none absolute h-0 w-0"
                  viewBox={`0 0 ${TITLE_ARTWORK_WIDTH} ${TITLE_ARTWORK_HEIGHT}`}
                  aria-hidden="true"
                >
                  <defs>
                    <clipPath id="logo-shimmer-clip" clipPathUnits="objectBoundingBox">
                      <polygon
                        points={LOGO_CLIP_POINTS.split(' ')
                          .map((pt) => {
                            const [x, y] = pt.split(',').map(Number);
                            return `${(x / TITLE_ARTWORK_WIDTH).toFixed(4)},${(
                              y / TITLE_ARTWORK_HEIGHT
                            ).toFixed(4)}`;
                          })
                          .join(' ')}
                      />
                    </clipPath>
                    <radialGradient id="ray-glow-left" cx="35%" cy="55%" r="75%">
                      <stop offset="0%" stopColor="#FFC857" stopOpacity="0.42" />
                      <stop offset="55%" stopColor="#FFC857" stopOpacity="0.16" />
                      <stop offset="100%" stopColor="#FFC857" stopOpacity="0" />
                    </radialGradient>
                    <radialGradient id="ray-glow-center" cx="50%" cy="100%" r="90%">
                      <stop offset="0%" stopColor="#FFF0B3" stopOpacity="0.45" />
                      <stop offset="60%" stopColor="#FFC857" stopOpacity="0.18" />
                      <stop offset="100%" stopColor="#FFC857" stopOpacity="0" />
                    </radialGradient>
                    <radialGradient id="ray-glow-right" cx="0%" cy="60%" r="85%">
                      <stop offset="0%" stopColor="#FFC857" stopOpacity="0.38" />
                      <stop offset="55%" stopColor="#FFC857" stopOpacity="0.14" />
                      <stop offset="100%" stopColor="#FFC857" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                </svg>

                {/* 03. Animated golden background rays restricted to open sky gaps behind Riders */}
                <svg
                  className="golden-rays-svg"
                  viewBox={`0 0 ${TITLE_ARTWORK_WIDTH} ${TITLE_ARTWORK_HEIGHT}`}
                  preserveAspectRatio="none"
                >
                  <polygon points="0,0 130,0 148,150 0,320" fill="url(#ray-glow-left)" />
                  <polygon points="0,330 220,382 280,500 0,560" fill="url(#ray-glow-left)" />
                  <polygon points="330,0 532,0 555,140 375,180" fill="url(#ray-glow-center)" />
                  <polygon points="582,0 854,0 864,120 638,224 582,120" fill="url(#ray-glow-center)" />
                  <polygon points="1165,0 1344,0 1344,340 1204,258" fill="url(#ray-glow-right)" />
                  <polygon points="1178,350 1344,370 1344,540 1160,480" fill="url(#ray-glow-right)" />
                </svg>

                {/* 05. Precise masked cyan energy pulse on the blue/silver Rider's eyes */}
                <svg
                  className="rider-eyes-svg"
                  viewBox={`0 0 ${TITLE_ARTWORK_WIDTH} ${TITLE_ARTWORK_HEIGHT}`}
                  preserveAspectRatio="none"
                >
                  <polygon points={LEFT_EYE_POINTS} fill="#45D9FF" />
                  <polygon points={RIGHT_EYE_POINTS} fill="#45D9FF" />
                </svg>

                {/* 04. 4 small floating purple pixel crystals in open sky zones */}
                {FLOATING_CRYSTALS.map((crystal) => {
                  const style = {
                    left: crystal.left,
                    top: crystal.top,
                    width: `${crystal.width}px`,
                    height: `${crystal.height}px`,
                    '--c-delay': crystal.delay,
                    '--c-dur': crystal.duration,
                  } as CSSProperties;

                  return (
                    <svg
                      key={crystal.id}
                      className="pixel-crystal"
                      style={style}
                      viewBox="0 0 6 8"
                      shapeRendering="crispEdges"
                    >
                      <rect x="2" y="0" width="2" height="1" fill="#F4F7FF" />
                      <rect x="1" y="1" width="4" height="1" fill="#E3B3FF" />
                      <rect x="0" y="2" width="6" height="3" fill="#C06EFF" />
                      <rect x="1" y="2" width="2" height="2" fill="#F4F7FF" opacity="0.7" />
                      <rect x="4" y="3" width="2" height="2" fill="#7D2AE8" />
                      <rect x="1" y="5" width="4" height="2" fill="#7D2AE8" />
                      <rect x="2" y="7" width="2" height="1" fill="#4C1D95" />
                    </svg>
                  );
                })}

                {/* 06. Crisp square ambient pixel particles (20 desktop / 10 mobile) */}
                {AMBIENT_PARTICLES.map((particle) => {
                  const style = {
                    left: particle.left,
                    top: particle.top,
                    width: `${particle.size}px`,
                    height: `${particle.size}px`,
                    backgroundColor: particle.color,
                    '--p-delay': particle.delay,
                    '--p-dur': particle.duration,
                  } as CSSProperties;

                  return (
                    <span
                      key={particle.id}
                      className={`pixel-particle ${
                        particle.desktopOnly ? 'pixel-particle-desktop-only' : ''
                      }`}
                      style={style}
                    />
                  );
                })}
              </div>

              {/* 07. Narrow metallic pixel shimmer clipped strictly to existing logo */}
              <div className="logo-shimmer-mask" aria-hidden="true">
                <span className="logo-shimmer-bar" />
              </div>

              {/* 08. Interactive PRESS START region aligned to original text */}
              <button
                ref={startButtonRef}
                type="button"
                onClick={handleStart}
                onKeyDown={handleStartKeyDown}
                disabled={isStartActivating || isFadingOut}
                aria-label="Press Start to enter PIXEL RIDER HEROES"
                className={`start-hotspot ${isStartActivating ? 'start-hotspot-active' : ''}`}
              >
                <span className="start-highlight" aria-hidden="true">
                  <span className="start-corner start-corner-tl" />
                  <span className="start-corner start-corner-tr" />
                  <span className="start-corner start-corner-bl" />
                  <span className="start-corner start-corner-br" />
                </span>

                {isStartActivating && (
                  <span aria-hidden="true">
                    {START_SPARKS.map((spark) => {
                      const sparkStyle = {
                        '--sp-x0': spark.x0,
                        '--sp-y0': spark.y0,
                        '--sp-x1': spark.x1,
                        '--sp-y1': spark.y1,
                        '--sp-color': spark.color,
                      } as CSSProperties;

                      return <span key={spark.id} className="start-spark" style={sparkStyle} />;
                    })}
                  </span>
                )}
              </button>
            </div>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-[#152238] px-6 text-center">
              <img
                src={GAME_ICON_SRC}
                alt="PIXEL RIDER HEROES icon"
                width={96}
                height={96}
                referrerPolicy="no-referrer"
                className="pixel-art mb-6 h-24 w-24 border-2 border-[#45D9FF]"
              />
              <h1 className="font-pixel text-xl tracking-wide text-[#FFC857] sm:text-2xl">
                PIXEL RIDER HEROES
              </h1>
              <button
                ref={startButtonRef}
                type="button"
                onClick={handleStart}
                onKeyDown={handleStartKeyDown}
                disabled={isStartActivating || isFadingOut}
                className="pixel-button mt-6"
              >
                PRESS START
              </button>
            </div>
          )}
        </section>
      ) : screen === 'heroes' ? (
        <HeroesScreen
          isPortrait={isPortrait}
          roster={roster}
          archiveState={archiveState}
          onUpdateArchiveState={handleUpdateArchiveState}
          onOpenRiderDetails={handleOpenRiderDetails}
          onOpenSpriteLab={import.meta.env.DEV ? handleOpenSpriteLab : undefined}
          onOpenBattlePreview={import.meta.env.DEV ? handleOpenBattlePreview : undefined}
          onBack={handleArchiveBack}
          onHome={handleNavigateHome}
          onReturnToTitle={handleReturnToTitle}
        />
      ) : screen === 'details' ? (
        <RiderDetailsScreen
          riderId={archiveState.selectedRiderId ?? STARTER_RIDER_ID}
          roster={roster}
          inventory={inventory}
          onCommitProgression={handleCommitProgression}
          onCommitInventory={handleCommitInventory}
          onCommitRoster={handleCommitRoster}
          previewRarities={archiveState.previewRarities}
          onSelectRider={handleSelectDetailsRider}
          onBack={handleDetailsBack}
          onOpenArchive={handleOpenHeroes}
          onHome={handleNavigateHome}
          onReturnToTitle={handleReturnToTitle}
        />
      ) : screen === 'spritelab' ? (
        <BattleSpriteLabScreen onClose={handleCloseSpriteLab} />
      ) : screen === 'team' ? (
        <TeamFormationScreen
          mode={teamMode}
          roster={roster}
          inventory={inventory}
          teamState={teamState}
          saveStatus={teamSaveStatus}
          saveError={teamSaveError}
          onUpdateTeamState={handleUpdateTeamState}
          onRetrySave={handleRetrySaveTeam}
          onBack={handleCloseTeam}
          onStartBattle={handleStartBattleWithSnapshot}
        />
      ) : screen === 'battle' ? (
        <BattleScreen
          battleSnapshot={activeBattleSnapshot}
          roster={roster}
          onExit={handleCloseBattlePreview}
        />
      ) : screen === 'modes' ? (
        <GameModeScreen
          inventory={inventory}
          initialScrollLeft={modeScrollLeftRef.current}
          selectedModeId={selectedModeId}
          onScrollChange={(left) => {
            modeScrollLeftRef.current = left;
          }}
          onSelectModeId={setSelectedModeId}
          onBack={handleCloseModes}
          onHome={handleNavigateHome}
          onOpenAdventure={handleOpenPreBattle}
          onOpenDungeons={handleOpenDungeons}
          onOpenTeam={handleOpenTeamHome}
        />
      ) : screen === 'dungeons' ? (
        <DungeonSelectScreen
          inventory={inventory}
          selectedDungeonId={selectedDungeonId}
          initialScrollLeft={dungeonScrollLeftRef.current}
          onScrollChange={(left) => {
            dungeonScrollLeftRef.current = left;
          }}
          onSelectDungeon={handleOpenDungeonDetail}
          onBack={handleCloseDungeons}
          onHome={handleNavigateHome}
        />
      ) : screen === 'dungeonDetail' ? (
        <DungeonDetailScreen
          dungeonId={selectedDungeonId}
          inventory={inventory}
          onBack={handleCloseDungeonDetail}
          onHome={handleNavigateHome}
          onOpenTeamPrep={handleOpenTeamPrepFromDungeon}
        />
      ) : (
        <HomeScreen
          isPortrait={isPortrait}
          playerGold={inventory.gold}
          onReturnToTitle={handleReturnToTitle}
          onOpenHeroes={handleOpenHeroes}
          onOpenGameModes={handleOpenGameModes}
          onOpenTeam={handleOpenTeamHome}
          onOpenPreBattle={handleOpenPreBattle}
        />
      )}

      {/* Lightweight dark-navy screen fade transition */}
      <div
        className={`transition-fade pointer-events-none fixed inset-0 z-40 bg-[#0B1020] transition-opacity duration-[380ms] ease-out ${
          isFadingOut ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      />

      {isPortrait && <RotateDeviceOverlay />}
    </main>
  );
}
