/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.4 Action Value & Action Order View Model
 *
 * Pure, read-only presentation utilities derived from authoritative CombatSession:
 *  - ACTION_VALUE_SCALE = 10000 (reuses COMBAT_TIMING_CONFIG.actionIntervalConstant)
 *  - Integer Action Value display ONLY (never drives combat timing, ties, or targeting)
 *  - Strictly reuses existing `selectActionOrderEntries` scheduler ordering
 *  - One card per living Combat Unit (max 6: 3 player + 3 enemy)
 *  - Supports Non-Chibi Full Art face crop metadata & neutral enemy silhouettes
 */

import { FULL_ART_PORTRAIT_FOCUS } from '../battleData';
import {
  COMBAT_TIMING_CONFIG,
  getCombatUnitById,
  isUnitEligibleForAction,
} from '../combatState';
import type { CombatSession, CombatSide } from '../combatState';
import { resolveMonsterAssetEntry } from '../monsterDatabase';
import { selectActionOrderEntries } from './simulation/combatSimulation';

// =============================================================================
// CENTRALIZED ACTION ORDER UI & DISPLAY CONSTANTS
// =============================================================================

/** Display scaling constant for integer Action Value representation. */
export const ACTION_VALUE_SCALE = 10000;

/** Approved Phase 04.3.4 presentation configuration. */
export const ACTION_ORDER_UI_CONFIG = {
  maxCards: 6,
  maxPerSide: 3,
  reorderTransitionMs: 180,
  defeatFadeMs: 160,
  floatingPointEpsilon: 1e-9,
  cardAspectMin: 1.7,
  cardAspectMax: 1.9,
} as const;

// =============================================================================
// TYPES
// =============================================================================

export interface ActionPortraitSheetCrop {
  readonly columns: number;
  readonly rows: number;
  /** 1-based pose index inside the sprite sheet (neutral idle Pose 1). */
  readonly frameIndex: number;
}

export interface ActionPortraitReference {
  readonly assetId: string;
  /** Horizontal crop percentage (0..100). */
  readonly cropX?: number;
  /** Vertical crop percentage (0..100). */
  readonly cropY?: number;
  /** Optional non-destructive zoom scale factor. */
  readonly cropScale?: number;
  /** When set, assetId is a 4×4 sprite sheet and only this single frame cell is cropped for portrait display. */
  readonly sheetCrop?: ActionPortraitSheetCrop;
}

export interface ActionOrderViewEntry {
  readonly battleUnitId: string;
  readonly riderId: string;
  readonly formId?: string;
  readonly displayName: string;
  readonly side: CombatSide;
  readonly slotId: string;
  readonly portraitAsset: string | null;
  readonly portraitRef: ActionPortraitReference | null;
  readonly silhouetteVariant?: 'front' | 'upper' | 'lower';
  readonly accentColor: string | null;
  readonly effectiveSPD: number;
  readonly remainingActionTimeMs: number;
  readonly displayedActionValue: number;
  readonly actionState: 'waiting' | 'ready' | 'executing';
  readonly isCurrentActor: boolean;
  readonly readyAtMs: number | null;
  readonly orderIndex: number;
}

// =============================================================================
// ACTION VALUE CONVERSION (DISPLAY ONLY — NEVER AFFECTS COMBAT ENGINE)
// =============================================================================

/**
 * Floating-point-safe integer ceiling so mathematically integral values
 * (e.g., 100.00000000000001) never erroneously jump to 101.
 * Clamps negative / NaN / Infinity safely to 0.
 */
export function safeCeilActionValue(rawValue: number): number {
  if (!Number.isFinite(rawValue) || rawValue <= ACTION_ORDER_UI_CONFIG.floatingPointEpsilon) {
    return 0;
  }
  return Math.max(0, Math.ceil(rawValue - ACTION_ORDER_UI_CONFIG.floatingPointEpsilon));
}

/**
 * Initial Action Value for a given Effective SPD:
 *   initialAV = ceil(ACTION_VALUE_SCALE / effectiveSPD)
 *
 * Examples: SPD 50 -> 200, 75 -> 134, 100 -> 100, 125 -> 80, 150 -> 67, 175 -> 58, 200 -> 50.
 */
export function calculateInitialActionValue(effectiveSPD: number): number {
  if (!Number.isFinite(effectiveSPD) || effectiveSPD <= 0) {
    return 0;
  }
  return safeCeilActionValue(ACTION_VALUE_SCALE / effectiveSPD);
}

/**
 * Remaining integer Action Value converted from authoritative remaining time in ms:
 *   remainingAV = ceil((remainingSeconds * ACTION_VALUE_SCALE) / ACTION_INTERVAL_CONSTANT)
 *
 * Always reuses `COMBAT_TIMING_CONFIG.actionIntervalConstant` (= 300).
 * Never affected by battleSpeed (x1 / x2) because remainingActionTimeMs is simulation time.
 */
export function calculateRemainingActionValue(remainingActionTimeMs: number): number {
  if (!Number.isFinite(remainingActionTimeMs) || remainingActionTimeMs <= 0) {
    return 0;
  }
  const remainingSeconds = remainingActionTimeMs / 1000;
  const rawAv =
    (remainingSeconds * ACTION_VALUE_SCALE) / COMBAT_TIMING_CONFIG.actionIntervalConstant;
  return safeCeilActionValue(rawAv);
}

// =============================================================================
// PORTRAIT CROP METADATA HELPER (REUSES FULL_ART_PORTRAIT_FOCUS)
// =============================================================================

function parseObjectPosition(focus: string): { cropX: number; cropY: number } {
  const parts = focus.trim().split(/\s+/);
  const parsePct = (token: string | undefined, fallback: number): number => {
    if (!token) return fallback;
    const n = Number.parseFloat(token.replace('%', ''));
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fallback;
  };
  return {
    cropX: parsePct(parts[0], 50),
    cropY: parsePct(parts[1], 6),
  };
}

const portraitRefCache = new Map<string, ActionPortraitReference | null>();

/**
 * Resolves portrait metadata for Action Order cards.
 * - Player Riders: prefers Non-Chibi Full Art face/helmet crop.
 * - Enemy Monsters: prefers dedicated approved portrait PNG (Bat Monster, Spider Boss);
 *   otherwise derives a controlled Pose 1 upper-body/face crop from the authoritative
 *   4×4 monster sprite sheet registry (never displays the whole sheet, never uses generic dummy).
 */
export function resolveActionPortraitReference(params: {
  riderId: string;
  side: CombatSide;
  fullArtAsset: string | null;
  portraitAsset: string | null;
  battleSpriteAsset?: string | null;
}): ActionPortraitReference | null {
  const cacheKey = `${params.side}|${params.riderId}|${params.portraitAsset ?? ''}|${params.fullArtAsset ?? ''}|${params.battleSpriteAsset ?? ''}`;
  if (portraitRefCache.has(cacheKey)) {
    return portraitRefCache.get(cacheKey) ?? null;
  }

  let ref: ActionPortraitReference | null = null;
  if (params.side === 'player') {
    const src = params.fullArtAsset ?? params.portraitAsset;
    if (src) {
      const focus = FULL_ART_PORTRAIT_FOCUS[params.riderId] ?? '50% 6%';
      const { cropX, cropY } = parseObjectPosition(focus);
      ref = {
        assetId: src,
        cropX,
        cropY,
        cropScale: 1.08,
      };
    }
  } else {
    const monsterEntry = resolveMonsterAssetEntry(params.riderId, params.battleSpriteAsset);
    const dedicatedPortrait =
      params.portraitAsset ?? monsterEntry?.portraitAsset ?? params.fullArtAsset ?? null;
    if (dedicatedPortrait) {
      const focus = FULL_ART_PORTRAIT_FOCUS[params.riderId] ?? '50% 18%';
      const { cropX, cropY } = parseObjectPosition(focus);
      ref = {
        assetId: dedicatedPortrait,
        cropX,
        cropY,
        cropScale: 1.08,
      };
    } else if (monsterEntry?.spriteSheetAsset) {
      const crop = monsterEntry.portraitCrop;
      ref = {
        assetId: monsterEntry.spriteSheetAsset,
        cropX: crop.cropX,
        cropY: crop.cropY,
        cropScale: crop.cropScale,
        sheetCrop: {
          columns: crop.columns,
          rows: crop.rows,
          frameIndex: crop.frameIndex,
        },
      };
    }
  }

  portraitRefCache.set(cacheKey, ref);
  return ref;
}

// =============================================================================
// READ-ONLY ACTION ORDER VIEW MODEL SELECTOR
// =============================================================================

/**
 * Derives the display-only Action Order list directly from authoritative CombatSession.
 *  - Excludes defeated units, empty slots, and invalid/error/disposed sessions.
 *  - Never mutates CombatSession or re-sorts by rounded displayedActionValue.
 *  - Strictly preserves existing Action Scheduler order via `selectActionOrderEntries`.
 *  - Clears `isCurrentActor` (NOW) on finished/disposed terminal states.
 */
export function selectActionOrderViewModel(session: CombatSession): ActionOrderViewEntry[] {
  if (
    !session ||
    session.status === 'ERROR' ||
    session.phase === 'initializing' ||
    session.phase === 'disposed'
  ) {
    return [];
  }

  const isTerminal = session.phase === 'finished' || session.battleOutcome !== null;
  const isOpening = session.phase === 'opening';

  // Reuse the authoritative scheduler-ordered selector directly (max 6 living units)
  const rawEntries = selectActionOrderEntries(session).slice(
    0,
    ACTION_ORDER_UI_CONFIG.maxCards
  );

  const result: ActionOrderViewEntry[] = [];

  for (const entry of rawEntries) {
    const unit = getCombatUnitById(session, entry.battleUnitId);
    if (!unit || !isUnitEligibleForAction(unit)) continue;

    // During OPENING hold, always display frozen full initial Action Value
    const effectiveRemainingMs = isOpening
      ? unit.actionTiming.actionIntervalMs
      : Math.max(0, entry.remainingWaitMs);

    const isCurrentActor = !isTerminal && !isOpening && entry.isExecuting;

    const actionState: ActionOrderViewEntry['actionState'] = isCurrentActor
      ? 'executing'
      : isOpening
        ? 'waiting'
        : entry.actionState === 'ready'
          ? 'ready'
          : 'waiting';

    const displayedActionValue = isCurrentActor
      ? 0
      : actionState === 'ready'
        ? 0
        : isOpening
          ? calculateInitialActionValue(unit.effectiveStats.speed)
          : calculateRemainingActionValue(effectiveRemainingMs);

    const portraitRef = resolveActionPortraitReference({
      riderId: unit.riderId,
      side: unit.side,
      fullArtAsset: unit.assets.fullArt,
      portraitAsset: unit.assets.portrait,
      battleSpriteAsset: unit.assets.battleSprite ?? null,
    });

    result.push({
      battleUnitId: unit.battleUnitId,
      riderId: unit.riderId,
      formId: unit.formId ?? undefined,
      displayName: unit.displayName,
      side: unit.side,
      slotId: unit.slotId,
      portraitAsset: portraitRef?.assetId ?? null,
      portraitRef,
      silhouetteVariant: unit.assets.silhouetteVariant,
      accentColor: unit.assets.accentColor ?? null,
      effectiveSPD: unit.effectiveStats.speed,
      remainingActionTimeMs: effectiveRemainingMs,
      displayedActionValue,
      actionState,
      isCurrentActor,
      readyAtMs: isOpening ? null : entry.readySinceMs,
      orderIndex: result.length,
    });
  }

  return result;
}
