/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  BATCH_03_SKILL_IDS,
} from './skillDatabase';
import type { SkillType, StatusCategory } from './skillDatabase';

const RELEASED_SKILL_IDS = new Set<string>([
  ...Object.values(BATCH_01_SKILL_IDS).flatMap((bundle) => Object.values(bundle)),
  ...Object.values(BATCH_02_SKILL_IDS).flatMap((bundle) => Object.values(bundle)),
  ...Object.values(BATCH_03_SKILL_IDS).flatMap((bundle) => Object.values(bundle)),
]);

const warnedSkillIconKeys = new Set<string>();

function warnSkillIconAsset(
  skillId: string | null | undefined,
  skillType: SkillType,
  iconAsset: string | null | undefined,
  status: 'Missing' | 'Failed to Load'
): void {
  if (!import.meta.env.DEV) {
    return;
  }
  const key = `${skillId ?? 'unknown'}|${skillType}|${iconAsset ?? 'none'}|${status}`;
  if (warnedSkillIconKeys.has(key)) {
    return;
  }
  warnedSkillIconKeys.add(key);
  console.warn(
    `[Asset Warning]\nSkill ID: ${skillId ?? 'unknown'}\nAsset Type: Skill Icon (${skillType})\nExpected Asset: ${iconAsset ?? 'Unassigned'}\nStatus: ${status}\nFallback: Generic Skill Icon Placeholder`
  );
}

export interface SkillIconProps {
  skillId?: string | null;
  skillType: SkillType;
  iconAsset?: string | null;
  accentColor: string;
  alt: string;
  className?: string;
}

/**
 * Renders the 20 bespoke static crisp-edge pixel-art icons for Heisei Batch 01
 * (Kuuga, Agito, Ryuki, Faiz, Blade). Zero Base64, zero emoji, zero animations.
 */
function renderBatch01Icon(skillId: string, className: string) {
  switch (skillId) {
    // ---- KUUGA ----
    case BATCH_01_SKILL_IDS.kuuga.basicAttack: // Red armored fist
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="4" width="2" height="3" fill="#FCA5A5" />
          <rect x="6" y="3" width="3" height="4" fill="#EF4444" />
          <rect x="9" y="4" width="3" height="3" fill="#DC2626" />
          <rect x="3" y="6" width="10" height="5" fill="#DC2626" />
          <rect x="4" y="7" width="6" height="2" fill="#EF4444" />
          <rect x="5" y="11" width="6" height="2" fill="#D4B477" />
          <rect x="6" y="13" width="4" height="2" fill="#7F1D1D" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.kuuga.activeSkill: // Red impact and flame motif
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="3" fill="#FDE047" />
          <rect x="5" y="3" width="6" height="3" fill="#F97316" />
          <rect x="2" y="5" width="12" height="4" fill="#EF4444" />
          <rect x="4" y="9" width="8" height="3" fill="#DC2626" />
          <rect x="6" y="6" width="4" height="3" fill="#FEF08A" />
          <rect x="1" y="7" width="2" height="2" fill="#FDE047" />
          <rect x="13" y="7" width="2" height="2" fill="#FDE047" />
          <rect x="6" y="12" width="4" height="2" fill="#991B1B" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.kuuga.ultimateSkill: // Rider kick silhouette with golden impact
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="3" height="3" fill="#EF4444" />
          <rect x="4" y="5" width="4" height="3" fill="#DC2626" />
          <rect x="6" y="7" width="4" height="3" fill="#991B1B" />
          <rect x="9" y="9" width="3" height="2" fill="#D4B477" />
          <rect x="11" y="10" width="3" height="3" fill="#FEF08A" />
          <rect x="8" y="12" width="2" height="2" fill="#F97316" />
          <rect x="13" y="8" width="2" height="2" fill="#F59E0B" />
          <rect x="10" y="13" width="5" height="2" fill="#EF4444" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.kuuga.passiveSkill: // Ancient warrior crest
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="2" width="2" height="4" fill="#D4B477" />
          <rect x="10" y="2" width="2" height="4" fill="#D4B477" />
          <rect x="5" y="5" width="6" height="3" fill="#D4B477" />
          <rect x="7" y="4" width="2" height="2" fill="#FEF08A" />
          <rect x="6" y="8" width="4" height="4" fill="#B91C1C" />
          <rect x="7" y="9" width="2" height="2" fill="#FDE047" />
          <rect x="5" y="12" width="6" height="2" fill="#D4B477" />
        </svg>
      );

    // ---- AGITO ----
    case BATCH_01_SKILL_IDS.agito.basicAttack: // Golden armored fist
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="4" width="2" height="3" fill="#FEF08A" />
          <rect x="6" y="3" width="3" height="4" fill="#EAB308" />
          <rect x="9" y="4" width="3" height="3" fill="#CA8A04" />
          <rect x="3" y="6" width="10" height="5" fill="#EAB308" />
          <rect x="4" y="7" width="6" height="2" fill="#FEF08A" />
          <rect x="5" y="11" width="6" height="2" fill="#E8E9ED" />
          <rect x="6" y="13" width="4" height="2" fill="#854D0E" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.agito.activeSkill: // Golden protective shield
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="10" height="2" fill="#FEF08A" />
          <rect x="2" y="4" width="12" height="5" fill="#EAB308" />
          <rect x="3" y="9" width="10" height="2" fill="#CA8A04" />
          <rect x="5" y="11" width="6" height="2" fill="#A16207" />
          <rect x="7" y="13" width="2" height="2" fill="#713F12" />
          <rect x="7" y="4" width="2" height="7" fill="#FEF08A" />
          <rect x="4" y="6" width="8" height="2" fill="#FEF08A" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.agito.ultimateSkill: // Golden Rider Kick & radiant light
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="2" fill="#FEF08A" />
          <rect x="3" y="2" width="3" height="3" fill="#EAB308" />
          <rect x="5" y="5" width="4" height="3" fill="#CA8A04" />
          <rect x="7" y="7" width="4" height="3" fill="#FEF08A" />
          <rect x="10" y="9" width="4" height="3" fill="#EAB308" />
          <rect x="2" y="9" width="3" height="1" fill="#FEF08A" />
          <rect x="12" y="4" width="2" height="2" fill="#FEF08A" />
          <rect x="7" y="12" width="7" height="2" fill="#FFFBEB" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.agito.passiveSkill: // Agito crest with luminous energy
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="2" height="5" fill="#FEF08A" />
          <rect x="12" y="2" width="2" height="5" fill="#FEF08A" />
          <rect x="4" y="5" width="2" height="3" fill="#EAB308" />
          <rect x="10" y="5" width="2" height="3" fill="#EAB308" />
          <rect x="6" y="4" width="4" height="8" fill="#EAB308" />
          <rect x="7" y="5" width="2" height="5" fill="#FFFBEB" />
          <rect x="5" y="12" width="6" height="2" fill="#CA8A04" />
        </svg>
      );

    // ---- RYUKI ----
    case BATCH_01_SKILL_IDS.ryuki.basicAttack: // Crimson dragon sword
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="2" width="3" height="2" fill="#FCA5A5" />
          <rect x="9" y="4" width="3" height="2" fill="#EF4444" />
          <rect x="7" y="6" width="3" height="2" fill="#DC2626" />
          <rect x="5" y="8" width="3" height="2" fill="#B91C1C" />
          <rect x="3" y="9" width="4" height="2" fill="#9299A6" />
          <rect x="2" y="11" width="3" height="3" fill="#7F1D1D" />
          <rect x="6" y="11" width="2" height="2" fill="#D4B477" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.ryuki.activeSkill: // Red dragon and flames
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="3" width="5" height="3" fill="#EF4444" />
          <rect x="3" y="2" width="2" height="1" fill="#D4B477" />
          <rect x="5" y="4" width="2" height="1" fill="#FEF08A" />
          <rect x="4" y="6" width="5" height="2" fill="#B91C1C" />
          <rect x="8" y="6" width="4" height="3" fill="#F97316" />
          <rect x="10" y="5" width="4" height="2" fill="#FDE047" />
          <rect x="10" y="9" width="4" height="3" fill="#EF4444" />
          <rect x="3" y="11" width="6" height="2" fill="#F97316" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.ryuki.ultimateSkill: // Dragon-assisted Rider Kick
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="2" width="6" height="3" fill="#DC2626" />
          <rect x="3" y="5" width="5" height="2" fill="#EF4444" />
          <rect x="5" y="7" width="5" height="3" fill="#F97316" />
          <rect x="9" y="9" width="5" height="3" fill="#FEF08A" />
          <rect x="7" y="11" width="3" height="2" fill="#EF4444" />
          <rect x="11" y="7" width="3" height="2" fill="#F97316" />
          <rect x="11" y="12" width="4" height="2" fill="#B91C1C" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.ryuki.passiveSkill: // Crimson dragon emblem
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="10" height="2" fill="#DC2626" />
          <rect x="2" y="4" width="12" height="8" fill="#7F1D1D" />
          <rect x="4" y="4" width="8" height="2" fill="#EF4444" />
          <rect x="5" y="6" width="2" height="2" fill="#FEF08A" />
          <rect x="9" y="6" width="2" height="2" fill="#FEF08A" />
          <rect x="6" y="8" width="4" height="2" fill="#EF4444" />
          <rect x="4" y="12" width="8" height="2" fill="#D4B477" />
        </svg>
      );

    // ---- FAIZ ----
    case BATCH_01_SKILL_IDS.faiz.basicAttack: // Photon blade
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="1" width="3" height="3" fill="#F4F7FF" />
          <rect x="9" y="3" width="3" height="3" fill="#EF4444" />
          <rect x="7" y="5" width="3" height="3" fill="#FCA5A5" />
          <rect x="5" y="7" width="3" height="3" fill="#EF4444" />
          <rect x="3" y="9" width="4" height="3" fill="#303642" />
          <rect x="2" y="12" width="3" height="2" fill="#9299A6" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.faiz.activeSkill: // Red photon slash
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="11" width="3" height="2" fill="#991B1B" />
          <rect x="4" y="9" width="4" height="2" fill="#EF4444" />
          <rect x="6" y="7" width="5" height="2" fill="#FCA5A5" />
          <rect x="8" y="4" width="5" height="3" fill="#EF4444" />
          <rect x="11" y="2" width="3" height="2" fill="#F4F7FF" />
          <rect x="3" y="4" width="3" height="1" fill="#EF4444" />
          <rect x="10" y="11" width="4" height="1" fill="#22C55E" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.faiz.ultimateSkill: // Crimson targeting cone & Rider Kick
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="12" height="1" fill="#EF4444" />
          <rect x="3" y="3" width="1" height="4" fill="#EF4444" />
          <rect x="12" y="3" width="1" height="4" fill="#EF4444" />
          <rect x="5" y="7" width="6" height="2" fill="#FCA5A5" />
          <rect x="6" y="9" width="4" height="2" fill="#EF4444" />
          <rect x="7" y="11" width="2" height="3" fill="#DC2626" />
          <rect x="5" y="4" width="6" height="2" fill="#B91C1C" />
          <rect x="7" y="5" width="2" height="1" fill="#FEF08A" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.faiz.passiveSkill: // Red photon circuitry
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="12" height="12" fill="#181C24" />
          <rect x="3" y="4" width="10" height="2" fill="#EF4444" />
          <rect x="7" y="4" width="2" height="8" fill="#EF4444" />
          <rect x="3" y="10" width="10" height="2" fill="#DC2626" />
          <rect x="5" y="7" width="6" height="2" fill="#FCA5A5" />
          <rect x="2" y="2" width="2" height="2" fill="#22C55E" />
          <rect x="12" y="12" width="2" height="2" fill="#22C55E" />
        </svg>
      );

    // ---- BLADE ----
    case BATCH_01_SKILL_IDS.blade.basicAttack: // Blue armored sword
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="2" width="3" height="2" fill="#E8E9ED" />
          <rect x="9" y="4" width="3" height="2" fill="#93C5FD" />
          <rect x="7" y="6" width="3" height="2" fill="#3B82F6" />
          <rect x="5" y="8" width="3" height="2" fill="#2563EB" />
          <rect x="3" y="9" width="4" height="2" fill="#D4B477" />
          <rect x="2" y="11" width="3" height="3" fill="#1E3A8A" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.blade.activeSkill: // Electrified sword slash
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="10" y="1" width="3" height="2" fill="#FEF08A" />
          <rect x="8" y="3" width="3" height="2" fill="#38BDF8" />
          <rect x="6" y="5" width="3" height="2" fill="#3B82F6" />
          <rect x="4" y="7" width="3" height="2" fill="#1D4ED8" />
          <rect x="2" y="9" width="4" height="2" fill="#D4B477" />
          <rect x="3" y="2" width="2" height="3" fill="#FDE047" />
          <rect x="11" y="7" width="2" height="3" fill="#FDE047" />
          <rect x="9" y="10" width="4" height="2" fill="#38BDF8" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.blade.ultimateSkill: // Lightning Rider Kick
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="3" height="3" fill="#3B82F6" />
          <rect x="5" y="5" width="4" height="3" fill="#2563EB" />
          <rect x="7" y="7" width="4" height="3" fill="#38BDF8" />
          <rect x="10" y="9" width="4" height="3" fill="#FEF08A" />
          <rect x="9" y="2" width="2" height="4" fill="#FDE047" />
          <rect x="2" y="8" width="4" height="2" fill="#FDE047" />
          <rect x="6" y="12" width="7" height="2" fill="#93C5FD" />
        </svg>
      );
    case BATCH_01_SKILL_IDS.blade.passiveSkill: // Stacked Rouse Card motif
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="3" width="7" height="10" fill="#1E3A8A" />
          <rect x="4" y="2" width="7" height="10" fill="#2563EB" />
          <rect x="6" y="4" width="8" height="10" fill="#3B82F6" />
          <rect x="7" y="5" width="6" height="8" fill="#0C0E12" />
          <rect x="9" y="6" width="2" height="6" fill="#D4B477" />
          <rect x="8" y="8" width="4" height="2" fill="#FDE047" />
        </svg>
      );
    default:
      return null;
  }
}

/**
 * Shared static HD pixel-art skill icon.
 * Uses bespoke crisp-edge icons for Batch 01 skills and neutral category
 * placeholders for future Riders. Zero emoji, zero Base64, zero animations.
 */
export function SkillIcon({
  skillId,
  skillType,
  iconAsset,
  accentColor,
  alt,
  className = 'h-6 w-6',
}: SkillIconProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!iconAsset && skillId && RELEASED_SKILL_IDS.has(skillId)) {
      warnSkillIconAsset(skillId, skillType, null, 'Missing');
    }
  }, [iconAsset, skillId, skillType]);

  if (iconAsset && !failed) {
    return (
      <img
        src={iconAsset}
        alt={alt}
        draggable={false}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          warnSkillIconAsset(skillId, skillType, iconAsset, 'Failed to Load');
          setFailed(true);
        }}
        className={`block object-cover ${className}`}
      />
    );
  }

  if (skillId) {
    const bespoke = renderBatch01Icon(skillId, className);
    if (bespoke) {
      return bespoke;
    }
  }

  switch (skillType) {
    case 'BASIC_ATTACK':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="6" width="8" height="6" fill={accentColor} />
          <rect x="4" y="4" width="2" height="3" fill="#E8E9ED" />
          <rect x="7" y="3" width="2" height="4" fill="#E8E9ED" />
          <rect x="10" y="4" width="2" height="3" fill="#E8E9ED" />
          <rect x="5" y="10" width="6" height="2" fill="#303642" />
          <rect x="6" y="12" width="4" height="2" fill={accentColor} />
        </svg>
      );
    case 'ACTIVE_SKILL':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="3" fill="#E8E9ED" />
          <rect x="6" y="4" width="4" height="2" fill={accentColor} />
          <rect x="4" y="6" width="8" height="4" fill={accentColor} />
          <rect x="2" y="8" width="2" height="2" fill="#E8E9ED" />
          <rect x="12" y="8" width="2" height="2" fill="#E8E9ED" />
          <rect x="5" y="10" width="6" height="2" fill={accentColor} />
          <rect x="7" y="12" width="2" height="3" fill="#D4B477" />
          <rect x="7" y="6" width="2" height="3" fill="#0C0E12" />
        </svg>
      );
    case 'ULTIMATE_SKILL':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="2" fill="#FFF0B2" />
          <rect x="6" y="3" width="4" height="2" fill={accentColor} />
          <rect x="3" y="5" width="10" height="2" fill={accentColor} />
          <rect x="1" y="7" width="14" height="2" fill="#FFF0B2" />
          <rect x="4" y="9" width="8" height="2" fill={accentColor} />
          <rect x="6" y="11" width="4" height="2" fill={accentColor} />
          <rect x="7" y="13" width="2" height="2" fill="#FFF0B2" />
          <rect x="6" y="6" width="4" height="4" fill="#0C0E12" />
          <rect x="7" y="7" width="2" height="2" fill="#FFF0B2" />
        </svg>
      );
    case 'PASSIVE_SKILL':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="5" y="2" width="6" height="2" fill={accentColor} />
          <rect x="3" y="4" width="10" height="2" fill={accentColor} />
          <rect x="2" y="6" width="12" height="4" fill={accentColor} />
          <rect x="3" y="10" width="10" height="2" fill="#6D3FA5" />
          <rect x="5" y="12" width="6" height="2" fill="#6D3FA5" />
          <rect x="6" y="6" width="4" height="4" fill="#0C0E12" />
          <rect x="7" y="7" width="2" height="2" fill="#E8E9ED" />
        </svg>
      );
  }
}

export interface StatusIconProps {
  category: StatusCategory;
  iconAsset?: string | null;
  alt: string;
  className?: string;
}

/** Shared static neutral pixel-art status badge icon (Buff / Debuff). */
export function StatusIcon({
  category,
  iconAsset,
  alt,
  className = 'h-4 w-4',
}: StatusIconProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconAsset]);

  if (iconAsset && !failed) {
    return (
      <img
        src={iconAsset}
        alt={alt}
        draggable={false}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`pixel-art block object-contain ${className}`}
      />
    );
  }

  if (category === 'BUFF') {
    return (
      <svg viewBox="0 0 12 12" className={className} shapeRendering="crispEdges" aria-hidden="true">
        <rect x="1" y="1" width="10" height="10" fill="#182A22" />
        <rect x="1" y="1" width="10" height="1" fill="#22C55E" />
        <rect x="1" y="10" width="10" height="1" fill="#22C55E" />
        <rect x="5" y="2" width="2" height="2" fill="#86EFAC" />
        <rect x="4" y="4" width="4" height="2" fill="#22C55E" />
        <rect x="5" y="6" width="2" height="3" fill="#22C55E" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 12 12" className={className} shapeRendering="crispEdges" aria-hidden="true">
      <rect x="1" y="1" width="10" height="10" fill="#2D161A" />
      <rect x="1" y="1" width="10" height="1" fill="#EF4444" />
      <rect x="1" y="10" width="10" height="1" fill="#EF4444" />
      <rect x="5" y="3" width="2" height="3" fill="#EF4444" />
      <rect x="4" y="6" width="4" height="2" fill="#EF4444" />
      <rect x="5" y="8" width="2" height="2" fill="#FCA5A5" />
    </svg>
  );
}
