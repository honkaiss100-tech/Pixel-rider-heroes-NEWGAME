/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  STARTER_RIDER_ID,
  resolveCanonicalRiderId,
} from './riderDatabase';

export type VisualQuality = 'HIGH' | 'LOW';
export type BackgroundMatchMode = 'AUTO' | 'CUSTOM';
export type AmbientEffectType = 'embers' | 'none';

export type LobbyNavId =
  | 'ADVENTURE'
  | 'GAME_MODES'
  | 'HEROES'
  | 'TEAM'
  | 'SUMMON'
  | 'SHOP'
  | 'CODEX';

export interface RiderLobbyConfig {
  riderId: string;
  riderName: string;
  formName: string;
  eraLabel: string;
  /** Full-bleed 16:9 HD pixel art background asset for the lobby */
  backgroundAsset: string | null;
  /** Transparent Full Art Rider PNG/WebP for HOME and CHARACTER DETAIL screens */
  characterArtwork: string | null;
  /** Native aspect ratio / dimensions for exact aligned overlays */
  artworkWidth: number;
  artworkHeight: number;
  /** Reserved for future COMBAT screen chibi sprites (kept strictly separate) */
  combatSpriteAsset: string | null;
  locationName: string;
  themeColor: string;
  ambientEffect: AmbientEffectType;
  characterPosition: {
    /** Horizontal center anchor as % of viewport width (slightly left of center for CZN menu room) */
    xPercent: number;
    /** Target height as % of viewport height */
    heightPercent: number;
  };
  available: boolean;
}

export interface BackgroundEntry {
  id: string;
  order: number;
  riderId: string;
  riderName: string;
  name: string;
  series: string;
  imageSrc: string | null;
  isTemporaryFallback: boolean;
  available: boolean;
}

export interface HomePreferences {
  quality: VisualQuality;
  matchMode: BackgroundMatchMode;
  selectedRiderId: string;
  selectedBackgroundId: string;
}

export interface PlayerProfile {
  name: string;
  rank: number;
  expPercent: number;
  gold: number;
  gems: number;
}

export const HOME_PREFS_STORAGE_KEY = 'prh_home_prefs_v1';

/** Existing player profile placeholder — no new economy system invented */
export const DEFAULT_PLAYER_PROFILE: PlayerProfile = {
  name: 'RIDER PLAYER',
  rank: 1,
  expPercent: 14,
  gold: 0,
  gems: 0,
};

const KUUGA_DEF = RIDER_BY_ID[STARTER_RIDER_ID];

/**
 * Data-driven Rider Lobby registry derived from centralized RIDER_DATABASE.
 * Phase 02.1 / 03.1 keeps Kamen Rider Kuuga (Mighty Form) in the Burning Church.
 */
export const RIDER_LOBBY_CONFIGS: readonly RiderLobbyConfig[] = [
  {
    riderId: KUUGA_DEF.id,
    riderName: KUUGA_DEF.fullName.toUpperCase(),
    formName: KUUGA_DEF.baseForm,
    eraLabel: `${KUUGA_DEF.era} ERA — ${String(KUUGA_DEF.eraIndex).padStart(2, '0')}`,
    backgroundAsset: KUUGA_DEF.assets.lobbyBackground,
    characterArtwork: KUUGA_DEF.assets.fullArt,
    artworkWidth: KUUGA_DEF.assets.fullArtWidth ?? 690,
    artworkHeight: KUUGA_DEF.assets.fullArtHeight ?? 1118,
    combatSpriteAsset: KUUGA_DEF.assets.battleSprite,
    locationName: KUUGA_DEF.locationName,
    themeColor: '#F97316',
    ambientEffect: 'embers',
    characterPosition: {
      xPercent: 45,
      heightPercent: 90,
    },
    available: true,
  },
];

/**
 * Background metadata registry derived directly from centralized RIDER_DATABASE.
 * Zero duplicated 20-Rider records. Only Kuuga's Burning Church asset is active.
 */
export const BACKGROUND_REGISTRY: readonly BackgroundEntry[] = RIDER_DATABASE.map(
  (rider) => ({
    id: rider.locationId,
    order: rider.eraIndex,
    riderId: rider.id,
    riderName: rider.name,
    name: rider.locationName,
    series: rider.series,
    imageSrc: rider.assets.lobbyBackground,
    isTemporaryFallback: false,
    available: Boolean(rider.assets.lobbyBackground),
  })
);

export const LOBBY_MENU_ITEMS: readonly {
  id: LobbyNavId;
  label: string;
  subtitle: string;
  featured?: boolean;
}[] = [
  { id: 'ADVENTURE', label: 'Adventure', subtitle: 'Story Stages', featured: true },
  { id: 'GAME_MODES', label: 'Game Modes', subtitle: 'Challenges' },
  { id: 'HEROES', label: 'Heroes', subtitle: 'Rider Roster' },
  { id: 'TEAM', label: 'Team', subtitle: 'Formation' },
  { id: 'SUMMON', label: 'Summon', subtitle: 'Recruit' },
  { id: 'SHOP', label: 'Shop', subtitle: 'Exchange' },
  { id: 'CODEX', label: 'Codex', subtitle: 'Archive' },
];

export const DEFAULT_HOME_PREFERENCES: HomePreferences = {
  quality: 'HIGH',
  matchMode: 'AUTO',
  selectedRiderId: STARTER_RIDER_ID,
  selectedBackgroundId: KUUGA_DEF.locationId,
};

export function loadHomePreferences(): HomePreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_HOME_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(HOME_PREFS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_HOME_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<HomePreferences>;
    const migratedRiderId = resolveCanonicalRiderId(parsed.selectedRiderId);
    const riderExists = RIDER_LOBBY_CONFIGS.some(
      (r) => r.riderId === migratedRiderId && r.available
    );
    const bgExists = BACKGROUND_REGISTRY.some(
      (b) => b.id === parsed.selectedBackgroundId && b.available
    );
    return {
      quality: parsed.quality === 'LOW' ? 'LOW' : 'HIGH',
      matchMode: parsed.matchMode === 'CUSTOM' ? 'CUSTOM' : 'AUTO',
      selectedRiderId: riderExists
        ? migratedRiderId
        : DEFAULT_HOME_PREFERENCES.selectedRiderId,
      selectedBackgroundId: bgExists
        ? (parsed.selectedBackgroundId as string)
        : DEFAULT_HOME_PREFERENCES.selectedBackgroundId,
    };
  } catch {
    return DEFAULT_HOME_PREFERENCES;
  }
}

export function saveHomePreferences(prefs: HomePreferences): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(HOME_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or privacy-mode errors safely.
  }
}

export function resolveActiveLobby(riderId: string): RiderLobbyConfig {
  const canonicalId = resolveCanonicalRiderId(riderId);
  return (
    RIDER_LOBBY_CONFIGS.find((r) => r.riderId === canonicalId && r.available) ??
    RIDER_LOBBY_CONFIGS[0]
  );
}

export function resolveActiveBackground(
  prefs: HomePreferences,
  lobby: RiderLobbyConfig
): BackgroundEntry {
  if (prefs.matchMode === 'AUTO') {
    return (
      BACKGROUND_REGISTRY.find(
        (b) => b.riderId === lobby.riderId && b.available
      ) ?? BACKGROUND_REGISTRY[0]
    );
  }
  return (
    BACKGROUND_REGISTRY.find(
      (b) => b.id === prefs.selectedBackgroundId && b.available
    ) ?? BACKGROUND_REGISTRY[0]
  );
}
