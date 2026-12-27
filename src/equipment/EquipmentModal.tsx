/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import type { ReactNode } from 'react';

export interface EquipmentModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  maxWidthClass?: string;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}

/**
 * Shared Dark Premium Pixel RPG angular modal shell reused across
 * Transfer, Sell, Bulk Sell, Expansion, Roll History, Filters, Set Info,
 * and Enhancement modals.
 */
export function EquipmentModal({
  open,
  title,
  subtitle,
  onClose,
  closeDisabled = false,
  maxWidthClass = 'max-w-lg',
  children,
  footer,
  testId,
}: EquipmentModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !closeDisabled) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, closeDisabled]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-3 sm:p-4"
      style={{
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !closeDisabled) {
          onClose();
        }
      }}
    >
      <div
        className={`flex max-h-[92vh] w-full ${maxWidthClass} flex-col border-2 border-[#303642] bg-[#181C24] text-[#E8E9ED] shadow-2xl`}
        style={{
          boxShadow: 'inset 0 0 0 1px rgba(212, 180, 119, 0.22), 0 18px 42px rgba(0, 0, 0, 0.65)',
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#303642] bg-[#12161D] px-4 py-2.5">
          <div className="min-w-0">
            <h2 className="font-pixel truncate text-[11px] tracking-[0.06em] text-[#D4B477] sm:text-xs">
              {title}
            </h2>
            {subtitle && (
              <div className="mt-0.5 truncate text-[10px] text-[#9299A6]">{subtitle}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label="Close"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center border border-[#303642] bg-[#0C0E12] text-[#9299A6] hover:border-[#D4B477] hover:text-[#E8E9ED] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" shapeRendering="crispEdges" aria-hidden="true">
              <rect x="3" y="3" width="2" height="2" fill="currentColor" />
              <rect x="11" y="3" width="2" height="2" fill="currentColor" />
              <rect x="5" y="5" width="2" height="2" fill="currentColor" />
              <rect x="9" y="5" width="2" height="2" fill="currentColor" />
              <rect x="7" y="7" width="2" height="2" fill="currentColor" />
              <rect x="5" y="9" width="2" height="2" fill="currentColor" />
              <rect x="9" y="9" width="2" height="2" fill="currentColor" />
              <rect x="3" y="11" width="2" height="2" fill="currentColor" />
              <rect x="11" y="11" width="2" height="2" fill="currentColor" />
            </svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>

        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#303642] bg-[#12161D] px-4 py-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
