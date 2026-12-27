/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.5-F: Shared Read-Only Equipment Preview Resolver
 *
 * Implements the three approved comparison layers WITHOUT mutating equipment,
 * resources, loadouts, production Character Stats, or Combat state:
 *   1. Item Comparison (Main Stat & Sub Stat differences)
 *   2. Set Bonus Impact (activated, deactivated, retained, incomplete)
 *   3. Projected Build Comparison (current vs hypothetical loadout)
 *
 * Approved Modifier Layer:
 *   HP / ATK / DEF = round(P * (1 + E + S) + F)
 *   SPD            = round(P * (1 + SetSPD%) + FlatSPD)
 *   Percentage-point stats applied additively (no unit mixing).
 *   Penetration (DEF Ignore) & Lifesteal remain separate Special Effects.
 */

import type { RiderStatKey, RiderStats } from '../riderDatabase';
import {
  EQUIPMENT_SET_ORDER,
  EQUIPMENT_SET_REGISTRY,
  EQUIPMENT_STAT_REGISTRY,
  STANDARD_EQUIPMENT_SLOTS,
  calculateEquipmentStatLayer,
  getOwnedEquipmentInstance,
  isStandardEquipmentSlot,
  previewEquipmentSetBonusChange,
  resolveEquipmentMainStat,
  resolveEquipmentSetBonusesFromLoadout,
} from './equipmentDatabase';
import type {
  ActiveEquipmentSetSpecialEffect,
  EquipmentInstance,
  EquipmentLoadout,
  EquipmentSetActivationEntry,
  EquipmentSetBonusChangePreview,
  EquipmentSetBonusResolution,
  EquipmentSetId,
  EquipmentSlot,
  EquipmentStatId,
} from './equipmentDatabase';
import type { PlayerInventoryState } from './itemDatabase';

// =============================================================================
// 1. AGGREGATION HELPERS
// =============================================================================

export interface AggregatedEquipmentItemModifiers {
  readonly flat: Readonly<{
    hp: number;
    attack: number;
    defense: number;
    speed: number;
  }>;
  /** Stored as decimal ratios (e.g. 0.60 = +60%) for direct `calculateEquipmentStatLayer` input. */
  readonly relativePercent: Readonly<{
    hp: number;
    attack: number;
    defense: number;
  }>;
  /** Stored as additive percentage points (e.g. 12 = +12 pp). */
  readonly percentPoints: Readonly<{
    criticalRate: number;
    criticalDamage: number;
    effectHitRate: number;
    effectResistance: number;
    blockRate: number;
    healingBonus: number;
  }>;
  /** Exact per-stat raw sums in each stat's native display unit (FLAT or PERCENT_POINTS). */
  readonly byStatId: Readonly<Partial<Record<EquipmentStatId, number>>>;
}

function getEffectiveStatValue(instance: EquipmentInstance, statId: EquipmentStatId, rawValue: number, isMain: boolean): number {
  if (isMain && isStandardEquipmentSlot(instance.slot)) {
    const resolved = resolveEquipmentMainStat(
      instance.slot,
      statId,
      instance.rarity,
      instance.enhancementLevel
    );
    if (resolved.ok) {
      return resolved.value;
    }
  }
  return typeof rawValue === 'number' && Number.isFinite(rawValue) ? rawValue : 0;
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundSix(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Pure read-only aggregation of all Main Stat & Sub Stat modifiers across the
 * four standard Equipment slots. Exclusive Equipment is intentionally excluded
 * until Phase I. Duplicate instanceIds across slots are counted at most once.
 */
export function aggregateEquipmentLoadoutModifiers(
  loadout: EquipmentLoadout | null | undefined,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined
): AggregatedEquipmentItemModifiers {
  let hpFlat = 0;
  let atkFlat = 0;
  let defFlat = 0;
  let spdFlat = 0;
  let hpPctPoints = 0;
  let atkPctPoints = 0;
  let defPctPoints = 0;
  let critRate = 0;
  let critDmg = 0;
  let effHit = 0;
  let effRes = 0;
  let blockRate = 0;
  let healingBonus = 0;
  const byStatId: Partial<Record<EquipmentStatId, number>> = {};

  if (loadout && inventory?.equipmentInstances) {
    const refCounts = new Map<string, number>();
    for (const slot of STANDARD_EQUIPMENT_SLOTS) {
      const id = loadout[slot];
      if (typeof id === 'string' && id.length > 0) {
        refCounts.set(id, (refCounts.get(id) ?? 0) + 1);
      }
    }

    const applyStat = (statId: EquipmentStatId, value: number) => {
      if (!Number.isFinite(value)) return;
      byStatId[statId] = roundTwo((byStatId[statId] ?? 0) + value);
      switch (statId) {
        case 'hp_flat': hpFlat += value; break;
        case 'atk_flat': atkFlat += value; break;
        case 'def_flat': defFlat += value; break;
        case 'spd_flat': spdFlat += value; break;
        case 'hp_percent': hpPctPoints += value; break;
        case 'atk_percent': atkPctPoints += value; break;
        case 'def_percent': defPctPoints += value; break;
        case 'crit_rate': critRate += value; break;
        case 'crit_dmg': critDmg += value; break;
        case 'effect_hit_rate': effHit += value; break;
        case 'effect_resistance': effRes += value; break;
        case 'block_rate': blockRate += value; break;
        case 'healing_bonus': healingBonus += value; break;
      }
    };

    for (const slot of STANDARD_EQUIPMENT_SLOTS) {
      const refId = loadout[slot];
      if (!refId || (refCounts.get(refId) ?? 0) > 1) continue;
      const instance = getOwnedEquipmentInstance(inventory, refId);
      if (!instance || instance.slot !== slot) continue;
      applyStat(
        instance.mainStat.statId,
        getEffectiveStatValue(instance, instance.mainStat.statId, instance.mainStat.value, true)
      );
      for (const sub of instance.subStats) {
        applyStat(sub.statId, getEffectiveStatValue(instance, sub.statId, sub.value, false));
      }
    }
  }

  return Object.freeze({
    flat: Object.freeze({
      hp: roundTwo(hpFlat),
      attack: roundTwo(atkFlat),
      defense: roundTwo(defFlat),
      speed: roundTwo(spdFlat),
    }),
    relativePercent: Object.freeze({
      hp: roundSix(hpPctPoints / 100),
      attack: roundSix(atkPctPoints / 100),
      defense: roundSix(defPctPoints / 100),
    }),
    percentPoints: Object.freeze({
      criticalRate: roundTwo(critRate),
      criticalDamage: roundTwo(critDmg),
      effectHitRate: roundTwo(effHit),
      effectResistance: roundTwo(effRes),
      blockRate: roundTwo(blockRate),
      healingBonus: roundTwo(healingBonus),
    }),
    byStatId: Object.freeze(byStatId),
  });
}

// =============================================================================
// 2. LAYER 1 — ITEM COMPARISON
// =============================================================================

export interface ItemStatComparisonRow {
  readonly statId: EquipmentStatId;
  readonly isMainStat: boolean;
  readonly unit: 'FLAT' | 'PERCENT_POINTS';
  readonly currentValue: number;
  readonly candidateValue: number;
  readonly delta: number;
}

export interface EquipmentItemComparison {
  readonly currentInstanceId: string | null;
  readonly candidateInstanceId: string | null;
  readonly mainStatChanged: boolean;
  readonly rows: readonly ItemStatComparisonRow[];
}

export function compareEquipmentItems(
  currentItem: EquipmentInstance | null | undefined,
  candidateItem: EquipmentInstance | null | undefined
): EquipmentItemComparison {
  const curMap = new Map<EquipmentStatId, number>();
  const candMap = new Map<EquipmentStatId, number>();
  const mainIds = new Set<EquipmentStatId>();

  if (currentItem) {
    mainIds.add(currentItem.mainStat.statId);
    const mv = getEffectiveStatValue(currentItem, currentItem.mainStat.statId, currentItem.mainStat.value, true);
    curMap.set(currentItem.mainStat.statId, roundTwo((curMap.get(currentItem.mainStat.statId) ?? 0) + mv));
    for (const s of currentItem.subStats) {
      curMap.set(s.statId, roundTwo((curMap.get(s.statId) ?? 0) + s.value));
    }
  }
  if (candidateItem) {
    mainIds.add(candidateItem.mainStat.statId);
    const mv = getEffectiveStatValue(candidateItem, candidateItem.mainStat.statId, candidateItem.mainStat.value, true);
    candMap.set(candidateItem.mainStat.statId, roundTwo((candMap.get(candidateItem.mainStat.statId) ?? 0) + mv));
    for (const s of candidateItem.subStats) {
      candMap.set(s.statId, roundTwo((candMap.get(s.statId) ?? 0) + s.value));
    }
  }

  const allIds = new Set<EquipmentStatId>([...curMap.keys(), ...candMap.keys()]);
  const rows: ItemStatComparisonRow[] = [...allIds]
    .sort((a, b) => EQUIPMENT_STAT_REGISTRY[a].sortOrder - EQUIPMENT_STAT_REGISTRY[b].sortOrder)
    .map((statId) => {
      const currentValue = roundTwo(curMap.get(statId) ?? 0);
      const candidateValue = roundTwo(candMap.get(statId) ?? 0);
      return {
        statId,
        isMainStat: mainIds.has(statId),
        unit: EQUIPMENT_STAT_REGISTRY[statId].internalUnit,
        currentValue,
        candidateValue,
        delta: roundTwo(candidateValue - currentValue),
      };
    });

  return {
    currentInstanceId: currentItem?.instanceId ?? null,
    candidateInstanceId: candidateItem?.instanceId ?? null,
    mainStatChanged: currentItem?.mainStat.statId !== candidateItem?.mainStat.statId,
    rows,
  };
}

// =============================================================================
// 3. LAYER 2 — SET BONUS IMPACT DISPLAY SUMMARY
// =============================================================================

export interface SetBonusImpactEntry {
  readonly setId: EquipmentSetId;
  readonly status: 'ACTIVATED' | 'DEACTIVATED' | 'RETAINED' | 'INCOMPLETE';
  readonly requiredPieces: 2 | 4;
  readonly currentPieces: number;
  readonly projectedPieces: number;
  readonly currentStacks: number;
  readonly projectedStacks: number;
}

export interface EquipmentSetDisplaySummary {
  readonly entries: readonly SetBonusImpactEntry[];
  readonly activeFourPieceCount: number;
  readonly activeTwoPieceStackCount: number;
  readonly isDoubleTwoPiece: boolean;
  readonly isMixedTwoPiece: boolean;
  readonly preview: EquipmentSetBonusChangePreview;
}

export function getSetDisplaySummary(
  preview: EquipmentSetBonusChangePreview
): EquipmentSetDisplaySummary {
  const curBySet = new Map<EquipmentSetId, EquipmentSetActivationEntry>();
  const projBySet = new Map<EquipmentSetId, EquipmentSetActivationEntry>();
  for (const e of preview.current.allPresentSets) curBySet.set(e.setId, e);
  for (const e of preview.projected.allPresentSets) projBySet.set(e.setId, e);

  const entries: SetBonusImpactEntry[] = [];
  let activeFourPieceCount = 0;
  let activeTwoPieceStackCount = 0;
  const activeTwoPieceSets = new Set<EquipmentSetId>();

  for (const setId of EQUIPMENT_SET_ORDER) {
    const cur = curBySet.get(setId);
    const proj = projBySet.get(setId);
    if (!cur && !proj) continue;
    const def = EQUIPMENT_SET_REGISTRY[setId];
    const currentPieces = cur?.equippedPieces ?? 0;
    const projectedPieces = proj?.equippedPieces ?? 0;
    const currentStacks = cur?.activeStacks ?? 0;
    const projectedStacks = proj?.activeStacks ?? 0;

    if (projectedStacks > 0) {
      if (def.requiredPieces === 4) activeFourPieceCount += projectedStacks;
      else {
        activeTwoPieceStackCount += projectedStacks;
        activeTwoPieceSets.add(setId);
      }
    }

    let status: SetBonusImpactEntry['status'] = 'INCOMPLETE';
    if (projectedStacks > currentStacks) status = 'ACTIVATED';
    else if (projectedStacks < currentStacks) status = 'DEACTIVATED';
    else if (projectedStacks > 0) status = 'RETAINED';
    else status = 'INCOMPLETE';

    entries.push({
      setId,
      status,
      requiredPieces: def.requiredPieces,
      currentPieces,
      projectedPieces,
      currentStacks,
      projectedStacks,
    });
  }

  const orderRank: Record<SetBonusImpactEntry['status'], number> = {
    ACTIVATED: 0,
    DEACTIVATED: 1,
    RETAINED: 2,
    INCOMPLETE: 3,
  };
  entries.sort((a, b) => orderRank[a.status] - orderRank[b.status] || a.setId.localeCompare(b.setId));

  return {
    entries,
    activeFourPieceCount,
    activeTwoPieceStackCount,
    isDoubleTwoPiece: activeTwoPieceStackCount >= 2 && activeTwoPieceSets.size === 1,
    isMixedTwoPiece: activeTwoPieceSets.size >= 2,
    preview,
  };
}

// =============================================================================
// 4. LAYER 3 — PROJECTED BUILD STATS (PREVIEW ONLY — NOT PRODUCTION STATS)
// =============================================================================

export interface ProjectedBuildStatRow {
  readonly key: RiderStatKey;
  readonly unit: 'FLAT' | 'PERCENT_POINTS';
  readonly progressionValue: number;
  readonly currentValue: number;
  readonly projectedValue: number;
  readonly delta: number;
  /** Equipment + Set percentage ratio (0.95 = +95%) for HP/ATK/DEF/SPD transparency. */
  readonly projectedEquipPercentRatio: number;
  readonly projectedSetPercentRatio: number;
  readonly projectedFlatBonus: number;
}

export interface SpecialEffectComparisonRow {
  readonly effectId: 'def_ignore' | 'lifesteal';
  readonly setId: 'penetration' | 'immortal';
  /** Stored as percentage points (e.g., 15 for 15%). */
  readonly currentPercent: number;
  readonly projectedPercent: number;
  readonly deltaPercent: number;
}

export function computeProjectedBuildStats(
  progressionStats: RiderStats,
  itemMods: AggregatedEquipmentItemModifiers,
  setRes: EquipmentSetBonusResolution
): RiderStats {
  const hp = calculateEquipmentStatLayer({
    kind: 'HP_ATK_DEF',
    progressionStat: progressionStats.hp,
    equipmentRelativePercent: itemMods.relativePercent.hp,
    setRelativePercent: setRes.modifiers.relativePercent.hp_percent,
    equipmentFlatBonus: itemMods.flat.hp,
  });
  const attack = calculateEquipmentStatLayer({
    kind: 'HP_ATK_DEF',
    progressionStat: progressionStats.attack,
    equipmentRelativePercent: itemMods.relativePercent.attack,
    setRelativePercent: setRes.modifiers.relativePercent.atk_percent,
    equipmentFlatBonus: itemMods.flat.attack,
  });
  const defense = calculateEquipmentStatLayer({
    kind: 'HP_ATK_DEF',
    progressionStat: progressionStats.defense,
    equipmentRelativePercent: itemMods.relativePercent.defense,
    setRelativePercent: setRes.modifiers.relativePercent.def_percent,
    equipmentFlatBonus: itemMods.flat.defense,
  });
  const speed = calculateEquipmentStatLayer({
    kind: 'SPD',
    baseSpd: progressionStats.speed,
    setSpdRelativePercent: setRes.modifiers.relativePercent.spd_percent,
    equipmentFlatSpd: itemMods.flat.speed,
  });

  return Object.freeze({
    hp,
    attack,
    defense,
    speed,
    criticalRate: roundTwo(
      progressionStats.criticalRate +
        itemMods.percentPoints.criticalRate +
        setRes.modifiers.percentPoints.crit_rate
    ),
    criticalDamage: roundTwo(
      progressionStats.criticalDamage +
        itemMods.percentPoints.criticalDamage +
        setRes.modifiers.percentPoints.crit_dmg
    ),
    effectHitRate: roundTwo(
      progressionStats.effectHitRate +
        itemMods.percentPoints.effectHitRate +
        setRes.modifiers.percentPoints.effect_hit_rate
    ),
    effectResistance: roundTwo(
      progressionStats.effectResistance +
        itemMods.percentPoints.effectResistance +
        setRes.modifiers.percentPoints.effect_resistance
    ),
    blockRate: roundTwo(
      progressionStats.blockRate +
        itemMods.percentPoints.blockRate +
        setRes.modifiers.percentPoints.block_rate
    ),
    healingBonus: roundTwo(
      progressionStats.healingBonus +
        itemMods.percentPoints.healingBonus +
        setRes.modifiers.percentPoints.healing_bonus
    ),
  });
}

function getSpecialEffectPercent(
  effects: readonly ActiveEquipmentSetSpecialEffect[],
  setId: 'penetration' | 'immortal'
): number {
  const match = effects.find((e) => e.setId === setId);
  return match ? roundTwo(match.totalValue * 100) : 0;
}

export interface EquipmentPreviewComparisonResult {
  readonly isPreviewOnly: true;
  readonly currentLoadout: EquipmentLoadout;
  readonly projectedLoadout: EquipmentLoadout;
  readonly itemComparison: EquipmentItemComparison;
  readonly setSummary: EquipmentSetDisplaySummary;
  readonly currentBuildStats: RiderStats;
  readonly projectedBuildStats: RiderStats;
  readonly statRows: readonly ProjectedBuildStatRow[];
  readonly specialEffects: readonly SpecialEffectComparisonRow[];
}

export interface ResolveEquipmentPreviewParams {
  readonly progressionStats: RiderStats;
  readonly currentLoadout: EquipmentLoadout;
  readonly projectedLoadout: EquipmentLoadout;
  readonly inventory: Pick<PlayerInventoryState, 'equipmentInstances'>;
  readonly collectibleId?: string | null;
  readonly compareSlot?: EquipmentSlot;
  readonly candidateInstance?: EquipmentInstance | null;
}

/**
 * Shared read-only 3-layer Equipment Preview Resolver.
 * Never mutates equipment, resources, loadouts, or save data.
 */
export function resolveEquipmentPreview(
  params: ResolveEquipmentPreviewParams
): EquipmentPreviewComparisonResult {
  const {
    progressionStats,
    currentLoadout,
    projectedLoadout,
    inventory,
    collectibleId,
    compareSlot,
    candidateInstance,
  } = params;

  const currentMods = aggregateEquipmentLoadoutModifiers(currentLoadout, inventory);
  const projectedMods = aggregateEquipmentLoadoutModifiers(projectedLoadout, inventory);

  const setPreview = previewEquipmentSetBonusChange(currentLoadout, projectedLoadout, inventory, {
    collectibleId: collectibleId ?? null,
  });
  const setSummary = getSetDisplaySummary(setPreview);

  const currentBuildStats = computeProjectedBuildStats(
    progressionStats,
    currentMods,
    setPreview.current
  );
  const projectedBuildStats = computeProjectedBuildStats(
    progressionStats,
    projectedMods,
    setPreview.projected
  );

  const currentItem =
    compareSlot && currentLoadout[compareSlot]
      ? getOwnedEquipmentInstance(inventory, currentLoadout[compareSlot])
      : null;
  const effectiveCandidate =
    candidateInstance !== undefined
      ? candidateInstance
      : compareSlot && projectedLoadout[compareSlot]
        ? getOwnedEquipmentInstance(inventory, projectedLoadout[compareSlot])
        : null;
  const itemComparison = compareEquipmentItems(currentItem, effectiveCandidate);

  const statSpec: readonly {
    key: RiderStatKey;
    unit: 'FLAT' | 'PERCENT_POINTS';
    eqPct: number;
    setPct: number;
    flat: number;
  }[] = [
    { key: 'hp', unit: 'FLAT', eqPct: projectedMods.relativePercent.hp, setPct: setPreview.projected.modifiers.relativePercent.hp_percent, flat: projectedMods.flat.hp },
    { key: 'attack', unit: 'FLAT', eqPct: projectedMods.relativePercent.attack, setPct: setPreview.projected.modifiers.relativePercent.atk_percent, flat: projectedMods.flat.attack },
    { key: 'defense', unit: 'FLAT', eqPct: projectedMods.relativePercent.defense, setPct: setPreview.projected.modifiers.relativePercent.def_percent, flat: projectedMods.flat.defense },
    { key: 'speed', unit: 'FLAT', eqPct: 0, setPct: setPreview.projected.modifiers.relativePercent.spd_percent, flat: projectedMods.flat.speed },
    { key: 'criticalRate', unit: 'PERCENT_POINTS', eqPct: 0, setPct: 0, flat: 0 },
    { key: 'criticalDamage', unit: 'PERCENT_POINTS', eqPct: 0, setPct: 0, flat: 0 },
    { key: 'effectHitRate', unit: 'PERCENT_POINTS', eqPct: 0, setPct: 0, flat: 0 },
    { key: 'effectResistance', unit: 'PERCENT_POINTS', eqPct: 0, setPct: 0, flat: 0 },
    { key: 'blockRate', unit: 'PERCENT_POINTS', eqPct: 0, setPct: 0, flat: 0 },
    { key: 'healingBonus', unit: 'PERCENT_POINTS', eqPct: 0, setPct: 0, flat: 0 },
  ];

  const statRows: ProjectedBuildStatRow[] = statSpec.map((spec) => ({
    key: spec.key,
    unit: spec.unit,
    progressionValue: progressionStats[spec.key],
    currentValue: currentBuildStats[spec.key],
    projectedValue: projectedBuildStats[spec.key],
    delta: roundTwo(projectedBuildStats[spec.key] - currentBuildStats[spec.key]),
    projectedEquipPercentRatio: spec.eqPct,
    projectedSetPercentRatio: spec.setPct,
    projectedFlatBonus: spec.flat,
  }));

  const curDefIgnore = getSpecialEffectPercent(setPreview.current.specialEffects, 'penetration');
  const projDefIgnore = getSpecialEffectPercent(setPreview.projected.specialEffects, 'penetration');
  const curLifesteal = getSpecialEffectPercent(setPreview.current.specialEffects, 'immortal');
  const projLifesteal = getSpecialEffectPercent(setPreview.projected.specialEffects, 'immortal');

  const specialEffects: SpecialEffectComparisonRow[] = [
    {
      effectId: 'def_ignore',
      setId: 'penetration',
      currentPercent: curDefIgnore,
      projectedPercent: projDefIgnore,
      deltaPercent: roundTwo(projDefIgnore - curDefIgnore),
    },
    {
      effectId: 'lifesteal',
      setId: 'immortal',
      currentPercent: curLifesteal,
      projectedPercent: projLifesteal,
      deltaPercent: roundTwo(projLifesteal - curLifesteal),
    },
  ];

  return {
    isPreviewOnly: true,
    currentLoadout,
    projectedLoadout,
    itemComparison,
    setSummary,
    currentBuildStats,
    projectedBuildStats,
    statRows,
    specialEffects,
  };
}

/** Convenience helper resolving a Rider's current projected build stats with zero candidate change. */
export function resolveCurrentProjectedBuildStats(
  progressionStats: RiderStats,
  loadout: EquipmentLoadout,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  collectibleId?: string | null
): {
  readonly buildStats: RiderStats;
  readonly itemMods: AggregatedEquipmentItemModifiers;
  readonly setResolution: EquipmentSetBonusResolution;
  readonly specialEffects: readonly SpecialEffectComparisonRow[];
} {
  const itemMods = aggregateEquipmentLoadoutModifiers(loadout, inventory);
  const setResolution = resolveEquipmentSetBonusesFromLoadout(loadout, inventory, {
    collectibleId: collectibleId ?? null,
  });
  const buildStats = computeProjectedBuildStats(progressionStats, itemMods, setResolution);
  const defIgnore = getSpecialEffectPercent(setResolution.specialEffects, 'penetration');
  const lifesteal = getSpecialEffectPercent(setResolution.specialEffects, 'immortal');
  return {
    buildStats,
    itemMods,
    setResolution,
    specialEffects: [
      { effectId: 'def_ignore', setId: 'penetration', currentPercent: defIgnore, projectedPercent: defIgnore, deltaPercent: 0 },
      { effectId: 'lifesteal', setId: 'immortal', currentPercent: lifesteal, projectedPercent: lifesteal, deltaPercent: 0 },
    ],
  };
}

// =============================================================================
// 5. FORMATTING HELPERS (EXACT FLAT / % / pp UNITS)
// =============================================================================

export function formatEquipmentStatValue(
  statId: EquipmentStatId,
  value: number
): string {
  const def = EQUIPMENT_STAT_REGISTRY[statId];
  const rounded = roundTwo(value);
  if (def.modifierKind === 'FLAT') {
    return `${Math.round(rounded).toLocaleString()}`;
  }
  if (def.modifierKind === 'RELATIVE_PERCENT') {
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
  }
  return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)} pp`;
}

export function formatEquipmentStatDelta(
  statId: EquipmentStatId,
  delta: number
): string {
  const def = EQUIPMENT_STAT_REGISTRY[statId];
  const rounded = roundTwo(delta);
  const sign = rounded > 0 ? '+' : '';
  if (def.modifierKind === 'FLAT') {
    return `${sign}${Math.round(rounded).toLocaleString()}`;
  }
  if (def.modifierKind === 'RELATIVE_PERCENT') {
    return `${sign}${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
  }
  return `${sign}${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)} pp`;
}

export function formatBuildStatValue(
  value: number,
  unit: 'FLAT' | 'PERCENT_POINTS'
): string {
  if (!Number.isFinite(value)) return '—';
  if (unit === 'PERCENT_POINTS') {
    const r = roundTwo(value);
    return `${r % 1 === 0 ? r.toFixed(0) : r.toFixed(1)}%`;
  }
  return Math.round(value).toLocaleString();
}

export function formatBuildStatDelta(
  delta: number,
  unit: 'FLAT' | 'PERCENT_POINTS'
): string {
  const r = roundTwo(delta);
  if (r === 0) return '0';
  const sign = r > 0 ? '+' : '';
  if (unit === 'PERCENT_POINTS') {
    return `${sign}${r % 1 === 0 ? r.toFixed(0) : r.toFixed(1)} pp`;
  }
  return `${sign}${Math.round(r).toLocaleString()}`;
}
