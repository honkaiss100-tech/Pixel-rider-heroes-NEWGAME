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
import {
  getRiderEquipmentLoadout,
  reconcileEquipmentLoadoutReferences,
} from './progression/equipmentDatabase';
import type { ResourceDungeonId } from './progression/equipmentDatabase';
import { calculateCharacterStatsForRoster } from './progression/statCalculator';
import {
  applyDevUnlockAll,
  hasDevSaveBackup,
  restoreDevOriginalSave,
} from './progression/devUnlockMode';
import { EquipmentInventoryOverlay } from './equipment/EquipmentInventoryOverlay';
import SummonScreen from './summon/SummonScreen';
import {
  retryPendingBattleSettlement,
  settleAuthorizedBattleResult,
} from './progression/equipmentFarming';
import type { BattleSettlementOutcome } from './progression/equipmentFarming';
import { DEFAULT_SAVE_SLOT_ID, createDevPrototypeSnapshot } from './combatState';
import type { BattleResultSnapshot } from './combatState';
import AdventureScreen from './modes/AdventureScreen';
import {
  BURNING_CHURCH_STAGE,
  DEV_MONSTER_TEST_STAGE,
  getCampaignStageById,
  isStageEnterable,
} from './battleData';
import {
  RIDER_BY_ID,
  RIDER_SAVE_STORAGE_KEY,
  STARTER_RIDER_ID,
  createDefaultStarterRoster,
  createDevAllRidersRoster,
  loadPlayerRoster,
  savePlayerRoster,
} from './riderDatabase';
import type { PlayerRosterSaveData } from './riderDatabase';
import {
  PLAYER_INVENTORY_STORAGE_KEY,
  createEmptyInventory,
  loadPlayerInventory,
  savePlayerInventory,
} from './progression/itemDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import {
  TEAM_FORMATION_STORAGE_KEY,
  createDefaultTeamFormationState,
  loadTeamFormationState,
  saveTeamFormationState,
} from './teamFormation';
import type {
  AutoSaveStatus,
  BattleEntrySnapshot,
  TeamFormationMode,
  TeamFormationState,
} from './teamFormation';
import { loadHomePreferences, saveHomePreferences } from './homeData';
import type { HomePreferences, VisualQuality } from './homeData';
import { useLanguage } from './i18n';

type Screen =
  | 'title'
  | 'home'
  | 'heroes'
  | 'details'
  | 'spritelab'
  | 'team'
  | 'battle'
  | 'modes'
  | 'adventure'
  | 'dungeons'
  | 'dungeonDetail'
  | 'summon';

interface SkylineBuilding {
  x: number;
  y: number;
  w: number;
  h: number;
  antenna?: number;
  roofStep?: { dx: number; w: number; h: number };
  windows?: boolean;
}

const GAME_ICON_SRC = '/assets/aistudio/IMG_2827_68b68638.png';
const TITLE_LOGO_SRC = '/assets/aistudio/IMG_3613_b42a27a0.png';
const TITLE_LOGO_W = 1344;
const TITLE_LOGO_H = 756;
// Exact opaque bounding box of IMG_3613_b42a27a0.png (114..1229, 203..520) with 2px safety pad
const TITLE_LOGO_CROP_X = 112;
const TITLE_LOGO_CROP_Y = 201;
const TITLE_LOGO_CROP_W = 1120;
const TITLE_LOGO_CROP_H = 322;

const TITLE_HERO_SRC = '/assets/kuuga_mighty_transparent.png';
const TITLE_HERO_W = 690;
const TITLE_HERO_H = 1118;

// Total start transition <= 800ms (220ms press flash + 380ms fade = 600ms)
const START_SPARK_MS = 220;
const FADE_DURATION_MS = 380;
const RETURN_FADE_DURATION_MS = 280;

// T2 Opening Timeline:
// 0–400ms pixel opening | 400–900ms hero reveal | 900–1400ms logo reveal | 1400–1800ms golden shine | 1800ms+ PRESS START
const OPENING_DURATION_MS = 1800;

interface LogoSparkle {
  id: number;
  left: string;
  top: string;
  size: number;
  delay: string;
  color: string;
}

// 5 restrained crisp pixel diamond sparkles along logo bevels during 1400–1800ms shine
const LOGO_SPARKLES: readonly LogoSparkle[] = [
  { id: 1, left: '22%', top: '8%', size: 12, delay: '1420ms', color: '#FFF4C2' },
  { id: 2, left: '61%', top: '12%', size: 10, delay: '1470ms', color: '#FFD970' },
  { id: 3, left: '12%', top: '62%', size: 11, delay: '1510ms', color: '#FFF4C2' },
  { id: 4, left: '49%', top: '74%', size: 10, delay: '1555ms', color: '#FFD970' },
  { id: 5, left: '89%', top: '48%', size: 13, delay: '1595ms', color: '#FFF4C2' },
];

type OpeningPhase = 'playing' | 'complete';
type TitleView = 'start' | 'entering-menu' | 'menu';
type TitleMenuOptionId = 'continue' | 'new_game' | 'settings' | 'back';
type TitleModalState = null | { kind: 'confirm-new-game' } | { kind: 'settings' };

export interface SaveInspectionResult {
  status: 'missing' | 'valid' | 'corrupted';
  reason?: string;
  ownedCount: number;
  maxLevel: number;
  gold: number;
}

const MENU_TRANSITION_MS = 450;

const TITLE_MENU_ITEMS: readonly { id: TitleMenuOptionId; label: string }[] = [
  { id: 'continue', label: 'CONTINUE' },
  { id: 'new_game', label: 'NEW GAME' },
  { id: 'settings', label: 'SETTINGS' },
  { id: 'back', label: 'BACK' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Strictly read-only save validator over the existing localStorage save keys.
 * Distinguishes missing saves from corrupted saves without ever modifying or deleting data.
 */
export function inspectExistingSave(storage?: Pick<Storage, 'getItem'>): SaveInspectionResult {
  const store =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) {
    return { status: 'missing', ownedCount: 0, maxLevel: 1, gold: 0 };
  }

  let rawRoster: string | null = null;
  let rawInventory: string | null = null;
  let rawTeam: string | null = null;

  try {
    rawRoster = store.getItem(RIDER_SAVE_STORAGE_KEY);
    rawInventory = store.getItem(PLAYER_INVENTORY_STORAGE_KEY);
    rawTeam = store.getItem(TEAM_FORMATION_STORAGE_KEY);
  } catch {
    return {
      status: 'corrupted',
      reason: 'Unable to read local save storage.',
      ownedCount: 0,
      maxLevel: 1,
      gold: 0,
    };
  }

  if (rawRoster === null && rawInventory === null && rawTeam === null) {
    return { status: 'missing', ownedCount: 0, maxLevel: 1, gold: 0 };
  }

  let ownedCount = 0;
  let maxLevel = 1;
  let gold = 0;

  if (rawRoster !== null) {
    try {
      const parsed: unknown = JSON.parse(rawRoster);
      if (!isPlainRecord(parsed) || !isPlainRecord(parsed.ownedRiders)) {
        return {
          status: 'corrupted',
          reason: 'Roster save data is malformed.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
      const entries = Object.values(parsed.ownedRiders);
      if (entries.length === 0) {
        return {
          status: 'corrupted',
          reason: 'Roster save data is empty.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
      for (const entry of entries) {
        if (!isPlainRecord(entry)) {
          return {
            status: 'corrupted',
            reason: 'Roster entry is unreadable.',
            ownedCount: 0,
            maxLevel: 1,
            gold: 0,
          };
        }
        if (entry.ownershipStatus === 'OWNED') {
          ownedCount += 1;
        }
        if (typeof entry.level === 'number' && Number.isFinite(entry.level)) {
          maxLevel = Math.max(maxLevel, Math.max(1, Math.floor(entry.level)));
        }
      }
      if (ownedCount === 0) {
        return {
          status: 'corrupted',
          reason: 'No valid owned Rider found in save.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
    } catch {
      return {
        status: 'corrupted',
        reason: 'Roster save data failed to parse.',
        ownedCount: 0,
        maxLevel: 1,
        gold: 0,
      };
    }
  }

  if (rawInventory !== null) {
    try {
      const parsed: unknown = JSON.parse(rawInventory);
      if (!isPlainRecord(parsed)) {
        return {
          status: 'corrupted',
          reason: 'Inventory save data is malformed.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
      if (
        parsed.gold !== undefined &&
        (typeof parsed.gold !== 'number' || !Number.isFinite(parsed.gold) || parsed.gold < 0)
      ) {
        return {
          status: 'corrupted',
          reason: 'Inventory currency data is corrupted.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
      if (parsed.items !== undefined && !isPlainRecord(parsed.items)) {
        return {
          status: 'corrupted',
          reason: 'Inventory items data is corrupted.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
      gold = typeof parsed.gold === 'number' ? Math.floor(parsed.gold) : 0;
    } catch {
      return {
        status: 'corrupted',
        reason: 'Inventory save data failed to parse.',
        ownedCount: 0,
        maxLevel: 1,
        gold: 0,
      };
    }
  }

  if (rawTeam !== null) {
    try {
      const parsed: unknown = JSON.parse(rawTeam);
      if (!isPlainRecord(parsed) || !Array.isArray(parsed.presets)) {
        return {
          status: 'corrupted',
          reason: 'Team formation save data is malformed.',
          ownedCount: 0,
          maxLevel: 1,
          gold: 0,
        };
      }
    } catch {
      return {
        status: 'corrupted',
        reason: 'Team formation save data failed to parse.',
        ownedCount: 0,
        maxLevel: 1,
        gold: 0,
      };
    }
  }

  return {
    status: 'valid',
    ownedCount: ownedCount > 0 ? ownedCount : 1,
    maxLevel,
    gold,
  };
}

// Module-level session guard so opening plays at most once per app session
// (never replays when returning from Home/Heroes/Battle or across StrictMode remounts)
let hasPlayedTitleOpeningThisSession = false;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// 384x216 (16:9 GBA-era widescreen) layered sunset sky bands — original tokusatsu dusk palette
const SKY_BANDS: ReadonlyArray<{ y: number; h: number; color: string; next?: string }> = [
  { y: 0, h: 18, color: '#14101C', next: '#221324' },
  { y: 18, h: 20, color: '#221324', next: '#3B1626' },
  { y: 38, h: 22, color: '#3B1626', next: '#5C1B28' },
  { y: 60, h: 20, color: '#5C1B28', next: '#822425' },
  { y: 80, h: 18, color: '#822425', next: '#A83422' },
  { y: 98, h: 16, color: '#A83422', next: '#CA5624' },
  { y: 114, h: 14, color: '#CA5624', next: '#E37E29' },
  { y: 128, h: 14, color: '#E37E29', next: '#F2A93B' },
  { y: 142, h: 14, color: '#F2A93B', next: '#FAD062' },
  { y: 156, h: 38, color: '#FAD062' },
];

// Minimal floating pixel sparkles in open dusk sky (active only after T2 opening completes)
const AMBIENT_MOTES: ReadonlyArray<{
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  duration: string;
  delay: string;
}> = [
  { id: 1, left: '14%', top: '62%', size: 3, color: '#FFE08A', duration: '11s', delay: '0s' },
  { id: 2, left: '34%', top: '54%', size: 2, color: '#FFD166', duration: '13s', delay: '-4s' },
  { id: 3, left: '52%', top: '44%', size: 3, color: '#FFF2B8', duration: '12s', delay: '-7s' },
  { id: 4, left: '62%', top: '68%', size: 2, color: '#FFC857', duration: '10s', delay: '-2s' },
  { id: 5, left: '72%', top: '32%', size: 2, color: '#FFE08A', duration: '14s', delay: '-9s' },
  { id: 6, left: '91%', top: '48%', size: 3, color: '#FFD166', duration: '11.5s', delay: '-5.5s' },
];

// Stratified pixel sunset clouds (plum top shadow + warm gold rim underside)
// Upper cirrus strip drifts slowly (44s seamless loop); mid cloud strip drifts gently (36s seamless loop)
const UPPER_CLOUDS: ReadonlyArray<{
  x: number;
  y: number;
  w: number;
  h: number;
  shadow: string;
  rim: string;
}> = [
  { x: 18, y: 42, w: 74, h: 5, shadow: '#4B1D2C', rim: '#D97B30' },
  { x: 30, y: 39, w: 42, h: 3, shadow: '#3D1726', rim: '#E89B42' },
  { x: 214, y: 48, w: 68, h: 5, shadow: '#561C29', rim: '#DE7F32' },
  { x: 226, y: 45, w: 38, h: 3, shadow: '#411624', rim: '#F0AE4A' },
];

const MID_CLOUDS: ReadonlyArray<{
  x: number;
  y: number;
  w: number;
  h: number;
  shadow: string;
  rim: string;
}> = [
  { x: 56, y: 92, w: 48, h: 3, shadow: '#963024', rim: '#F7C259' },
  { x: 124, y: 66, w: 58, h: 4, shadow: '#6E2228', rim: '#EA8D32' },
  { x: 136, y: 63, w: 30, h: 3, shadow: '#541B25', rim: '#F2B249' },
  { x: 190, y: 88, w: 54, h: 3, shadow: '#8C2C24', rim: '#FAD06A' },
  { x: 306, y: 74, w: 64, h: 4, shadow: '#7D2826', rim: '#F5BA4E' },
  { x: 320, y: 71, w: 34, h: 3, shadow: '#612026', rim: '#FFD673' },
];

// Stepped pixel sun halo/disc rings positioned behind Kuuga's silhouette for golden backlighting
const SUN_CX = 286;
const SUN_CY = 126;

function makePixelDiscRows(cx: number, cy: number, radius: number): Array<{ x: number; y: number; w: number }> {
  const rows: Array<{ x: number; y: number; w: number }> = [];
  for (let dy = -radius; dy <= radius; dy += 2) {
    const inside = radius * radius - dy * dy;
    if (inside < 0) continue;
    const halfW = Math.floor(Math.sqrt(inside) / 2) * 2;
    if (halfW > 0) {
      rows.push({ x: cx - halfW, y: cy + dy, w: halfW * 2 });
    }
  }
  return rows;
}

const SUN_HALO_OUTER = makePixelDiscRows(SUN_CX, SUN_CY, 58);
const SUN_HALO_MID = makePixelDiscRows(SUN_CX, SUN_CY, 40);
const SUN_DISC_CORE = makePixelDiscRows(SUN_CX, SUN_CY, 26);

// Distant hazy skyline layer (overscanned left/right for seamless ±5px parallax)
const FAR_BUILDINGS: readonly SkylineBuilding[] = [
  { x: -24, y: 138, w: 22, h: 58 },
  { x: -2, y: 144, w: 20, h: 52 },
  { x: 18, y: 128, w: 24, h: 68, roofStep: { dx: 6, w: 12, h: 5 } },
  { x: 42, y: 140, w: 18, h: 56 },
  { x: 60, y: 118, w: 22, h: 78, antenna: 10 },
  { x: 82, y: 134, w: 26, h: 62 },
  { x: 108, y: 146, w: 20, h: 50 },
  { x: 128, y: 122, w: 24, h: 74, roofStep: { dx: 4, w: 16, h: 4 } },
  { x: 152, y: 138, w: 18, h: 58 },
  { x: 170, y: 126, w: 26, h: 70, antenna: 12 },
  { x: 196, y: 140, w: 22, h: 56 },
  { x: 218, y: 116, w: 28, h: 80, roofStep: { dx: 7, w: 14, h: 6 } },
  { x: 246, y: 136, w: 20, h: 60 },
  { x: 266, y: 148, w: 18, h: 48 },
  { x: 284, y: 138, w: 20, h: 58 },
  { x: 304, y: 120, w: 26, h: 76, antenna: 14 },
  { x: 330, y: 132, w: 22, h: 64 },
  { x: 352, y: 114, w: 24, h: 82, roofStep: { dx: 5, w: 14, h: 5 } },
  { x: 376, y: 136, w: 32, h: 60 },
];

// Mid-ground metropolitan skyscrapers (overscanned left/right for seamless ±9px parallax)
const MID_BUILDINGS: readonly SkylineBuilding[] = [
  { x: -26, y: 148, w: 24, h: 50, windows: true },
  { x: -2, y: 152, w: 28, h: 46, windows: true },
  { x: 26, y: 136, w: 24, h: 62, roofStep: { dx: 4, w: 14, h: 4 }, windows: true },
  { x: 50, y: 158, w: 22, h: 40 },
  { x: 72, y: 140, w: 30, h: 58, antenna: 12, windows: true },
  { x: 102, y: 150, w: 24, h: 48, windows: true },
  { x: 126, y: 162, w: 26, h: 36 },
  { x: 152, y: 138, w: 26, h: 60, roofStep: { dx: 6, w: 14, h: 5 }, windows: true },
  { x: 178, y: 154, w: 22, h: 44, windows: true },
  { x: 200, y: 144, w: 28, h: 54, windows: true },
  { x: 228, y: 160, w: 20, h: 38 },
  { x: 248, y: 150, w: 22, h: 48, windows: true },
  { x: 270, y: 164, w: 24, h: 34 },
  { x: 294, y: 146, w: 24, h: 52, roofStep: { dx: 5, w: 14, h: 4 }, windows: true },
  { x: 318, y: 134, w: 30, h: 64, antenna: 16, windows: true },
  { x: 348, y: 148, w: 22, h: 50, windows: true },
  { x: 370, y: 140, w: 40, h: 58, windows: true },
];

// Foreground framing buildings anchoring left & right edges beneath sunset (stationary camera anchor)
const NEAR_BUILDINGS: readonly SkylineBuilding[] = [
  { x: -2, y: 164, w: 34, h: 34, roofStep: { dx: 6, w: 16, h: 4 }, windows: true },
  { x: 32, y: 176, w: 26, h: 22 },
  { x: 108, y: 180, w: 30, h: 18 },
  { x: 196, y: 178, w: 28, h: 20 },
  { x: 286, y: 174, w: 32, h: 24 },
  { x: 318, y: 166, w: 36, h: 32, windows: true },
  { x: 354, y: 158, w: 34, h: 40, roofStep: { dx: 8, w: 18, h: 5 }, windows: true },
];

function buildLitWindows(
  buildings: readonly SkylineBuilding[],
  seedOffset: number,
  colorPrimary: string,
  colorSecondary: string
): Array<{ x: number; y: number; color: string }> {
  const result: Array<{ x: number; y: number; color: string }> = [];
  buildings.forEach((b, bi) => {
    if (!b.windows) return;
    const cols = Math.floor((b.w - 6) / 5);
    const rows = Math.floor((b.h - 10) / 6);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const hash = (bi * 31 + r * 17 + c * 13 + seedOffset) % 19;
        if (hash === 0 || hash === 5 || hash === 11) {
          result.push({
            x: b.x + 4 + c * 5,
            y: b.y + 5 + r * 6,
            color: hash === 11 ? colorSecondary : colorPrimary,
          });
        }
      }
    }
  });
  return result;
}

const MID_WINDOWS = buildLitWindows(MID_BUILDINGS, 7, '#F5B041', '#D96B27');
const NEAR_WINDOWS = buildLitWindows(NEAR_BUILDINGS, 23, '#FFD166', '#E07A2F');

// Alternating crisp 2x2 pixel dither dots along each sky band transition
const SKY_DITHER_X: readonly number[] = Array.from({ length: 96 }, (_, i) => i * 4);

function SunsetCityBackdrop() {
  return (
    <svg
      className="t1-skyline-svg"
      viewBox="0 0 384 216"
      preserveAspectRatio="xMidYMax slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {/* 1. Stepped dusk-to-gold sky bands with 2x2 Bayer pixel dithering */}
      {SKY_BANDS.map((band) => (
        <g key={band.y}>
          <rect x={0} y={band.y} width={384} height={band.h} fill={band.color} />
          {band.next && (
            <>
              {SKY_DITHER_X.map((dx) => (
                <rect
                  key={`a-${band.y}-${dx}`}
                  x={dx}
                  y={band.y + band.h - 2}
                  width={2}
                  height={2}
                  fill={band.next}
                />
              ))}
              {SKY_DITHER_X.map((dx) => (
                <rect
                  key={`b-${band.y}-${dx}`}
                  x={dx + 2}
                  y={band.y + band.h}
                  width={2}
                  height={2}
                  fill={band.color}
                />
              ))}
            </>
          )}
        </g>
      ))}

      {/* 2. Subtle high stars near upper charcoal-plum zenith (gentle ambient twinkle) */}
      <g className="t3-stars-a">
        <rect x={44} y={10} width={2} height={2} fill="#F5E6C4" opacity={0.48} />
        <rect x={238} y={8} width={2} height={2} fill="#FFE8A8" opacity={0.45} />
        <rect x={360} y={11} width={2} height={2} fill="#F5E6C4" opacity={0.38} />
      </g>
      <g className="t3-stars-b">
        <rect x={156} y={14} width={1} height={1} fill="#F5E6C4" opacity={0.4} />
        <rect x={312} y={16} width={1} height={1} fill="#F5E6C4" opacity={0.42} />
      </g>

      {/* 3. Subtle slow breathing warm sky gradient tint (36s loop) */}
      <rect x={0} y={112} width={384} height={82} fill="#FFCC5C" className="t3-sky-breath" />

      {/* 4. Seamlessly looping upper & mid pixel sunset clouds (44s / 36s linear loops) */}
      <g className="t3-clouds-upper">
        {[0, 384].map((offset) => (
          <g key={`uc-${offset}`} transform={`translate(${offset}, 0)`}>
            {UPPER_CLOUDS.map((cloud, idx) => (
              <g key={idx}>
                <rect x={cloud.x} y={cloud.y} width={cloud.w} height={cloud.h} fill={cloud.shadow} />
                <rect x={cloud.x + 2} y={cloud.y + cloud.h - 1} width={cloud.w - 4} height={1} fill={cloud.rim} />
              </g>
            ))}
          </g>
        ))}
      </g>
      <g className="t3-clouds-mid">
        {[0, 384].map((offset) => (
          <g key={`mc-${offset}`} transform={`translate(${offset}, 0)`}>
            {MID_CLOUDS.map((cloud, idx) => (
              <g key={idx}>
                <rect x={cloud.x} y={cloud.y} width={cloud.w} height={cloud.h} fill={cloud.shadow} />
                <rect x={cloud.x + 2} y={cloud.y + cloud.h - 1} width={cloud.w - 4} height={1} fill={cloud.rim} />
              </g>
            ))}
          </g>
        ))}
      </g>

      {/* 5. Stepped pixel setting sun & softly pulsing golden halo (10s ambient lighting loop) */}
      <g className="t3-sun-halo">
        <g opacity={0.22}>
          {SUN_HALO_OUTER.map((row) => (
            <rect key={`ho-${row.y}`} x={row.x} y={row.y} width={row.w} height={2} fill="#FFD166" />
          ))}
        </g>
        <g opacity={0.32}>
          {SUN_HALO_MID.map((row) => (
            <rect key={`hm-${row.y}`} x={row.x} y={row.y} width={row.w} height={2} fill="#FFE28A" />
          ))}
        </g>
      </g>
      <g>
        {SUN_DISC_CORE.map((row) => (
          <rect key={`hc-${row.y}`} x={row.x} y={row.y} width={row.w} height={2} fill="#FFF2B8" />
        ))}
      </g>
      {/* Horizon atmospheric slice stripes across bottom of sun */}
      <rect x={256} y={138} width={60} height={2} fill="#F5BA4E" opacity={0.55} />
      <rect x={260} y={144} width={52} height={2} fill="#F2A93B" opacity={0.65} />

      {/* 6. Far hazy city skyline (gentle 28s parallax sway, overscanned) */}
      <g className="t3-parallax-far" fill="#5B2029">
        {FAR_BUILDINGS.map((b, i) => (
          <g key={`far-${i}`}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} />
            {b.roofStep && (
              <rect
                x={b.x + b.roofStep.dx}
                y={b.y - b.roofStep.h}
                width={b.roofStep.w}
                height={b.roofStep.h}
              />
            )}
            {b.antenna && <rect x={b.x + Math.floor(b.w / 2)} y={b.y - b.antenna} width={1} height={b.antenna} />}
          </g>
        ))}
      </g>

      {/* Subtle warm sunset haze band separating far and mid skyline (11s ambient pulse) */}
      <rect x={0} y={160} width={384} height={8} fill="#F2A93B" className="t3-horizon-haze" />

      {/* 7. Mid-ground metropolitan skyscrapers (gentle 24s parallax sway, overscanned) */}
      <g className="t3-parallax-mid">
        {MID_BUILDINGS.map((b, i) => (
          <g key={`mid-${i}`}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#24131D" />
            <rect x={b.x} y={b.y} width={b.w} height={1} fill="#D97A2B" opacity={0.55} />
            {b.roofStep && (
              <>
                <rect
                  x={b.x + b.roofStep.dx}
                  y={b.y - b.roofStep.h}
                  width={b.roofStep.w}
                  height={b.roofStep.h}
                  fill="#24131D"
                />
                <rect
                  x={b.x + b.roofStep.dx}
                  y={b.y - b.roofStep.h}
                  width={b.roofStep.w}
                  height={1}
                  fill="#E89238"
                  opacity={0.6}
                />
              </>
            )}
            {b.antenna && (
              <>
                <rect x={b.x + Math.floor(b.w / 2)} y={b.y - b.antenna} width={1} height={b.antenna} fill="#24131D" />
                <rect x={b.x + Math.floor(b.w / 2)} y={b.y - b.antenna} width={1} height={1} fill="#EF4444" opacity={0.9} />
              </>
            )}
          </g>
        ))}
        {MID_WINDOWS.map((win, i) => (
          <rect key={`mw-${i}`} x={win.x} y={win.y} width={2} height={3} fill={win.color} opacity={0.78} />
        ))}
      </g>

      {/* 8. Elevated transit viaduct line across the lower city (stationary camera anchor) */}
      <rect x={0} y={176} width={384} height={4} fill="#1A1017" />
      <rect x={0} y={175} width={384} height={1} fill="#9C4D27" opacity={0.65} />
      {Array.from({ length: 16 }, (_, i) => (
        <rect key={`pil-${i}`} x={i * 26 + 8} y={180} width={3} height={16} fill="#180F16" />
      ))}

      {/* 9. Near charcoal silhouettes framing left/right edges (stationary) */}
      {NEAR_BUILDINGS.map((b, i) => (
        <g key={`near-${i}`}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#121017" />
          <rect x={b.x} y={b.y} width={b.w} height={1} fill="#A35D29" opacity={0.6} />
          {b.roofStep && (
            <>
              <rect
                x={b.x + b.roofStep.dx}
                y={b.y - b.roofStep.h}
                width={b.roofStep.w}
                height={b.roofStep.h}
                fill="#121017"
              />
              <rect
                x={b.x + b.roofStep.dx}
                y={b.y - b.roofStep.h}
                width={b.roofStep.w}
                height={1}
                fill="#C47835"
                opacity={0.7}
              />
            </>
          )}
        </g>
      ))}
      {NEAR_WINDOWS.map((win, i) => (
        <rect key={`nw-${i}`} x={win.x} y={win.y} width={2} height={3} fill={win.color} opacity={0.9} />
      ))}

      {/* 10. Rooftop horizon base shadow */}
      <rect x={0} y={194} width={384} height={22} fill="#0D0B11" />
      <rect x={0} y={193} width={384} height={1} fill="#5C2B22" opacity={0.85} />
    </svg>
  );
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
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#12151B] px-6 py-8 text-center text-[#F3E6C9]"
      style={{
        paddingLeft: 'max(24px, env(safe-area-inset-left))',
        paddingRight: 'max(24px, env(safe-area-inset-right))',
        paddingTop: 'max(24px, env(safe-area-inset-top))',
        paddingBottom: 'max(24px, env(safe-area-inset-bottom))',
      }}
      role="alert"
      aria-live="polite"
      data-orientation-overlay="portrait"
    >
      <div className="prh-pixel-panel-gold flex max-w-sm flex-col items-center px-6 py-6">
        <img
          src={GAME_ICON_SRC}
          alt="PIXEL RIDER HEROES"
          width={68}
          height={68}
          referrerPolicy="no-referrer"
          className="pixel-art mb-5 h-17 w-17 border-2 border-[#C9A353] bg-[#0C0E12]"
        />
        <div
          className="rotate-icon-anim mb-5 flex h-12 w-12 items-center justify-center border-2 border-[#C9A353] bg-[#191D26]"
          aria-hidden="true"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#C9A353"
            strokeWidth="2"
            strokeLinecap="square"
          >
            <rect x="7" y="2" width="10" height="20" />
            <path d="M11 18h2" />
          </svg>
        </div>
        <h1 className="font-pixel text-xs leading-relaxed tracking-widest text-[#C9A353]">
          ROTATE DEVICE
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#F3E6C9]">
          Please rotate your device to landscape mode to play PIXEL RIDER HEROES.
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-[#C9A353]/90">
          กรุณาหมุนหน้าจอเป็นแนวนอนเพื่อเล่นเกม
        </p>
        <p className="mt-3 border-t border-[#303641] pt-2.5 text-[11px] tracking-wider text-[#9AA1AD]">
          LANDSCAPE ONLY · PROGRESS PRESERVED
        </p>
      </div>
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
  const [inventory, setInventory] = useState<PlayerInventoryState>(() =>
    loadPlayerInventory()
  );
  const inventoryRef = useRef<PlayerInventoryState>(inventory);
  inventoryRef.current = inventory;
  const [roster, setRoster] = useState<PlayerRosterSaveData>(() => {
    const loaded = loadPlayerRoster();
    const reconciled = reconcileEquipmentLoadoutReferences(loaded, inventoryRef.current);
    const base = reconciled.roster;
    persistedRosterRef.current = base;
    return import.meta.env.DEV ? createDevAllRidersRoster(base) : base;
  });
  const [homeInventoryOpen, setHomeInventoryOpen] = useState(false);
  const [devBackupAvailable, setDevBackupAvailable] = useState<boolean>(() =>
    hasDevSaveBackup()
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
  const [selectedStageId, setSelectedStageId] = useState<string>(
    BURNING_CHURCH_STAGE.stageId
  );
  const modeScrollLeftRef = useRef(0);
  const dungeonScrollLeftRef = useRef(0);
  const teamReturnScreenRef = useRef<Screen>('home');
  const [isStartActivating, setIsStartActivating] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [isPortrait, setIsPortrait] = useState<boolean>(checkIsPortrait);
  const [isPageHidden, setIsPageHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && document.hidden
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [openingPhase, setOpeningPhase] = useState<OpeningPhase>(() => {
    if (screen !== 'title' || hasPlayedTitleOpeningThisSession || prefersReducedMotion()) {
      hasPlayedTitleOpeningThisSession = true;
      return 'complete';
    }
    return 'playing';
  });
  const [openingWasSkipped, setOpeningWasSkipped] = useState(false);
  const [openingPlayedBefore] = useState<boolean>(
    () => screen !== 'title' || hasPlayedTitleOpeningThisSession
  );

  const { lang, setLang } = useLanguage();
  const [titleView, setTitleView] = useState<TitleView>('start');
  const [saveInfo, setSaveInfo] = useState<SaveInspectionResult>(() => inspectExistingSave());
  const [selectedMenuId, setSelectedMenuId] = useState<TitleMenuOptionId>(() =>
    inspectExistingSave().status === 'valid' ? 'continue' : 'new_game'
  );
  const [titleModal, setTitleModal] = useState<TitleModalState>(null);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [titlePrefs, setTitlePrefs] = useState<HomePreferences>(loadHomePreferences);

  const shellRef = useRef<HTMLElement | null>(null);
  const transitionLockRef = useRef(false);
  const isSavingNewGameRef = useRef(false);
  const sparkTimerRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const openingTimerRef = useRef<number | null>(null);
  const menuTimerRef = useRef<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const openingStartRef = useRef<number | null>(null);
  const openingRemainingRef = useRef<number>(OPENING_DURATION_MS);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuButtonRefs = useRef<Partial<Record<TitleMenuOptionId, HTMLButtonElement | null>>>({});
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const confirmCancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const settingsCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastModalTriggerRef = useRef<TitleMenuOptionId>('new_game');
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
    if (openingTimerRef.current !== null) {
      window.clearTimeout(openingTimerRef.current);
      openingTimerRef.current = null;
    }
    if (menuTimerRef.current !== null) {
      window.clearTimeout(menuTimerRef.current);
      menuTimerRef.current = null;
    }
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    openingStartRef.current = null;
  }, []);

  const refreshSaveInfo = useCallback(() => {
    const inspected = inspectExistingSave();
    setSaveInfo(inspected);
    return inspected;
  }, []);

  const completeOpening = useCallback((skipped: boolean) => {
    if (openingTimerRef.current !== null) {
      window.clearTimeout(openingTimerRef.current);
      openingTimerRef.current = null;
    }
    openingStartRef.current = null;
    openingRemainingRef.current = 0;
    hasPlayedTitleOpeningThisSession = true;
    if (skipped) {
      setOpeningWasSkipped(true);
    }
    setOpeningPhase('complete');
  }, []);

  const handleSkipOpening = useCallback(() => {
    if (screen !== 'title' || openingPhase !== 'playing' || transitionLockRef.current) {
      return;
    }
    completeOpening(true);
  }, [completeOpening, openingPhase, screen]);

  const enterHomeWithFade = useCallback(() => {
    requestLandscapeOrientation();
    hasPlayedTitleOpeningThisSession = true;
    transitionLockRef.current = true;
    hasNavigatedRef.current = true;
    setTitleModal(null);
    setMenuError(null);
    setIsFadingOut(true);

    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
    }
    transitionTimerRef.current = window.setTimeout(() => {
      setScreen('home');
      setIsStartActivating(false);
      setIsFadingOut(false);
      setTitleView('start');
      transitionLockRef.current = false;
      transitionTimerRef.current = null;
    }, FADE_DURATION_MS);
  }, []);

  // PRESS START -> smooth 450ms transition into the retro main menu (keeps living bg mounted)
  const handleStart = useCallback(() => {
    if (transitionLockRef.current || screen !== 'title' || titleView !== 'start') {
      return;
    }

    // Guard against accidental activation while the opening sequence is still playing
    if (openingPhase === 'playing') {
      completeOpening(true);
      return;
    }

    requestLandscapeOrientation();
    hasPlayedTitleOpeningThisSession = true;
    setMenuError(null);
    const inspected = refreshSaveInfo();
    setSelectedMenuId(inspected.status === 'valid' ? 'continue' : 'new_game');
    setTitlePrefs(loadHomePreferences());

    if (prefersReducedMotion()) {
      setTitleView('menu');
      return;
    }

    transitionLockRef.current = true;
    setIsStartActivating(true);
    setTitleView('entering-menu');

    if (menuTimerRef.current !== null) {
      window.clearTimeout(menuTimerRef.current);
    }
    menuTimerRef.current = window.setTimeout(() => {
      menuTimerRef.current = null;
      setIsStartActivating(false);
      setTitleView('menu');
      transitionLockRef.current = false;
    }, MENU_TRANSITION_MS);
  }, [completeOpening, openingPhase, refreshSaveInfo, screen, titleView]);

  const handleCloseTitleModal = useCallback(() => {
    const trigger = lastModalTriggerRef.current;
    setTitleModal(null);
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      menuButtonRefs.current[trigger]?.focus({ preventScroll: true });
    }, 0);
  }, []);

  const handleBackFromMenu = useCallback(() => {
    if (transitionLockRef.current || screen !== 'title' || titleView !== 'menu') {
      return;
    }
    setTitleModal(null);
    setMenuError(null);
    setTitleView('start');
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      startButtonRef.current?.focus({ preventScroll: true });
    }, 0);
  }, [screen, titleView]);

  const handleContinueGame = useCallback(() => {
    if (transitionLockRef.current || isSavingNewGameRef.current) {
      return;
    }
    const inspected = refreshSaveInfo();
    if (inspected.status !== 'valid') {
      setSelectedMenuId('new_game');
      setMenuError(
        inspected.status === 'corrupted'
          ? 'Cannot continue: saved data is corrupted.'
          : 'No valid save data found.'
      );
      return;
    }

    const baseRoster = loadPlayerRoster();
    persistedRosterRef.current = baseRoster;
    const nextRoster = import.meta.env.DEV
      ? createDevAllRidersRoster(baseRoster)
      : baseRoster;
    const nextInventory = loadPlayerInventory();
    const nextTeam = loadTeamFormationState(baseRoster);

    setRoster(nextRoster);
    setInventory(nextInventory);
    setTeamState(nextTeam);
    setActiveBattleSnapshot(null);
    setTeamSaveStatus('idle');
    setTeamSaveError(null);
    enterHomeWithFade();
  }, [enterHomeWithFade, refreshSaveInfo]);

  const executeNewGame = useCallback(() => {
    if (transitionLockRef.current || isSavingNewGameRef.current) {
      return;
    }
    isSavingNewGameRef.current = true;
    setMenuError(null);

    try {
      const storage = typeof window !== 'undefined' ? window.localStorage : null;
      const prevRawRoster = storage?.getItem(RIDER_SAVE_STORAGE_KEY) ?? null;
      const prevRawInv = storage?.getItem(PLAYER_INVENTORY_STORAGE_KEY) ?? null;
      const prevRawTeam = storage?.getItem(TEAM_FORMATION_STORAGE_KEY) ?? null;
      const restoreRaw = (key: string, prev: string | null) => {
        if (!storage) return;
        try {
          if (prev === null) {
            storage.removeItem(key);
          } else {
            storage.setItem(key, prev);
          }
        } catch {
          // Best-effort rollback only
        }
      };

      const freshRoster = createDefaultStarterRoster();
      const freshInventory = createEmptyInventory();
      const freshTeam = createDefaultTeamFormationState();

      const rosterRes = savePlayerRoster(freshRoster);
      if (!rosterRes.ok) {
        setTitleModal(null);
        setMenuError(rosterRes.error ?? 'Failed to initialize new roster save.');
        return;
      }
      const invRes = savePlayerInventory(freshInventory);
      if (!invRes.ok) {
        restoreRaw(RIDER_SAVE_STORAGE_KEY, prevRawRoster);
        setTitleModal(null);
        setMenuError(invRes.error ?? 'Failed to initialize new inventory save.');
        return;
      }
      const teamRes = saveTeamFormationState(freshTeam);
      if (!teamRes.ok) {
        restoreRaw(RIDER_SAVE_STORAGE_KEY, prevRawRoster);
        restoreRaw(PLAYER_INVENTORY_STORAGE_KEY, prevRawInv);
        restoreRaw(TEAM_FORMATION_STORAGE_KEY, prevRawTeam);
        setTitleModal(null);
        setMenuError(teamRes.error ?? 'Failed to initialize new team save.');
        return;
      }

      persistedRosterRef.current = freshRoster;
      setRoster(
        import.meta.env.DEV ? createDevAllRidersRoster(freshRoster) : freshRoster
      );
      setInventory(freshInventory);
      setTeamState(freshTeam);
      setArchiveState(DEFAULT_ARCHIVE_STATE);
      setActiveBattleSnapshot(null);
      setTeamSaveStatus('idle');
      setTeamSaveError(null);
      refreshSaveInfo();
      enterHomeWithFade();
    } finally {
      isSavingNewGameRef.current = false;
    }
  }, [enterHomeWithFade, refreshSaveInfo]);

  const handleRequestNewGame = useCallback(() => {
    if (transitionLockRef.current || isSavingNewGameRef.current) {
      return;
    }
    setMenuError(null);
    const inspected = refreshSaveInfo();
    if (inspected.status === 'missing') {
      executeNewGame();
      return;
    }
    lastModalTriggerRef.current = 'new_game';
    setTitleModal({ kind: 'confirm-new-game' });
  }, [executeNewGame, refreshSaveInfo]);

  const handleOpenTitleSettings = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setMenuError(null);
    setTitlePrefs(loadHomePreferences());
    lastModalTriggerRef.current = 'settings';
    setTitleModal({ kind: 'settings' });
  }, []);

  const handleUpdateTitleQuality = useCallback((quality: VisualQuality) => {
    setTitlePrefs((prev) => {
      const next: HomePreferences = { ...prev, quality };
      saveHomePreferences(next);
      return next;
    });
  }, []);

  const handleActivateMenuOption = useCallback(
    (id: TitleMenuOptionId) => {
      setSelectedMenuId(id);
      switch (id) {
        case 'continue':
          handleContinueGame();
          break;
        case 'new_game':
          handleRequestNewGame();
          break;
        case 'settings':
          handleOpenTitleSettings();
          break;
        case 'back':
          handleBackFromMenu();
          break;
      }
    },
    [
      handleBackFromMenu,
      handleContinueGame,
      handleOpenTitleSettings,
      handleRequestNewGame,
    ]
  );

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
      inventoryRef.current = nextInventory;
      setInventory(nextInventory);
      return { ok: true };
    },
    []
  );

  /** Atomic dual-key commit handler for Summon transactions (rollback on any save failure). */
  const handleCommitSummon = useCallback(
    (
      nextRoster: PlayerRosterSaveData,
      nextInventory: PlayerInventoryState
    ): { ok: boolean; error?: string } => {
      const prevPersistedRoster = persistedRosterRef.current ?? loadPlayerRoster();
      const nextOwned: PlayerRosterSaveData['ownedRiders'] = {
        ...prevPersistedRoster.ownedRiders,
      };
      for (const [riderId, record] of Object.entries(nextRoster.ownedRiders)) {
        if (record?.ownershipStatus === 'OWNED') {
          nextOwned[riderId] = record;
        }
      }
      const nextPersistedRoster: PlayerRosterSaveData = {
        ...prevPersistedRoster,
        ownedRiders: nextOwned,
      };

      const rosterSave = savePlayerRoster(nextPersistedRoster);
      if (!rosterSave.ok) {
        return { ok: false, error: rosterSave.error ?? 'Failed to save Rider roster.' };
      }

      const invSave = savePlayerInventory(nextInventory);
      if (!invSave.ok) {
        savePlayerRoster(prevPersistedRoster);
        return { ok: false, error: invSave.error ?? 'Failed to save inventory.' };
      }

      persistedRosterRef.current = nextPersistedRoster;
      inventoryRef.current = nextInventory;
      setRoster(nextRoster);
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

  const handleDevUnlockAll = useCallback(
    (options: { maxAllRiders: boolean }) => {
      const baseRoster = persistedRosterRef.current ?? roster;
      const res = applyDevUnlockAll(baseRoster, inventoryRef.current, options);
      if (!res.ok) {
        return {
          ok: false,
          messageEn: res.error ?? 'Failed to apply DEV unlock.',
          messageTh: res.error ?? 'เปิดโหมด DEV ไม่สำเร็จ',
        };
      }
      persistedRosterRef.current = res.roster;
      inventoryRef.current = res.inventory;
      setRoster(res.roster);
      setInventory(res.inventory);
      setDevBackupAvailable(hasDevSaveBackup());
      const s = res.summary;
      return {
        ok: true,
        messageEn: `Unlocked ${s.ridersUnlocked} Riders, ${s.stagesUnlocked} stages, ${s.dungeonsUnlocked} dungeon tiers, ${s.itemsSetCount} items (×9,999), +${s.equipmentAdded} gear (${s.equipmentTotal} total)${s.maxedRiders ? ' · All Riders MAXED' : ''}.`,
        messageTh: `ปลดล็อก ${s.ridersUnlocked} ไรเดอร์, ${s.stagesUnlocked} ด่าน, ดันเจี้ยน ${s.dungeonsUnlocked} ระดับ, ไอเทม ${s.itemsSetCount} ชนิด (×9,999), เพิ่มอุปกรณ์ +${s.equipmentAdded} ชิ้น (รวม ${s.equipmentTotal})${s.maxedRiders ? ' · อัปเต็มทุกตัว' : ''}`,
      };
    },
    [roster]
  );

  const handleDevRestoreSave = useCallback(() => {
    const res = restoreDevOriginalSave();
    if (!res.ok || !res.roster || !res.inventory) {
      return {
        ok: false,
        messageEn: res.error ?? 'Failed to restore original save.',
        messageTh: res.error ?? 'กู้คืนเซฟเดิมไม่สำเร็จ',
      };
    }
    persistedRosterRef.current = res.roster;
    inventoryRef.current = res.inventory;
    setRoster(import.meta.env.DEV ? createDevAllRidersRoster(res.roster) : res.roster);
    setInventory(res.inventory);
    setDevBackupAvailable(hasDevSaveBackup());
    return {
      ok: true,
      messageEn: 'Original save restored successfully.',
      messageTh: 'กู้คืนเซฟเดิมเรียบร้อยแล้ว',
    };
  }, []);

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

  const handleOpenAdventure = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setPreviousScreen(screen === 'modes' ? 'modes' : 'home');
    hasNavigatedRef.current = true;
    setScreen('adventure');
  }, [screen]);

  const handleCloseAdventure = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    setScreen(previousScreen === 'modes' ? 'modes' : 'home');
  }, [previousScreen]);

  const handleSelectStageForTeam = useCallback(
    (stageId: string) => {
      if (transitionLockRef.current) {
        return;
      }
      const cleared = inventoryRef.current.clearedStageIds ?? [];
      if (!isStageEnterable(stageId, cleared)) {
        return;
      }
      setSelectedStageId(stageId);
      teamReturnScreenRef.current = 'adventure';
      setTeamMode('prebattle');
      setPreviousScreen('adventure');
      hasNavigatedRef.current = true;
      setScreen('team');
    },
    []
  );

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
      lastBattleResultSnapshotRef.current = null;
      setLastBattleSettlement(null);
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
    lastBattleResultSnapshotRef.current = null;
    setLastBattleSettlement(null);
    setActiveBattleSnapshot(null);
    setPreviousScreen(screen);
    setScreen('battle');
  }, [screen]);

  const handleStartMonsterTestBattle = useCallback(() => {
    if (transitionLockRef.current || screen === 'battle') {
      return;
    }
    const baseSnapshot = createDevPrototypeSnapshot();
    lastBattleResultSnapshotRef.current = null;
    setLastBattleSettlement(null);
    setActiveBattleSnapshot({
      ...baseSnapshot,
      stageId: DEV_MONSTER_TEST_STAGE.stageId,
    });
    setPreviousScreen('spritelab');
    setScreen('battle');
  }, [screen]);

  const lastBattleResultSnapshotRef = useRef<BattleResultSnapshot | null>(null);
  const [lastBattleSettlement, setLastBattleSettlement] =
    useState<BattleSettlementOutcome | null>(null);

  const handleCloseBattlePreview = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    lastBattleResultSnapshotRef.current = null;
    setLastBattleSettlement(null);
    setActiveBattleSnapshot(null);
    setScreen(previousScreen === 'battle' ? 'home' : previousScreen);
  }, [previousScreen]);

  const handleReturnToLobbyFromBattle = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    lastBattleResultSnapshotRef.current = null;
    setLastBattleSettlement(null);
    setActiveBattleSnapshot(null);
    setScreen('home');
  }, []);

  const handleBattleOutcome = useCallback(
    (resultSnapshot: BattleResultSnapshot): BattleSettlementOutcome => {
      lastBattleResultSnapshotRef.current = resultSnapshot;
      const baseRoster = persistedRosterRef.current ?? roster;
      const settlement = settleAuthorizedBattleResult({
        resultSnapshot,
        inventory: inventoryRef.current,
        roster: baseRoster,
        saveSlotId: DEFAULT_SAVE_SLOT_ID,
      });

      if (settlement.ok) {
        if (settlement.inventory !== inventoryRef.current) {
          inventoryRef.current = settlement.inventory;
          setInventory(settlement.inventory);
        }
        if (settlement.roster !== baseRoster) {
          persistedRosterRef.current = settlement.roster;
          setRoster(settlement.roster);
        }
      }

      setLastBattleSettlement(settlement);
      return settlement;
    },
    [roster]
  );

  const handleRetryBattleSettlement = useCallback(() => {
    const snapshot = lastBattleResultSnapshotRef.current;
    if (!snapshot) {
      return;
    }
    const baseRoster = persistedRosterRef.current ?? roster;
    const settlement = retryPendingBattleSettlement({
      resultSnapshot: snapshot,
      inventory: inventoryRef.current,
      roster: baseRoster,
      saveSlotId: DEFAULT_SAVE_SLOT_ID,
    });

    if (settlement.ok) {
      if (settlement.inventory !== inventoryRef.current) {
        inventoryRef.current = settlement.inventory;
        setInventory(settlement.inventory);
      }
      if (settlement.roster !== baseRoster) {
        persistedRosterRef.current = settlement.roster;
        setRoster(settlement.roster);
      }
    }

    setLastBattleSettlement(settlement);
  }, [roster]);

  const handleNextStageFromBattle = useCallback(() => {
    if (transitionLockRef.current) {
      return;
    }
    const dest = lastBattleSettlement?.nextDestination;
    if (!dest || !lastBattleSettlement?.ok) {
      return;
    }
    lastBattleResultSnapshotRef.current = null;
    setLastBattleSettlement(null);
    setActiveBattleSnapshot(null);
    if (dest.kind === 'dungeons') {
      setPreviousScreen('home');
      hasNavigatedRef.current = true;
      setScreen('dungeons');
    } else if (dest.kind === 'stage' && dest.stageId) {
      const cleared =
        lastBattleSettlement.inventory?.clearedStageIds ??
        inventoryRef.current.clearedStageIds ??
        [];
      if (isStageEnterable(dest.stageId, cleared)) {
        setSelectedStageId(dest.stageId);
        teamReturnScreenRef.current = 'adventure';
        setTeamMode('prebattle');
        setPreviousScreen('adventure');
        hasNavigatedRef.current = true;
        setScreen('team');
      } else {
        setPreviousScreen('home');
        hasNavigatedRef.current = true;
        setScreen('adventure');
      }
    }
  }, [lastBattleSettlement]);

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
      setTitleView('start');
      setTitleModal(null);
      setMenuError(null);
      setIsStartActivating(false);
      setIsFadingOut(false);
      transitionLockRef.current = false;
      transitionTimerRef.current = null;
    }, RETURN_FADE_DURATION_MS);
  }, [clearTimers, screen]);

  // Keep orientation state synchronized across all devices
  useEffect(() => {
    const updateOrientation = () => {
      setIsPortrait(checkIsPortrait());
    };

    updateOrientation();

    const mediaQuery = window.matchMedia
      ? window.matchMedia('(orientation: portrait)')
      : null;

    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', updateOrientation);
      } else {
        mediaQuery.addListener(updateOrientation);
      }
    }

    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);

    return () => {
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', updateOrientation);
        } else {
          mediaQuery.removeListener(updateOrientation);
        }
      }
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  // Pause title screen animations & timers while tab/page is hidden
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsPageHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Coordinate the 1800ms T2 opening sequence with portrait/visibility pause and reduced-motion preferences
  useEffect(() => {
    if (screen !== 'title' || openingPhase !== 'playing' || isPortrait || isPageHidden) {
      return;
    }

    if (prefersReducedMotion()) {
      completeOpening(true);
      return;
    }

    const remaining = Math.max(0, openingRemainingRef.current);
    openingStartRef.current = Date.now();
    openingTimerRef.current = window.setTimeout(() => {
      openingTimerRef.current = null;
      openingStartRef.current = null;
      completeOpening(false);
    }, remaining);

    const motionQuery = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    const handleMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        completeOpening(true);
      }
    };
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', handleMotionChange);
      } else {
        motionQuery.addListener(handleMotionChange);
      }
    }

    return () => {
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', handleMotionChange);
        } else {
          motionQuery.removeListener(handleMotionChange);
        }
      }
      if (openingTimerRef.current !== null) {
        window.clearTimeout(openingTimerRef.current);
        openingTimerRef.current = null;
      }
      if (openingStartRef.current !== null) {
        const elapsed = Date.now() - openingStartRef.current;
        openingRemainingRef.current = Math.max(0, openingRemainingRef.current - elapsed);
        openingStartRef.current = null;
      }
    };
  }, [completeOpening, isPageHidden, isPortrait, openingPhase, screen]);

  // Global keyboard handling on title screen:
  // - During T2 opening: Enter/Space skips opening
  // - On PRESS START: Enter/Space transitions into main menu
  // - On Main Menu: ArrowUp/ArrowDown navigates, Enter/Space activates, Escape goes back
  // - In Dialogs: Escape closes modal without altering saves
  useEffect(() => {
    if (screen !== 'title' || isPortrait) {
      return;
    }

    const enabledIds: TitleMenuOptionId[] = TITLE_MENU_ITEMS.filter(
      (item) => item.id !== 'continue' || saveInfo.status === 'valid'
    ).map((item) => item.id);

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || transitionLockRef.current) {
        return;
      }

      if (titleModal !== null) {
        if (event.key === 'Escape') {
          event.preventDefault();
          handleCloseTitleModal();
          return;
        }
        if (event.key === 'Tab' && modalCardRef.current) {
          const focusables = Array.from(
            modalCardRef.current.querySelectorAll<HTMLElement>(
              'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
            )
          );
          if (focusables.length > 0) {
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = document.activeElement;
            if (event.shiftKey) {
              if (active === first || !modalCardRef.current.contains(active)) {
                event.preventDefault();
                last.focus({ preventScroll: true });
              }
            } else if (active === last || !modalCardRef.current.contains(active)) {
              event.preventDefault();
              first.focus({ preventScroll: true });
            }
          }
        }
        return;
      }

      if (openingPhase === 'playing') {
        if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
          event.preventDefault();
          handleSkipOpening();
        }
        return;
      }

      if (titleView === 'start') {
        if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
          event.preventDefault();
          handleStart();
        }
        return;
      }

      if (titleView === 'menu') {
        if (event.key === 'Escape') {
          event.preventDefault();
          handleBackFromMenu();
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const currentIdx = Math.max(0, enabledIds.indexOf(selectedMenuId));
          const delta = event.key === 'ArrowDown' ? 1 : -1;
          const nextIdx = (currentIdx + delta + enabledIds.length) % enabledIds.length;
          const nextId = enabledIds[nextIdx];
          setSelectedMenuId(nextId);
          menuButtonRefs.current[nextId]?.focus({ preventScroll: true });
          return;
        }
        if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
          // Allow native button activation if focus is already on an enabled menu button
          const activeEl = document.activeElement;
          const focusedMenuBtn =
            activeEl instanceof HTMLButtonElement &&
            activeEl.classList.contains('t4-menu-item');
          if (!focusedMenuBtn) {
            event.preventDefault();
            handleActivateMenuOption(selectedMenuId);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    handleActivateMenuOption,
    handleBackFromMenu,
    handleCloseTitleModal,
    handleSkipOpening,
    handleStart,
    isPortrait,
    openingPhase,
    saveInfo.status,
    screen,
    selectedMenuId,
    titleModal,
    titleView,
  ]);

  // Move focus cleanly to selected menu option once menu transition completes
  useEffect(() => {
    if (screen !== 'title' || isPortrait || titleView !== 'menu' || titleModal !== null) {
      return;
    }
    const targetId: TitleMenuOptionId =
      selectedMenuId === 'continue' && saveInfo.status !== 'valid'
        ? 'new_game'
        : selectedMenuId;
    menuButtonRefs.current[targetId]?.focus({ preventScroll: true });
  }, [isPortrait, saveInfo.status, screen, selectedMenuId, titleModal, titleView]);

  // Default focus to safe action inside title modals (CANCEL on New Game overwrite)
  useEffect(() => {
    if (!titleModal) {
      return;
    }
    if (titleModal.kind === 'confirm-new-game') {
      confirmCancelButtonRef.current?.focus({ preventScroll: true });
    } else if (titleModal.kind === 'settings') {
      settingsCloseButtonRef.current?.focus({ preventScroll: true });
    }
  }, [titleModal]);

  // Restore focus to PRESS START when returning from Home (avoid overriding initial look on first paint)
  useEffect(() => {
    if (isPortrait) {
      return;
    }
    if (
      screen === 'title' &&
      titleView === 'start' &&
      hasNavigatedRef.current &&
      openingPhase === 'complete'
    ) {
      refreshSaveInfo();
      startButtonRef.current?.focus({ preventScroll: true });
    }
  }, [isPortrait, openingPhase, refreshSaveInfo, screen, titleView]);

  // Clean up any pending transition or opening timers on unmount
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

  const logoImgStyle: CSSProperties = {
    width: `${(TITLE_LOGO_W / TITLE_LOGO_CROP_W) * 100}%`,
    height: `${(TITLE_LOGO_H / TITLE_LOGO_CROP_H) * 100}%`,
    left: `${-(TITLE_LOGO_CROP_X / TITLE_LOGO_CROP_W) * 100}%`,
    top: `${-(TITLE_LOGO_CROP_Y / TITLE_LOGO_CROP_H) * 100}%`,
  };

  const logoShineMaskStyle: CSSProperties = {
    ...logoImgStyle,
    maskImage: `url('${TITLE_LOGO_SRC}')`,
    WebkitMaskImage: `url('${TITLE_LOGO_SRC}')`,
  };

  const heroHighlightMaskStyle: CSSProperties = {
    maskImage: `url('${TITLE_HERO_SRC}')`,
    WebkitMaskImage: `url('${TITLE_HERO_SRC}')`,
  };

  const isOpeningPlaying = openingPhase === 'playing';
  const isInstantReveal = openingWasSkipped || openingPlayedBefore || hasNavigatedRef.current;
  const shouldPauseTitleAnimations = isPortrait || isPageHidden;

  const isMenuMode = titleView === 'entering-menu' || titleView === 'menu';
  const menuStateClass =
    titleView === 'entering-menu'
      ? 't4-entering-menu'
      : titleView === 'menu'
        ? 't4-menu-open'
        : 't4-start-view';

  return (
    <main ref={shellRef} className="viewport-shell" aria-label="PIXEL RIDER HEROES">
      {screen === 'title' ? (
        <section
          className={`t1-title-screen ${
            isOpeningPlaying ? 't2-opening-playing' : 't2-opening-complete t3-living'
          } ${isInstantReveal ? 't2-reveal-instant' : 't2-reveal-animated'} ${menuStateClass} ${
            shouldPauseTitleAnimations ? 'animations-paused' : ''
          }`}
          onClick={isOpeningPlaying ? handleSkipOpening : undefined}
          aria-label="Title screen"
        >
          {/* Full-bleed crisp 16-bit pixel-art sunset city skyline (kept mounted across menu transition) */}
          <SunsetCityBackdrop />

          {/* Minimal floating golden dust motes (active only after T2 opening completes) */}
          {!isOpeningPlaying && (
            <div className="t3-motes-layer" aria-hidden="true">
              {AMBIENT_MOTES.map((mote) => {
                const moteStyle = {
                  left: mote.left,
                  top: mote.top,
                  width: `${mote.size}px`,
                  height: `${mote.size}px`,
                  backgroundColor: mote.color,
                  '--m-dur': mote.duration,
                  '--m-delay': mote.delay,
                } as CSSProperties;
                return <span key={mote.id} className="t3-ambient-mote" style={moteStyle} />;
              })}
            </div>
          )}

          {/* Subtle warm horizon gradient haze to separate foreground silhouette & text */}
          <div className="t1-atmosphere-vignette" aria-hidden="true" />

          {/* Hero character layer — Kuuga Mighty Form backlit by setting sun */}
          {!heroFailed && (
            <div className="t1-hero-layer" aria-hidden="true">
              <div className="t1-hero-backlight" />
              <div className="t3-hero-idle-wrap">
                <img
                  src={TITLE_HERO_SRC}
                  alt=""
                  width={TITLE_HERO_W}
                  height={TITLE_HERO_H}
                  decoding="async"
                  draggable={false}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroFailed(true)}
                  className="pixel-art t1-hero-img"
                />
                {/* Occasional subtle golden armor glint masked strictly to Kuuga's pixels */}
                {!isOpeningPlaying && (
                  <div className="t3-hero-highlight-layer" style={heroHighlightMaskStyle}>
                    <span className="t3-hero-highlight-bar" />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Grounding rooftop parapet bezel concealing hero lower edge */}
          <div className="t1-parapet-bar" aria-hidden="true" />

          {/* 0–400ms pixel-style opening curtain fading from deep charcoal darkness */}
          {isOpeningPlaying && <div className="t2-opening-veil" aria-hidden="true" />}

          {/* Primary foreground column: Logo (upper-left) & PRESS START / Main Menu (lower-left) */}
          <div className="t1-foreground">
            <div className="t1-brand-block">
              {!logoFailed ? (
                <h1 className="m-0">
                  <div className="t1-logo-crop">
                    <img
                      src={TITLE_LOGO_SRC}
                      alt="PIXEL RIDER HEROES"
                      width={TITLE_LOGO_W}
                      height={TITLE_LOGO_H}
                      decoding="async"
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      style={logoImgStyle}
                      className="pixel-art t1-logo-img"
                    />
                    {/* 1400–1800ms T2 opening golden sweep OR occasional T3 subtle highlight */}
                    <div
                      className="t2-logo-shine-layer"
                      style={logoShineMaskStyle}
                      aria-hidden="true"
                    >
                      <span
                        className={
                          isOpeningPlaying ? 't2-logo-shine-bar' : 't3-logo-ambient-bar'
                        }
                      />
                    </div>
                  </div>
                </h1>
              ) : (
                <h1 className="t1-logo-fallback font-pixel">
                  PIXEL RIDER HEROES
                </h1>
              )}

              {/* 1400–1800ms minimal pixel sparkles along logo bevels */}
              {isOpeningPlaying && !logoFailed && (
                <div className="t2-sparkle-layer" aria-hidden="true">
                  {LOGO_SPARKLES.map((sparkle) => {
                    const sparkleStyle = {
                      left: sparkle.left,
                      top: sparkle.top,
                      width: `${sparkle.size}px`,
                      height: `${sparkle.size}px`,
                      '--sp-delay': sparkle.delay,
                      '--sp-color': sparkle.color,
                    } as CSSProperties;
                    return (
                      <svg
                        key={sparkle.id}
                        className="t2-logo-sparkle"
                        style={sparkleStyle}
                        viewBox="0 0 5 5"
                        shapeRendering="crispEdges"
                      >
                        <rect x="2" y="0" width="1" height="5" fill={sparkle.color} />
                        <rect x="0" y="2" width="5" height="1" fill={sparkle.color} />
                        <rect x="2" y="2" width="1" height="1" fill="#FFFFFF" />
                      </svg>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="t1-action-block">
              <button
                ref={startButtonRef}
                type="button"
                tabIndex={isOpeningPlaying || isMenuMode ? -1 : 0}
                onClick={handleStart}
                onKeyDown={handleStartKeyDown}
                disabled={isOpeningPlaying || isMenuMode || isStartActivating || isFadingOut}
                aria-hidden={isOpeningPlaying || isMenuMode}
                aria-label="Press Start to open main menu"
                className={`t1-start-btn ${isStartActivating ? 't1-start-btn-active' : ''}`}
              >
                <span className="t1-start-caret" aria-hidden="true">▸</span>
                <span>PRESS START</span>
              </button>
            </div>

            {/* T4 Retro Pixel RPG Main Menu (revealed smoothly 300–450ms after PRESS START) */}
            {isMenuMode && (
              <div className="t4-menu-panel" role="region" aria-label="Main menu">
                <nav className="t4-menu-list" aria-label="Title menu options">
                  {TITLE_MENU_ITEMS.map((item) => {
                    const isDisabled =
                      item.id === 'continue' && saveInfo.status !== 'valid';
                    const isSelected = selectedMenuId === item.id && !isDisabled;

                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          menuButtonRefs.current[item.id] = el;
                        }}
                        type="button"
                        disabled={isDisabled || isFadingOut || titleView === 'entering-menu'}
                        aria-disabled={isDisabled}
                        aria-current={isSelected ? 'true' : undefined}
                        data-menu-option={item.id}
                        onMouseEnter={() => {
                          if (!isDisabled) {
                            setSelectedMenuId(item.id);
                          }
                        }}
                        onFocus={() => {
                          if (!isDisabled) {
                            setSelectedMenuId(item.id);
                          }
                        }}
                        onClick={() => handleActivateMenuOption(item.id)}
                        className={`t4-menu-item ${isSelected ? 't4-menu-item-selected' : ''} ${
                          isDisabled ? 't4-menu-item-disabled' : ''
                        }`}
                      >
                        <span className="t4-menu-caret" aria-hidden="true">
                          ▸
                        </span>
                        <span className="t4-menu-label">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                {/* Honest single-line save status indicator beneath menu options */}
                <div className="t4-save-status" role="status" aria-live="polite">
                  {menuError ? (
                    <span className="t4-status-error">{menuError}</span>
                  ) : saveInfo.status === 'valid' ? (
                    <span className="t4-status-valid">
                      LV.{saveInfo.maxLevel} · {saveInfo.ownedCount} RIDER
                      {saveInfo.ownedCount === 1 ? '' : 'S'} · {saveInfo.gold.toLocaleString()}G
                    </span>
                  ) : saveInfo.status === 'corrupted' ? (
                    <span className="t4-status-corrupt">
                      Save unreadable — Continue disabled
                    </span>
                  ) : (
                    <span className="t4-status-missing">No saved game found</span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Explicit Confirmation Modal before replacing existing/unreadable save data */}
          {titleModal?.kind === 'confirm-new-game' && (
            <div
              className="t4-modal-backdrop"
              role="presentation"
              onClick={handleCloseTitleModal}
            >
              <div
                ref={modalCardRef}
                className="t4-modal-card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="t4-newgame-title"
                onClick={(e) => e.stopPropagation()}
              >
                <h2 id="t4-newgame-title" className="t4-modal-title font-pixel">
                  START NEW GAME?
                </h2>
                <p className="t4-modal-body">
                  {saveInfo.status === 'corrupted'
                    ? 'Existing save data could not be read. Starting a new game will replace it with fresh starter progress.'
                    : `Existing progress (${saveInfo.ownedCount} Rider${
                        saveInfo.ownedCount === 1 ? '' : 's'
                      }, LV.${saveInfo.maxLevel}, ${saveInfo.gold.toLocaleString()}G) will be replaced.`}
                </p>
                <p className="t4-modal-subnote">
                  Display and language preferences will be kept.
                </p>
                <div className="t4-modal-actions">
                  <button
                    ref={confirmCancelButtonRef}
                    type="button"
                    className="t4-modal-btn t4-modal-btn-secondary"
                    onClick={handleCloseTitleModal}
                  >
                    CANCEL
                  </button>
                  <button
                    type="button"
                    className="t4-modal-btn t4-modal-btn-danger"
                    onClick={executeNewGame}
                  >
                    START NEW GAME
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Retro Settings Modal reusing existing Language & Visual Quality persistence */}
          {titleModal?.kind === 'settings' && (
            <div
              className="t4-modal-backdrop"
              role="presentation"
              onClick={handleCloseTitleModal}
            >
              <div
                ref={modalCardRef}
                className="t4-modal-card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="t4-settings-title"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="t4-modal-header">
                  <h2 id="t4-settings-title" className="t4-modal-title font-pixel">
                    SETTINGS
                  </h2>
                  <button
                    ref={settingsCloseButtonRef}
                    type="button"
                    className="t4-modal-close"
                    onClick={handleCloseTitleModal}
                  >
                    CLOSE
                  </button>
                </div>

                <div className="t4-settings-group">
                  <div className="t4-settings-label font-pixel">LANGUAGE</div>
                  <div className="t4-settings-row">
                    <button
                      type="button"
                      aria-pressed={lang === 'th'}
                      className={`t4-toggle-btn ${lang === 'th' ? 't4-toggle-btn-active' : ''}`}
                      onClick={() => setLang('th')}
                    >
                      ภาษาไทย (TH)
                    </button>
                    <button
                      type="button"
                      aria-pressed={lang === 'en'}
                      className={`t4-toggle-btn ${lang === 'en' ? 't4-toggle-btn-active' : ''}`}
                      onClick={() => setLang('en')}
                    >
                      ENGLISH (EN)
                    </button>
                  </div>
                </div>

                <div className="t4-settings-group">
                  <div className="t4-settings-label font-pixel">DISPLAY QUALITY</div>
                  <div className="t4-settings-row">
                    <button
                      type="button"
                      aria-pressed={titlePrefs.quality === 'HIGH'}
                      className={`t4-toggle-btn ${
                        titlePrefs.quality === 'HIGH' ? 't4-toggle-btn-active' : ''
                      }`}
                      onClick={() => handleUpdateTitleQuality('HIGH')}
                    >
                      HIGH
                    </button>
                    <button
                      type="button"
                      aria-pressed={titlePrefs.quality === 'LOW'}
                      className={`t4-toggle-btn ${
                        titlePrefs.quality === 'LOW' ? 't4-toggle-btn-active' : ''
                      }`}
                      onClick={() => handleUpdateTitleQuality('LOW')}
                    >
                      LOW
                    </button>
                  </div>
                </div>

                <div className="t4-settings-meta">
                  <div>
                    <span className="t4-meta-key">Audio</span>
                    <span className="t4-meta-val">Not yet available</span>
                  </div>
                  <div>
                    <span className="t4-meta-key">Battle Animation</span>
                    <span className="t4-meta-val">Normal / Quick &amp; ×1 / ×2 set in battle</span>
                  </div>
                </div>
              </div>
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
        <BattleSpriteLabScreen
          onClose={handleCloseSpriteLab}
          onStartMonsterTestBattle={handleStartMonsterTestBattle}
        />
      ) : screen === 'team' ? (
        (() => {
          const activeStage =
            getCampaignStageById(selectedStageId) ?? getCampaignStageById(BURNING_CHURCH_STAGE.stageId);
          return (
            <TeamFormationScreen
              mode={teamMode}
              roster={roster}
              inventory={inventory}
              teamState={teamState}
              stageId={
                teamMode === 'prebattle'
                  ? activeStage?.stageId ?? BURNING_CHURCH_STAGE.stageId
                  : undefined
              }
              stageCode={
                teamMode === 'prebattle'
                  ? activeStage?.stageCode ?? BURNING_CHURCH_STAGE.stageCode
                  : undefined
              }
              stageName={
                teamMode === 'prebattle'
                  ? activeStage?.stageName ?? BURNING_CHURCH_STAGE.stageName
                  : undefined
              }
              saveStatus={teamSaveStatus}
              saveError={teamSaveError}
              onUpdateTeamState={handleUpdateTeamState}
              onRetrySave={handleRetrySaveTeam}
              onBack={handleCloseTeam}
              onStartBattle={handleStartBattleWithSnapshot}
            />
          );
        })()
      ) : screen === 'battle' ? (
        <BattleScreen
          battleSnapshot={activeBattleSnapshot}
          roster={roster}
          settlementState={lastBattleSettlement}
          onExit={handleCloseBattlePreview}
          onReturnToLobby={handleReturnToLobbyFromBattle}
          onBattleOutcome={handleBattleOutcome}
          onRetrySave={handleRetryBattleSettlement}
          onNextStage={handleNextStageFromBattle}
        />
      ) : screen === 'adventure' ? (
        <AdventureScreen
          inventory={inventory}
          initialStageId={selectedStageId}
          onBack={handleCloseAdventure}
          onHome={handleNavigateHome}
          onSelectStageForTeam={handleSelectStageForTeam}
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
          onOpenAdventure={handleOpenAdventure}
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
      ) : screen === 'summon' ? (
        <SummonScreen
          roster={roster}
          inventory={inventory}
          onCommitSummon={handleCommitSummon}
          onInspectRider={(riderId) => {
            setArchiveState((prev) => ({ ...prev, selectedRiderId: riderId }));
            setPreviousScreen('summon');
            hasNavigatedRef.current = true;
            setScreen('details');
          }}
          onBack={handleNavigateHome}
          onHome={handleNavigateHome}
        />
      ) : (
        <>
          <HomeScreen
            isPortrait={isPortrait}
            playerGold={inventory.gold}
            onReturnToTitle={handleReturnToTitle}
            onOpenHeroes={handleOpenHeroes}
            onOpenGameModes={handleOpenGameModes}
            onOpenTeam={handleOpenTeamHome}
            onOpenPreBattle={handleOpenAdventure}
            onOpenInventory={() => setHomeInventoryOpen(true)}
            onOpenSummon={() => {
              if (transitionLockRef.current) return;
              setPreviousScreen(screen);
              hasNavigatedRef.current = true;
              setScreen('summon');
            }}
            hasDevBackup={devBackupAvailable}
            onDevUnlockAll={handleDevUnlockAll}
            onDevRestoreSave={handleDevRestoreSave}
          />
          {homeInventoryOpen &&
            (() => {
              const prefRiderId = loadHomePreferences().selectedRiderId;
              const activeHomeRider =
                (prefRiderId &&
                  RIDER_BY_ID[prefRiderId] &&
                  roster.ownedRiders[prefRiderId]?.ownershipStatus === 'OWNED'
                  ? RIDER_BY_ID[prefRiderId]
                  : null) ??
                RIDER_BY_ID[STARTER_RIDER_ID];
              const homeLoadout = getRiderEquipmentLoadout(roster, activeHomeRider.id, null);
              const homeStats = calculateCharacterStatsForRoster(activeHomeRider, roster, {
                inventory,
              });
              const homeOwned =
                roster.ownedRiders[activeHomeRider.id]?.ownershipStatus === 'OWNED';
              return (
                <EquipmentInventoryOverlay
                  open={homeInventoryOpen}
                  mode="global"
                  initialCategory="ALL"
                  initialSlotFilter="ALL"
                  activeRiderId={activeHomeRider.id}
                  activeRiderName={activeHomeRider.fullName}
                  activeRiderFormId={null}
                  activeRiderOwned={homeOwned}
                  progressionStats={homeStats.layers.progressionStats}
                  currentLoadout={homeLoadout}
                  roster={roster}
                  inventory={inventory}
                  lang={lang}
                  onClose={() => setHomeInventoryOpen(false)}
                  onCommitInventory={handleCommitInventory}
                  onCommitRoster={handleCommitRoster}
                  onNavigateToStage={(stageId) => {
                    if (isStageEnterable(stageId, inventoryRef.current.clearedStageIds ?? [])) {
                      setSelectedStageId(stageId);
                      handleOpenAdventure();
                    }
                  }}
                  onNavigateToDungeon={(dungeonId) => {
                    if (dungeonId) {
                      handleOpenDungeonDetail(dungeonId as ResourceDungeonId);
                    } else {
                      handleOpenDungeons();
                    }
                  }}
                />
              );
            })()}
        </>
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
