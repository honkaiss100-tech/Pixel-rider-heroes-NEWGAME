/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { OverheadStatusSlotData } from './battleData';

const MAX_VISIBLE_STATUS_ICONS = 5;

function StatusGlyph({ status }: { status: OverheadStatusSlotData }) {
  const id = status.statusId.toUpperCase();
  if (status.category === 'SHIELD' || id === 'SHIELD') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <path d="M6 1L10 2.5V6C10 8.5 8 10.3 6 11C4 10.3 2 8.5 2 6V2.5L6 1Z" fill="currentColor" />
      </svg>
    );
  }
  if (id === 'BURN') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <path d="M6 1C6.5 3 8.5 4.2 8.5 6.8C8.5 8.9 7.3 10.5 6 10.5C4.5 10.5 3.2 9.1 3.2 7.2C3.2 5.7 4 4.7 4.8 4C4.8 5 5.3 5.5 5.8 5.2C5.2 3.8 5.3 2.2 6 1Z" fill="currentColor" />
      </svg>
    );
  }
  if (id === 'BLEED' || id === 'BLEEDING' || id === 'POISON') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <path d="M6 1.5C7.6 4.2 9.2 6 9.2 7.8C9.2 9.5 7.8 10.8 6 10.8C4.2 10.8 2.8 9.5 2.8 7.8C2.8 6 4.4 4.2 6 1.5Z" fill="currentColor" />
      </svg>
    );
  }
  if (id === 'SHOCK') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <path d="M7.2 1L3 6.5H5.8L4.8 11L9 5.5H6.2L7.2 1Z" fill="currentColor" />
      </svg>
    );
  }
  if (id === 'STUN' || id === 'FREEZE') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <path d="M6 1.2L7.3 4.4L10.8 4.6L8.1 6.8L9 10.2L6 8.3L3 10.2L3.9 6.8L1.2 4.6L4.7 4.4L6 1.2Z" fill="currentColor" />
      </svg>
    );
  }
  if (id === 'SILENCE') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <line x1="3" y1="9" x2="9" y2="3" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    );
  }
  if (id === 'TAUNT') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <circle cx="6" cy="6" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="6" cy="6" r="1.4" fill="currentColor" />
      </svg>
    );
  }
  if (status.category === 'DEBUFF' || id.includes('DOWN') || id === 'SLOW') {
    return (
      <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
        <path d="M6 10L2 5H4.8V2H7.2V5H10L6 10Z" fill="currentColor" />
      </svg>
    );
  }
  // Beneficial buff default: crisp upward chevron
  return (
    <svg viewBox="0 0 12 12" className="status-icon-svg" aria-hidden="true">
      <path d="M6 2L10 7H7.2V10H4.8V7H2L6 2Z" fill="currentColor" />
    </svg>
  );
}

function formatDurationBadge(status: OverheadStatusSlotData): string | null {
  if (status.category === 'SHIELD' && typeof status.shieldAmount === 'number') {
    return status.shieldAmount > 999 ? `${(status.shieldAmount / 1000).toFixed(1)}k` : String(status.shieldAmount);
  }
  if (status.durationMode === 'ACTIONS' && typeof status.remainingActions === 'number') {
    return `${status.remainingActions}a`;
  }
  if (status.durationMode === 'BATTLE_LONG') {
    return '∞';
  }
  if (typeof status.remainingDurationSeconds === 'number' && Number.isFinite(status.remainingDurationSeconds)) {
    const sec = Math.max(0, status.remainingDurationSeconds);
    return sec >= 10 ? `${Math.round(sec)}` : `${Math.ceil(sec)}`;
  }
  return null;
}

function categoryClass(category: OverheadStatusSlotData['category']): string {
  switch (category) {
    case 'BUFF':
      return 'is-buff';
    case 'DEBUFF':
      return 'is-debuff';
    case 'SHIELD':
      return 'is-shield';
    case 'CONTROL':
      return 'is-control';
  }
}

export interface StatusEffectBarProps {
  statuses: readonly OverheadStatusSlotData[];
}

export const StatusEffectBar = memo(function StatusEffectBar({
  statuses,
}: StatusEffectBarProps) {
  const [selected, setSelected] = useState<OverheadStatusSlotData | null>(null);
  const [showOverflow, setShowOverflow] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearLongPress();
  }, [clearLongPress]);

  // Dismiss popover if user taps outside
  useEffect(() => {
    if (!selected && !showOverflow) return;
    const handleOutside = (evt: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(evt.target as Node)) {
        setSelected(null);
        setShowOverflow(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [selected, showOverflow]);

  if (statuses.length === 0) return null;

  const visible = statuses.slice(0, MAX_VISIBLE_STATUS_ICONS);
  const overflowCount = Math.max(0, statuses.length - MAX_VISIBLE_STATUS_ICONS);

  const handleToggle = (item: OverheadStatusSlotData) => {
    setShowOverflow(false);
    setSelected((prev) =>
      prev && (prev.instanceId ?? prev.statusId) === (item.instanceId ?? item.statusId)
        ? null
        : item
    );
  };

  return (
    <div
      ref={rootRef}
      className="hp-status-row status-effect-bar"
      role="group"
      aria-label="Active status effects"
    >
      {visible.map((item, idx) => {
        const key = item.instanceId ?? `${item.statusId}_${idx}`;
        const durLabel = formatDurationBadge(item);
        const showStacks = typeof item.stacks === 'number' && item.stacks > 1;
        return (
          <button
            key={key}
            type="button"
            className={`status-icon-chip ${categoryClass(item.category)}`}
            title={item.displayName ?? item.statusId}
            aria-label={`${item.displayName ?? item.statusId}${showStacks ? ` x${item.stacks}` : ''}${durLabel ? ` ${durLabel}` : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              handleToggle(item);
            }}
            onPointerDown={() => {
              clearLongPress();
              if (typeof window !== 'undefined') {
                longPressTimerRef.current = window.setTimeout(() => {
                  setShowOverflow(false);
                  setSelected(item);
                }, 420);
              }
            }}
            onPointerUp={clearLongPress}
            onPointerCancel={clearLongPress}
            onPointerLeave={clearLongPress}
          >
            <StatusGlyph status={item} />
            {showStacks && <span className="status-icon-stacks">{item.stacks}</span>}
            {durLabel && <span className="status-icon-duration">{durLabel}</span>}
          </button>
        );
      })}

      {overflowCount > 0 && (
        <button
          type="button"
          className="status-icon-chip is-overflow"
          title={`${overflowCount} more status effects`}
          aria-label={`${overflowCount} more status effects`}
          onClick={(e) => {
            e.stopPropagation();
            setSelected(null);
            setShowOverflow((prev) => !prev);
          }}
        >
          +{overflowCount}
        </button>
      )}

      {selected && (
        <div
          className={`status-detail-popover ${categoryClass(selected.category)}`}
          role="dialog"
          aria-label={`${selected.displayName ?? selected.statusId} details`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="status-detail-head">
            <span className="status-detail-name">
              {selected.displayName ?? selected.statusId}
              {selected.stacks && selected.stacks > 1 ? ` ×${selected.stacks}` : ''}
            </span>
            <span className="status-detail-cat">
              {selected.removable === false ? 'LOCKED' : selected.category}
            </span>
          </div>
          {selected.description && (
            <div className="status-detail-desc">{selected.description}</div>
          )}
          <div className="status-detail-meta">
            {selected.durationMode === 'BATTLE_LONG'
              ? 'Battle-long'
              : selected.durationMode === 'ACTIONS' && typeof selected.remainingActions === 'number'
                ? `${selected.remainingActions} action(s) left`
                : typeof selected.remainingDurationSeconds === 'number'
                  ? `${Math.max(0, selected.remainingDurationSeconds).toFixed(1)}s left`
                  : null}
          </div>
        </div>
      )}

      {showOverflow && overflowCount > 0 && (
        <div
          className="status-detail-popover is-overflow"
          role="dialog"
          aria-label="All status effects"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="status-detail-head">
            <span className="status-detail-name">ALL STATUSES ({statuses.length})</span>
          </div>
          <ul className="status-overflow-list">
            {statuses.map((st, idx) => (
              <li key={st.instanceId ?? `${st.statusId}_ov_${idx}`} className={categoryClass(st.category)}>
                <span>{st.displayName ?? st.statusId}{st.stacks && st.stacks > 1 ? ` ×${st.stacks}` : ''}</span>
                <span className="tabular-nums">{formatDurationBadge(st) ?? '—'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
});

export default StatusEffectBar;
