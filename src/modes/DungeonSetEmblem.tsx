/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import type { EquipmentSetId } from '../progression/equipmentDatabase';

const SET_ACCENT_COLOR: Readonly<Record<EquipmentSetId, string>> = Object.freeze({
  assault: '#EF4444',
  precision: '#F97316',
  destruction: '#DC2626',
  guardian: '#D4B477',
  vitality: '#22C55E',
  fortress: '#EAB308',
  velocity: '#38BDF8',
  focus: '#60A5FA',
  resistance: '#818CF8',
  penetration: '#D946EF',
  immortal: '#F43F5E',
  recovery: '#34D399',
});

export function getEquipmentSetAccentColor(setId: EquipmentSetId): string {
  return SET_ACCENT_COLOR[setId] ?? '#D4B477';
}

/**
 * Crisp stepped-pixel SVG emblem for each of the 12 approved Equipment Sets.
 * Lightweight static geometry — zero animation loops, zero external requests.
 */
export const DungeonSetEmblem = memo(function DungeonSetEmblem({
  setId,
  className = 'h-5 w-5',
}: {
  setId: EquipmentSetId;
  className?: string;
}) {
  const accent = getEquipmentSetAccentColor(setId);

  switch (setId) {
    case 'assault':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="1" width="3" height="3" fill="#E8E9ED" />
          <rect x="9" y="3" width="3" height="3" fill={accent} />
          <rect x="7" y="5" width="3" height="3" fill="#E8E9ED" />
          <rect x="5" y="7" width="3" height="3" fill={accent} />
          <rect x="3" y="8" width="5" height="2" fill="#D4B477" />
          <rect x="6" y="10" width="2" height="2" fill="#D4B477" />
          <rect x="2" y="11" width="3" height="3" fill="#76511F" />
        </svg>
      );
    case 'precision':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="4" fill={accent} />
          <rect x="7" y="11" width="2" height="4" fill={accent} />
          <rect x="1" y="7" width="4" height="2" fill={accent} />
          <rect x="11" y="7" width="4" height="2" fill={accent} />
          <rect x="4" y="4" width="8" height="1" fill="#E8E9ED" />
          <rect x="4" y="11" width="8" height="1" fill="#E8E9ED" />
          <rect x="4" y="5" width="1" height="6" fill="#E8E9ED" />
          <rect x="11" y="5" width="1" height="6" fill="#E8E9ED" />
          <rect x="7" y="7" width="2" height="2" fill="#FFF0B2" />
        </svg>
      );
    case 'destruction':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="3" fill="#FFF0B2" />
          <rect x="5" y="3" width="6" height="3" fill={accent} />
          <rect x="3" y="6" width="10" height="4" fill={accent} />
          <rect x="1" y="7" width="2" height="2" fill="#E8E9ED" />
          <rect x="13" y="7" width="2" height="2" fill="#E8E9ED" />
          <rect x="6" y="7" width="4" height="2" fill="#FFF0B2" />
          <rect x="5" y="10" width="6" height="3" fill="#991B1B" />
          <rect x="7" y="13" width="2" height="2" fill={accent} />
        </svg>
      );
    case 'guardian':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="10" height="2" fill={accent} />
          <rect x="2" y="4" width="12" height="5" fill="#9299A6" />
          <rect x="4" y="4" width="8" height="5" fill={accent} />
          <rect x="7" y="4" width="2" height="9" fill="#FFF0B2" />
          <rect x="3" y="9" width="10" height="2" fill="#647084" />
          <rect x="5" y="11" width="6" height="2" fill={accent} />
          <rect x="7" y="13" width="2" height="2" fill="#76511F" />
        </svg>
      );
    case 'vitality':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="3" width="4" height="3" fill={accent} />
          <rect x="9" y="3" width="4" height="3" fill={accent} />
          <rect x="2" y="5" width="12" height="4" fill={accent} />
          <rect x="4" y="4" width="2" height="2" fill="#BBF7D0" />
          <rect x="4" y="9" width="8" height="2" fill="#15803D" />
          <rect x="6" y="11" width="4" height="2" fill="#15803D" />
          <rect x="7" y="13" width="2" height="2" fill="#14532D" />
        </svg>
      );
    case 'fortress':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="3" height="3" fill={accent} />
          <rect x="6" y="2" width="4" height="3" fill={accent} />
          <rect x="11" y="2" width="3" height="3" fill={accent} />
          <rect x="2" y="5" width="12" height="9" fill="#647084" />
          <rect x="3" y="6" width="10" height="7" fill="#303642" />
          <rect x="6" y="8" width="4" height="6" fill="#0C0E12" />
          <rect x="4" y="5" width="8" height="1" fill={accent} />
        </svg>
      );
    case 'velocity':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="8" y="1" width="4" height="3" fill={accent} />
          <rect x="5" y="4" width="6" height="3" fill="#E8E9ED" />
          <rect x="3" y="7" width="10" height="2" fill={accent} />
          <rect x="6" y="9" width="5" height="3" fill={accent} />
          <rect x="4" y="12" width="4" height="3" fill="#0284C7" />
        </svg>
      );
    case 'focus':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="7" width="12" height="2" fill={accent} />
          <rect x="4" y="5" width="8" height="6" fill="#1E3A8A" />
          <rect x="5" y="6" width="6" height="4" fill={accent} />
          <rect x="7" y="7" width="2" height="2" fill="#E8E9ED" />
          <rect x="6" y="2" width="4" height="1" fill={accent} />
          <rect x="6" y="13" width="4" height="1" fill={accent} />
        </svg>
      );
    case 'resistance':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="5" y="1" width="6" height="2" fill={accent} />
          <rect x="2" y="4" width="12" height="2" fill={accent} />
          <rect x="3" y="6" width="10" height="4" fill="#312E81" />
          <rect x="5" y="7" width="6" height="2" fill={accent} />
          <rect x="4" y="10" width="8" height="2" fill={accent} />
          <rect x="6" y="12" width="4" height="2" fill="#4338CA" />
        </svg>
      );
    case 'penetration':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="14" fill="#E8E9ED" />
          <rect x="5" y="3" width="6" height="2" fill={accent} />
          <rect x="3" y="6" width="10" height="2" fill={accent} />
          <rect x="2" y="8" width="12" height="1" fill="#F5D0FE" />
          <rect x="5" y="10" width="6" height="2" fill="#86198F" />
          <rect x="6" y="12" width="4" height="2" fill={accent} />
        </svg>
      );
    case 'immortal':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="5" width="5" height="6" fill={accent} />
          <rect x="9" y="5" width="5" height="6" fill={accent} />
          <rect x="3" y="6" width="3" height="4" fill="#0C0E12" />
          <rect x="10" y="6" width="3" height="4" fill="#0C0E12" />
          <rect x="6" y="6" width="4" height="4" fill="#FECDD3" />
          <rect x="7" y="7" width="2" height="2" fill={accent} />
        </svg>
      );
    case 'recovery':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="2" width="4" height="12" fill={accent} />
          <rect x="2" y="6" width="12" height="4" fill={accent} />
          <rect x="7" y="3" width="2" height="10" fill="#A7F3D0" />
          <rect x="3" y="7" width="10" height="2" fill="#A7F3D0" />
        </svg>
      );
  }
});

/** Stepped-pixel Enhancement Stone fallback glyph (only used if PNG is missing). */
export const EnhancementStoneGlyph = memo(function EnhancementStoneGlyph({
  tier,
  className = 'h-5 w-5',
}: {
  tier: 'basic' | 'advanced' | 'master';
  className?: string;
}) {
  const palette =
    tier === 'basic'
      ? { body: '#60A5FA', edge: '#1E3A8A', shine: '#DBEAFE' }
      : tier === 'advanced'
        ? { body: '#A855F7', edge: '#581C87', shine: '#F3E8FF' }
        : { body: '#F59E0B', edge: '#78350F', shine: '#FEF3C7' };

  return (
    <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
      <rect x="6" y="1" width="4" height="2" fill={palette.shine} />
      <rect x="4" y="3" width="8" height="3" fill={palette.body} />
      <rect x="2" y="6" width="12" height="4" fill={palette.body} />
      <rect x="4" y="10" width="8" height="3" fill={palette.edge} />
      <rect x="6" y="13" width="4" height="2" fill={palette.edge} />
      <rect x="5" y="4" width="2" height="5" fill={palette.shine} />
      {tier === 'master' && (
        <>
          <rect x="1" y="7" width="1" height="2" fill={palette.shine} />
          <rect x="14" y="7" width="1" height="2" fill={palette.shine} />
        </>
      )}
    </svg>
  );
});
