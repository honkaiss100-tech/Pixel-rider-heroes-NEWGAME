/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useMemo } from 'react';
import type { ElementId, RiderAttribute } from './riderDatabase';
import type { OverheadStatusSlotData } from './battleData';
import { AttributeIcon } from './AttributeIcon';
import StatusEffectBar from './StatusEffectBar';

export type PixelHPBarVariant = 'overhead' | 'compact';

export interface PremiumPixelHPBarProps {
  /** Optional raw HP values (if omitted, hpPercentage is used directly). */
  currentHP?: number;
  maxHP?: number;
  /** Pre-clamped demonstration or computed health percentage (0..100). */
  hpPercentage?: number;
  /** Official Phase 03.4.2-C Attribute from battle-entry snapshot (omitted for neutral enemies). */
  attribute?: RiderAttribute | null;
  /** Compatibility alias for `attribute`. */
  element?: ElementId | null;
  /** True for enemy health bars (always crimson red fill when > 0%). */
  isEnemy?: boolean;
  /** Reserved future combat state props (inactive unless explicitly provided). */
  shieldAmount?: number;
  previousHPPercentage?: number | null;
  statusEffects?: readonly OverheadStatusSlotData[];
  /** Visual variant: 'overhead' (with optional element socket) or 'compact' (Battle Control). */
  displayVariant?: PixelHPBarVariant;
  /** Accessible label for screen readers. */
  label?: string;
}

interface HealthFillColors {
  readonly main: string;
  readonly highlight: string;
  readonly shadow: string;
}

/**
 * Approved Design B — Health Fill Color Rules (Phase 04.3.5 threshold update):
 *  - Player > 50%: Green (#35B966)
 *  - Player > 20% and <= 50%: Yellow (#EAB308)
 *  - Player > 0% and <= 20%: Red (#EF4444)
 *  - Enemy > 0%: Crimson Red (#D74444)
 *  - 0%: Empty recessed track (#10151B)
 */
function resolveHealthFillColors(percent: number, isEnemy: boolean): HealthFillColors {
  if (percent <= 0) {
    return { main: 'transparent', highlight: 'transparent', shadow: 'transparent' };
  }
  if (isEnemy) {
    return {
      main: 'var(--color-hp-enemy)',
      highlight: '#F06A6A',
      shadow: '#9E2B2B',
    };
  }
  if (percent > 50) {
    return {
      main: 'var(--color-hp-healthy)',
      highlight: '#68DF93',
      shadow: '#1E7F43',
    };
  }
  if (percent > 20) {
    return {
      main: 'var(--color-hp-warning)',
      highlight: '#FDE047',
      shadow: '#A16207',
    };
  }
  return {
    main: 'var(--color-hp-critical)',
    highlight: '#FCA5A5',
    shadow: '#991B1B',
  };
}

function computeDisplayPercent(
  currentHP?: number,
  maxHP?: number,
  hpPercentage?: number
): number {
  if (typeof hpPercentage === 'number' && Number.isFinite(hpPercentage)) {
    return Math.max(0, Math.min(100, hpPercentage));
  }
  if (
    typeof currentHP === 'number' &&
    typeof maxHP === 'number' &&
    Number.isFinite(currentHP) &&
    Number.isFinite(maxHP) &&
    maxHP > 0
  ) {
    return Math.max(0, Math.min(100, (currentHP / maxHP) * 100));
  }
  return 0;
}

/**
 * Compact dark metallic stepped pixel socket housing the Attribute emblem.
 * Strictly renders nothing when attribute is null/undefined (neutral enemy placeholders).
 */
function PixelAttributeSocket({ attribute }: { attribute: RiderAttribute }) {
  return (
    <span
      className="hp-element-socket"
      data-attribute={attribute}
      data-element={attribute}
      aria-hidden="true"
    >
      <span className="hp-element-socket-inner">
        <AttributeIcon attribute={attribute} size="xs" className="hp-element-glyph" />
      </span>
    </span>
  );
}

/**
 * PHASE 04.1.1 — Premium Metallic Pixel HP Bar (Approved Design B)
 *
 * Mechanical armor-inspired pixel geometry:
 *  - Stepped pixel-art outer outline (#08090D)
 *  - Gunmetal inner structure (#252B34)
 *  - Metallic silver frame (#838B96) & top highlight (#CCD0D6)
 *  - Restrained gold end accents (#D4B477)
 *  - Recessed empty track (#10151B) with continuous layered fill
 *
 * Future shield / damage-trail / status slots are wired architecturally
 * but remain inactive during Phase 04.1.1 (zero animations or timers).
 */
export const PremiumPixelHPBar = memo(function PremiumPixelHPBar({
  currentHP,
  maxHP,
  hpPercentage,
  attribute = null,
  element = null,
  isEnemy = false,
  shieldAmount = 0,
  previousHPPercentage = null,
  statusEffects = [],
  displayVariant = 'overhead',
  label = 'Unit',
}: PremiumPixelHPBarProps) {
  const resolvedAttribute = attribute ?? element;
  const percent = computeDisplayPercent(currentHP, maxHP, hpPercentage);
  const colors = resolveHealthFillColors(percent, isEnemy);

  // Reserved inactive future visual ratios (computed safely, zero animation)
  const shieldRatio =
    typeof shieldAmount === 'number' && shieldAmount > 0 && maxHP && maxHP > 0
      ? Math.max(0, Math.min(100, (shieldAmount / maxHP) * 100))
      : 0;
  const trailPercent =
    typeof previousHPPercentage === 'number' && previousHPPercentage > percent
      ? Math.max(percent, Math.min(100, previousHPPercentage))
      : 0;

  const displayStatuses = useMemo(() => {
    if (shieldAmount > 0) {
      const hasShieldEntry = statusEffects.some(
        (s) => s.category === 'SHIELD' || s.statusId.toUpperCase() === 'SHIELD'
      );
      if (!hasShieldEntry) {
        return [
          {
            statusId: 'SHIELD',
            category: 'SHIELD' as const,
            displayName: 'Shield',
            description: `Absorbs up to ${Math.round(shieldAmount)} incoming damage.`,
            shieldAmount: Math.round(shieldAmount),
            removable: false,
          },
          ...statusEffects,
        ];
      }
    }
    return statusEffects;
  }, [shieldAmount, statusEffects]);

  if (displayVariant === 'compact') {
    return (
      <div
        className="hp-compact-shell"
        role="progressbar"
        aria-label={`${label} HP`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        data-hp-variant="compact"
        data-hp-side={isEnemy ? 'enemy' : 'player'}
      >
        <div className="hp-compact-track">
          {trailPercent > percent && (
            <div
              className="hp-fill-trail"
              style={{ width: `${trailPercent}%` }}
            />
          )}
          {percent > 0 && (
            <div
              className="hp-compact-fill"
              style={{
                width: `${percent}%`,
                backgroundColor: colors.main,
                borderTopColor: colors.highlight,
                borderBottomColor: colors.shadow,
              }}
            />
          )}
          {shieldRatio > 0 && (
            <div
              className="hp-fill-shield"
              style={{ width: `${shieldRatio}%` }}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="hp-overhead-root"
      data-hp-variant="overhead"
      data-hp-side={isEnemy ? 'enemy' : 'player'}
    >
      <div className="hp-overhead-row">
        {resolvedAttribute && <PixelAttributeSocket attribute={resolvedAttribute} />}

        {/* Stepped Metallic Pixel Frame (Approved Design B) */}
        <div
          className="hp-bar-outer"
          role="progressbar"
          aria-label={`${label} HP`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        >
          {/* Restrained gold end accents */}
          <span className="hp-cap-gold hp-cap-left" aria-hidden="true" />
          <span className="hp-cap-gold hp-cap-right" aria-hidden="true" />

          <div className="hp-bar-frame">
            <div className="hp-bar-gunmetal">
              <div className="hp-bar-track">
                {/* Inactive future damage trail slot */}
                {trailPercent > percent && (
                  <div
                    className="hp-fill-trail"
                    style={{ width: `${trailPercent}%` }}
                  />
                )}

                {/* Continuous layered pixel-band health fill */}
                {percent > 0 && (
                  <div
                    className="hp-bar-fill"
                    style={{
                      width: `${percent}%`,
                      backgroundColor: colors.main,
                    }}
                  >
                    <span
                      className="hp-bar-fill-hi"
                      style={{ backgroundColor: colors.highlight }}
                      aria-hidden="true"
                    />
                    <span
                      className="hp-bar-fill-lo"
                      style={{ backgroundColor: colors.shadow }}
                      aria-hidden="true"
                    />
                  </div>
                )}

                {/* Inactive future shield overlay slot */}
                {shieldRatio > 0 && (
                  <div
                    className="hp-fill-shield"
                    style={{ width: `${shieldRatio}%` }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Phase 04.4-D Compact Status Icons below HP Bar */}
      {displayStatuses.length > 0 && (
        <StatusEffectBar statuses={displayStatuses} />
      )}
    </div>
  );
});

export default PremiumPixelHPBar;
