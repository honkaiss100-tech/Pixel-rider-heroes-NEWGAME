/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.4 HSR-Inspired Dynamic Action Order UI
 *
 * Approved design specification:
 *  - Layout B: Compact Horizontal Card
 *  - Action Value B: Integer Action Value (display only)
 *  - Future Preview A: One Card Per Living Combat Unit (max 6)
 *  - Reordering Animation B: Smooth 180ms transform-based (retargatable, reduced-motion safe)
 *  - Card Interaction A: Display Only (non-interactive, no manual targeting)
 *  - Progress Indicator A: Number Only (no progress bars / circular gauges)
 *  - Position: Left side of Battlefield (below Stage HUD, above Auto/Speed)
 *  - Portrait: Non-Chibi Full Art Face Crop (neutral dark Rider silhouette for enemies)
 *  - Rarity Frame: Disabled
 *
 * Subscribes directly to CombatSimulationDriver ticks so the Battlefield itself
 * NEVER rerenders continuously during idle waiting ticks.
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { BATTLE_LAYER_Z_INDEX } from './battleData';
import type { CombatSession } from './combatState';
import type { CombatSimulationDriver } from './combat/simulation';
import {
  ACTION_ORDER_UI_CONFIG,
  selectActionOrderViewModel,
} from './combat/actionOrder';
import type { ActionOrderViewEntry } from './combat/actionOrder';

export interface ActionOrderPanelProps {
  session: CombatSession;
  driver: CombatSimulationDriver | null;
}

interface CardMetrics {
  readonly width: number;
  readonly height: number;
  readonly gap: number;
}

function readCardMetrics(): CardMetrics {
  if (typeof window === 'undefined') {
    return { width: 96, height: 52, gap: 5 };
  }
  const h = window.innerHeight;
  const w = window.innerWidth;
  if (h <= 460 || w <= 900) {
    // Compact short landscape phone (e.g. 844×390) — ratio ~1.84:1
    return { width: 68, height: 37, gap: 3 };
  }
  if (h <= 620) {
    // Medium landscape tablet
    return { width: 82, height: 44, gap: 4 };
  }
  // Standard desktop / iPad landscape (1180×820, 1366×768, 1920×1080) — ratio ~1.85:1
  return { width: 96, height: 52, gap: 5 };
}

function checkPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Neutral dark Rider silhouette placeholder strictly for enemy units lacking
 * a dedicated Villain Kamen Rider portrait asset (never substitutes playable Riders).
 */
const EnemyPortraitSilhouette = memo(function EnemyPortraitSilhouette({
  accentColor,
}: {
  accentColor: string | null;
}) {
  const visorColor = accentColor ?? '#EF4444';
  return (
    <svg
      viewBox="0 0 64 36"
      className="h-full w-full"
      aria-hidden="true"
      shapeRendering="crispEdges"
    >
      <rect width="64" height="36" fill="#0E1117" />
      <rect x="0" y="28" width="64" height="8" fill="#141821" />
      {/* Helmet silhouette */}
      <polygon points="18,36 20,16 26,8 38,8 44,16 46,36" fill="#1B1F29" />
      <polygon points="22,36 23,18 28,11 36,11 41,18 42,36" fill="#12151C" />
      {/* Subtle Villain antenna crest */}
      <rect x="31" y="2" width="2" height="7" fill="#2A303E" />
      <polygon points="25,4 30,9 28,10" fill="#2A303E" />
      <polygon points="39,4 34,9 36,10" fill="#2A303E" />
      {/* Neutral compound visor */}
      <polygon points="23,18 30,20 29,24 23,22" fill={visorColor} fillOpacity="0.82" />
      <polygon points="41,18 34,20 35,24 41,22" fill={visorColor} fillOpacity="0.82" />
      {/* Subtle jaw vent */}
      <rect x="29" y="27" width="6" height="2" fill="#262C38" />
    </svg>
  );
});

interface ActionOrderCardProps {
  entry: ActionOrderViewEntry;
  metrics: CardMetrics;
  reducedMotion: boolean;
  isPaused: boolean;
}

const ActionOrderCard = memo(function ActionOrderCard({
  entry,
  metrics,
  reducedMotion,
  isPaused,
}: ActionOrderCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [entry.portraitAsset]);

  const yOffset = entry.orderIndex * (metrics.height + metrics.gap);
  const disableTransition = reducedMotion || isPaused;

  const portraitStyle = entry.portraitRef
    ? {
        objectPosition: `${entry.portraitRef.cropX ?? 50}% ${entry.portraitRef.cropY ?? 6}%`,
        transform: `scale(${entry.portraitRef.cropScale ?? 1.08})`,
      }
    : undefined;

  const avLabel = entry.isCurrentActor ? 'NOW' : String(entry.displayedActionValue);
  const sideLabel = entry.side === 'player' ? 'Player unit' : 'Enemy unit';
  const ariaText = `${sideLabel} ${entry.displayName}, ${
    entry.isCurrentActor
      ? 'acting now'
      : `Action Value ${entry.displayedActionValue}`
  }`;

  return (
    <li
      className={`action-order-card ${
        entry.side === 'player' ? 'is-player' : 'is-enemy'
      } ${entry.isCurrentActor ? 'is-current-actor' : ''} ${
        entry.actionState === 'ready' ? 'is-ready-hold' : ''
      }`}
      style={{
        width: `${metrics.width}px`,
        height: `${metrics.height}px`,
        transform: `translate3d(0, ${yOffset}px, 0)`,
        transition: disableTransition
          ? 'none'
          : `transform ${ACTION_ORDER_UI_CONFIG.reorderTransitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${ACTION_ORDER_UI_CONFIG.defeatFadeMs}ms ease-out`,
      }}
      data-battle-unit-id={entry.battleUnitId}
      data-side={entry.side}
      data-action-state={entry.actionState}
      data-order-index={entry.orderIndex}
      aria-label={ariaText}
    >
      {/* Thin persistent side indicator (#60B5E5 Player / #EF4444 Enemy) */}
      <span className="action-order-side-bar" aria-hidden="true" />

      {/* Non-Chibi Full Art face crop, dedicated monster portrait, or controlled Pose 1 monster sheet crop */}
      <div className="action-order-portrait-wrap">
        {entry.portraitAsset && !imgFailed ? (
          entry.portraitRef?.sheetCrop ? (
            (() => {
              const sc = entry.portraitRef.sheetCrop;
              const idx = Math.max(1, Math.min(sc.columns * sc.rows, sc.frameIndex)) - 1;
              const col = idx % sc.columns;
              const row = Math.floor(idx / sc.columns);
              const focusX = entry.portraitRef.cropX ?? 50;
              const focusY = entry.portraitRef.cropY ?? 36;
              const zoom = entry.portraitRef.cropScale ?? 2.0;
              const cellW = Math.round(metrics.height * zoom);
              const offsetX = Math.round(metrics.width * 0.5 - (focusX / 100) * cellW);
              const offsetY = Math.round(metrics.height * 0.52 - (focusY / 100) * cellW);
              return (
                <div
                  className="pointer-events-none relative h-full w-full overflow-hidden bg-[#0E1117]"
                  data-portrait-source="sheet_crop"
                  data-portrait-frame={sc.frameIndex}
                >
                  <img
                    src={entry.portraitAsset}
                    alt=""
                    draggable={false}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="pixel-art pointer-events-none absolute top-0 left-0 max-w-none select-none"
                    style={{
                      width: `${cellW * sc.columns}px`,
                      height: `${cellW * sc.rows}px`,
                      transform: `translate3d(${offsetX - col * cellW}px, ${offsetY - row * cellW}px, 0)`,
                    }}
                  />
                </div>
              );
            })()
          ) : (
            <img
              src={entry.portraitAsset}
              alt=""
              draggable={false}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="action-order-portrait-img pixel-art"
              style={portraitStyle}
            />
          )
        ) : (
          <EnemyPortraitSilhouette accentColor={entry.accentColor} />
        )}
        <div className="action-order-portrait-scrim" aria-hidden="true" />
      </div>

      {/* Bottom-right integer Action Value or NOW (Number Only — no bars/badges) */}
      <span
        className={`action-order-av ${
          entry.isCurrentActor
            ? 'is-now'
            : entry.actionState === 'ready'
              ? 'is-ready'
              : ''
        }`}
      >
        {avLabel}
      </span>
    </li>
  );
});

export const ActionOrderPanel = memo(function ActionOrderPanel({
  session,
  driver,
}: ActionOrderPanelProps) {
  const [liveSession, setLiveSession] = useState<CombatSession>(session);
  const [metrics, setMetrics] = useState<CardMetrics>(readCardMetrics);
  const [reducedMotion, setReducedMotion] = useState<boolean>(checkPrefersReducedMotion);
  const activeDriverRef = useRef<CombatSimulationDriver | null>(driver);

  useEffect(() => {
    setLiveSession(session);
  }, [session]);

  useEffect(() => {
    activeDriverRef.current = driver;
    if (!driver) return;
    setLiveSession(driver.getSession());
    // Subscribe cleanly and unsubscribe immediately on unmount / session disposal
    const unsubscribe = driver.subscribe((nextSession) => {
      if (activeDriverRef.current !== driver) return;
      if (nextSession.phase === 'disposed') {
        setLiveSession(nextSession);
        return;
      }
      setLiveSession(nextSession);
    });
    return () => {
      unsubscribe();
      if (activeDriverRef.current === driver) {
        activeDriverRef.current = null;
      }
    };
  }, [driver]);

  useEffect(() => {
    const handleResize = () => setMetrics(readCardMetrics());
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setReducedMotion(mq.matches);
    handleChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleChange);
      return () => mq.removeEventListener('change', handleChange);
    }
    return undefined;
  }, []);

  const entries = useMemo(
    () => selectActionOrderViewModel(liveSession),
    [liveSession]
  );

  // Do not render on initializing, error, or disposed sessions
  if (entries.length === 0) {
    return null;
  }

  const totalHeight =
    entries.length * metrics.height + Math.max(0, entries.length - 1) * metrics.gap;

  return (
    <aside
      className="action-order-panel"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.floatingHud }}
      aria-label="Action Order"
      data-card-count={entries.length}
      data-paused={liveSession.isPaused ? 'true' : 'false'}
      data-phase={liveSession.phase}
    >
      <ol
        className="action-order-list"
        style={{
          width: `${metrics.width}px`,
          height: `${totalHeight}px`,
        }}
      >
        {entries.map((entry) => (
          <ActionOrderCard
            key={entry.battleUnitId}
            entry={entry}
            metrics={metrics}
            reducedMotion={reducedMotion}
            isPaused={liveSession.isPaused}
          />
        ))}
      </ol>
    </aside>
  );
});

export default ActionOrderPanel;
