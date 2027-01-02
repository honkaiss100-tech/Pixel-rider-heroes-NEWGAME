/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Signature Card Engine (Master Batch 04-R1)
 *
 * Pure transaction & calculation services enforcing:
 *  - Strict Combat Class compatibility (`DPS` | `TANK` | `SUPPORT`; NEVER P1/P2/P3).
 *  - 1 Signature Card max per Rider; 1 Rider max per Card instance.
 *  - Safe reassignment with confirmation flag (`allowTransfer`).
 *  - Card Level upgrades (Card EXP materials + Gold) with atomic validation.
 *  - Card Rank Up consuming validated duplicate instances (protects locked, equipped, and self).
 *  - Exact stat & modifier resolution (base stats + normal passive + Signature Bonus).
 */

import { RIDER_BY_ID, resolveCanonicalRiderId } from '../riderDatabase';
import type { PlayerRosterSaveData, RiderClassId, RiderDefinition } from '../riderDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import {
  CARD_CLASS_DISPLAY_LABELS,
  CARD_PROGRESSION_CONFIG,
  getSignatureCardById,
  normalizeSignatureCardLevel,
  normalizeSignatureCardRank,
} from './signatureCardRegistry';
import type {
  CardExpMaterialId,
  SignatureCardDefinition,
  SignatureCardInstance,
  SignatureCardModifierValues,
  SignatureCardStatVector,
} from './signatureCardRegistry';

// =============================================================================
// INSTANCE CREATION & LOOKUP HELPERS
// =============================================================================

export function generateSignatureCardInstanceId(cardId: string, seqHint?: number): string {
  const rand =
    typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(4)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(36).slice(2, 10);
  const suffix = seqHint !== undefined ? `_${seqHint}` : '';
  return `sc_${cardId}_${Date.now()}${suffix}_${rand}`;
}

export function createSignatureCardInstance(
  cardId: string,
  options?: {
    readonly instanceId?: string;
    readonly acquiredAt?: number;
    readonly acquisitionSource?: string;
    readonly seqHint?: number;
  }
): SignatureCardInstance {
  const def = getSignatureCardById(cardId);
  if (!def) {
    throw new Error(`Unknown Signature Card definition: ${cardId}`);
  }
  return {
    instanceId: options?.instanceId ?? generateSignatureCardInstanceId(cardId, options?.seqHint),
    cardId: def.cardId,
    level: CARD_PROGRESSION_CONFIG.minLevel,
    currentExp: 0,
    rank: CARD_PROGRESSION_CONFIG.minRank,
    assignedRiderId: null,
    locked: false,
    acquiredAt: typeof options?.acquiredAt === 'number' ? options.acquiredAt : Date.now(),
    acquisitionSource: options?.acquisitionSource ?? 'summon',
  };
}

export function getOwnedSignatureCardInstances(
  inventory: Pick<PlayerInventoryState, 'signatureCardInstances'> | null | undefined
): Readonly<Record<string, SignatureCardInstance>> {
  return inventory?.signatureCardInstances ?? {};
}

export function getOwnedSignatureCardInstance(
  inventory: Pick<PlayerInventoryState, 'signatureCardInstances'> | null | undefined,
  instanceId: string | null | undefined
): SignatureCardInstance | null {
  if (!instanceId || !inventory?.signatureCardInstances) return null;
  return inventory.signatureCardInstances[instanceId] ?? null;
}

export function getAssignedSignatureCardForRider(
  inventory: Pick<PlayerInventoryState, 'signatureCardInstances'> | null | undefined,
  riderId: string | null | undefined
): SignatureCardInstance | null {
  if (!riderId || !inventory?.signatureCardInstances) return null;
  const canonicalId = resolveCanonicalRiderId(riderId);
  for (const inst of Object.values(inventory.signatureCardInstances)) {
    if (inst.assignedRiderId && resolveCanonicalRiderId(inst.assignedRiderId) === canonicalId) {
      return inst;
    }
  }
  return null;
}

// =============================================================================
// CLASS COMPATIBILITY CHECK (STRICT ROLE-BASED — NEVER FORMATION POSITION)
// =============================================================================

export interface CardCompatibilityResult {
  readonly compatible: boolean;
  readonly riderClass: RiderClassId;
  readonly requiredClass: RiderClassId;
  readonly isSignatureMatch: boolean;
  readonly reasonEn: string | null;
  readonly reasonTh: string | null;
}

export function checkCardCompatibility(
  cardDef: SignatureCardDefinition,
  riderDef: RiderDefinition
): CardCompatibilityResult {
  const compatible = riderDef.class === cardDef.requiredClass;
  const isSignatureMatch =
    compatible && cardDef.signatureRiderId !== null && cardDef.signatureRiderId === riderDef.id;
  if (compatible) {
    return {
      compatible: true,
      riderClass: riderDef.class,
      requiredClass: cardDef.requiredClass,
      isSignatureMatch,
      reasonEn: null,
      reasonTh: null,
    };
  }
  const reqLabel = CARD_CLASS_DISPLAY_LABELS[cardDef.requiredClass];
  const curLabel = CARD_CLASS_DISPLAY_LABELS[riderDef.class];
  return {
    compatible: false,
    riderClass: riderDef.class,
    requiredClass: cardDef.requiredClass,
    isSignatureMatch: false,
    reasonEn: `Requires ${reqLabel.en} class (${riderDef.name} is ${curLabel.en}).`,
    reasonTh: `ต้องใช้กับสาย ${reqLabel.th} เท่านั้น (${riderDef.name} เป็นสาย ${curLabel.th})`,
  };
}

// =============================================================================
// CARD STAT & MODIFIER RESOLUTION
// =============================================================================

export function getCardExpRequiredForNextLevel(level: number): number {
  const safe = normalizeSignatureCardLevel(level);
  if (safe >= CARD_PROGRESSION_CONFIG.maxLevel) return 0;
  return (
    CARD_PROGRESSION_CONFIG.expBasePerLevel +
    (safe - 1) * CARD_PROGRESSION_CONFIG.expStepPerLevel
  );
}

export function calculateSignatureCardBaseStats(
  cardDef: SignatureCardDefinition,
  level: number
): SignatureCardStatVector {
  const safeLevel = normalizeSignatureCardLevel(level);
  const steps = safeLevel - 1;
  return {
    hp: Math.round(cardDef.baseStats.hp + cardDef.levelGrowthPerLevel.hp * steps),
    attack: Math.round(cardDef.baseStats.attack + cardDef.levelGrowthPerLevel.attack * steps),
    defense: Math.round(cardDef.baseStats.defense + cardDef.levelGrowthPerLevel.defense * steps),
    ...(cardDef.baseStats.speed ? { speed: cardDef.baseStats.speed } : {}),
    ...(cardDef.baseStats.criticalRate ? { criticalRate: cardDef.baseStats.criticalRate } : {}),
    ...(cardDef.baseStats.criticalDamage ? { criticalDamage: cardDef.baseStats.criticalDamage } : {}),
    ...(cardDef.baseStats.effectHitRate ? { effectHitRate: cardDef.baseStats.effectHitRate } : {}),
    ...(cardDef.baseStats.effectResistance ? { effectResistance: cardDef.baseStats.effectResistance } : {}),
    ...(cardDef.baseStats.blockRate ? { blockRate: cardDef.baseStats.blockRate } : {}),
    ...(cardDef.baseStats.healingBonus ? { healingBonus: cardDef.baseStats.healingBonus } : {}),
  };
}

export function mergeCardModifiers(
  a: SignatureCardModifierValues,
  b: SignatureCardModifierValues | null
): SignatureCardModifierValues {
  if (!b) return { ...a };
  return {
    hpPercent: (a.hpPercent ?? 0) + (b.hpPercent ?? 0),
    atkPercent: (a.atkPercent ?? 0) + (b.atkPercent ?? 0),
    defPercent: (a.defPercent ?? 0) + (b.defPercent ?? 0),
    spdPercent: (a.spdPercent ?? 0) + (b.spdPercent ?? 0),
    speedFlat: (a.speedFlat ?? 0) + (b.speedFlat ?? 0),
    criticalRate: (a.criticalRate ?? 0) + (b.criticalRate ?? 0),
    criticalDamage: (a.criticalDamage ?? 0) + (b.criticalDamage ?? 0),
    effectHitRate: (a.effectHitRate ?? 0) + (b.effectHitRate ?? 0),
    effectResistance: (a.effectResistance ?? 0) + (b.effectResistance ?? 0),
    blockRate: (a.blockRate ?? 0) + (b.blockRate ?? 0),
    healingBonus: (a.healingBonus ?? 0) + (b.healingBonus ?? 0),
    defIgnore: (a.defIgnore ?? 0) + (b.defIgnore ?? 0),
    lifesteal: (a.lifesteal ?? 0) + (b.lifesteal ?? 0),
    basicAttackDmgPercent: (a.basicAttackDmgPercent ?? 0) + (b.basicAttackDmgPercent ?? 0),
    lowHpDmgReductionPercent: (a.lowHpDmgReductionPercent ?? 0) + (b.lowHpDmgReductionPercent ?? 0),
    highHpTargetDmgPercent: (a.highHpTargetDmgPercent ?? 0) + (b.highHpTargetDmgPercent ?? 0),
    risingForceActiveDmgPercent: (a.risingForceActiveDmgPercent ?? 0) + (b.risingForceActiveDmgPercent ?? 0),
    highHpDmgReductionPercent: (a.highHpDmgReductionPercent ?? 0) + (b.highHpDmgReductionPercent ?? 0),
    onDamagedDefUpPercent: (a.onDamagedDefUpPercent ?? 0) + (b.onDamagedDefUpPercent ?? 0),
    lowHpOutgoingHealPercent: (a.lowHpOutgoingHealPercent ?? 0) + (b.lowHpOutgoingHealPercent ?? 0),
    tacticalLinkAllyDefUpPercent: (a.tacticalLinkAllyDefUpPercent ?? 0) + (b.tacticalLinkAllyDefUpPercent ?? 0),
    lowHpTargetDmgPercent: (a.lowHpTargetDmgPercent ?? 0) + (b.lowHpTargetDmgPercent ?? 0),
    firstAttackDmgReductionPercent: (a.firstAttackDmgReductionPercent ?? 0) + (b.firstAttackDmgReductionPercent ?? 0),
    activeSkillSelfDefUpPercent: (a.activeSkillSelfDefUpPercent ?? 0) + (b.activeSkillSelfDefUpPercent ?? 0),
    lowHpHealAllyDefUpPercent: (a.lowHpHealAllyDefUpPercent ?? 0) + (b.lowHpHealAllyDefUpPercent ?? 0),
    battleSymphonyAllyAtkUpPercent: (a.battleSymphonyAllyAtkUpPercent ?? 0) + (b.battleSymphonyAllyAtkUpPercent ?? 0),
  };
}

export interface ResolvedSignatureCardEffect {
  readonly instanceId: string;
  readonly cardId: string;
  readonly level: number;
  readonly rank: number;
  readonly isSignatureActive: boolean;
  readonly baseStats: SignatureCardStatVector;
  readonly passiveModifiers: SignatureCardModifierValues;
  readonly signatureModifiers: SignatureCardModifierValues | null;
  readonly totalModifiers: SignatureCardModifierValues;
}

export function resolveSignatureCardContribution(
  instance: SignatureCardInstance | null | undefined,
  riderId: string | null | undefined
): ResolvedSignatureCardEffect | null {
  if (!instance) return null;
  const def = getSignatureCardById(instance.cardId);
  if (!def) return null;
  const canonicalRiderId = riderId ? resolveCanonicalRiderId(riderId) : null;
  const riderDef = canonicalRiderId ? RIDER_BY_ID[canonicalRiderId] : null;
  // Enforce class restriction even at calculation time so illegal assignments can never grant bonuses.
  if (riderDef && riderDef.class !== def.requiredClass) {
    return null;
  }

  const rankIndex = normalizeSignatureCardRank(instance.rank) - 1;
  const passiveModifiers = def.passiveEffect.valuesByRank[rankIndex];
  const isSignatureActive =
    Boolean(canonicalRiderId) &&
    def.signatureRiderId !== null &&
    def.signatureRiderId === canonicalRiderId;
  const signatureModifiers =
    isSignatureActive && def.signatureBonus ? def.signatureBonus.valuesByRank[rankIndex] : null;

  return {
    instanceId: instance.instanceId,
    cardId: def.cardId,
    level: normalizeSignatureCardLevel(instance.level),
    rank: normalizeSignatureCardRank(instance.rank),
    isSignatureActive,
    baseStats: calculateSignatureCardBaseStats(def, instance.level),
    passiveModifiers,
    signatureModifiers,
    totalModifiers: mergeCardModifiers(passiveModifiers, signatureModifiers),
  };
}

/** Formats a modifier bundle into concise localized bullet labels. */
export function formatCardModifiersSummary(
  mods: SignatureCardModifierValues,
  lang: 'en' | 'th'
): string[] {
  const parts: string[] = [];
  const pct = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  if (mods.atkPercent) {
    parts.push(lang === 'th' ? `ATK +${pct(mods.atkPercent)}%` : `ATK +${pct(mods.atkPercent)}%`);
  }
  if (mods.hpPercent) {
    parts.push(lang === 'th' ? `HP +${pct(mods.hpPercent)}%` : `HP +${pct(mods.hpPercent)}%`);
  }
  if (mods.defPercent) {
    parts.push(lang === 'th' ? `DEF +${pct(mods.defPercent)}%` : `DEF +${pct(mods.defPercent)}%`);
  }
  if (mods.spdPercent) {
    parts.push(lang === 'th' ? `SPD +${pct(mods.spdPercent)}%` : `SPD +${pct(mods.spdPercent)}%`);
  }
  if (mods.speedFlat) {
    parts.push(`SPD +${mods.speedFlat}`);
  }
  if (mods.criticalRate) {
    parts.push(lang === 'th' ? `คริติคอล +${pct(mods.criticalRate)}%` : `CRIT Rate +${pct(mods.criticalRate)}%`);
  }
  if (mods.criticalDamage) {
    parts.push(lang === 'th' ? `แรงคริ +${pct(mods.criticalDamage)}%` : `CRIT DMG +${pct(mods.criticalDamage)}%`);
  }
  if (mods.effectHitRate) {
    parts.push(lang === 'th' ? `แม่นดีบัฟ +${pct(mods.effectHitRate)}%` : `Effect Hit +${pct(mods.effectHitRate)}%`);
  }
  if (mods.effectResistance) {
    parts.push(lang === 'th' ? `ต้านดีบัฟ +${pct(mods.effectResistance)}%` : `Effect Res +${pct(mods.effectResistance)}%`);
  }
  if (mods.blockRate) {
    parts.push(lang === 'th' ? `บล็อก +${pct(mods.blockRate)}%` : `Block Rate +${pct(mods.blockRate)}%`);
  }
  if (mods.healingBonus) {
    parts.push(lang === 'th' ? `ฟื้นฟู HP +${pct(mods.healingBonus)}%` : `Healing +${pct(mods.healingBonus)}%`);
  }
  if (mods.defIgnore) {
    const val = Math.round(mods.defIgnore * 1000) / 10;
    parts.push(lang === 'th' ? `เจาะเกราะ +${pct(val)}%` : `DEF Ignore +${pct(val)}%`);
  }
  if (mods.lifesteal) {
    const val = Math.round(mods.lifesteal * 1000) / 10;
    parts.push(lang === 'th' ? `ดูดเลือด +${pct(val)}%` : `Lifesteal +${pct(val)}%`);
  }
  if (mods.basicAttackDmgPercent) {
    parts.push(
      lang === 'th'
        ? `โจมตีปกติ +${pct(mods.basicAttackDmgPercent)}%`
        : `Basic ATK DMG +${pct(mods.basicAttackDmgPercent)}%`
    );
  }
  if (mods.lowHpDmgReductionPercent) {
    parts.push(
      lang === 'th'
        ? `ลดดาเมจ ${pct(mods.lowHpDmgReductionPercent)}% (HP<50%)`
        : `DMG Taken -${pct(mods.lowHpDmgReductionPercent)}% (HP<50%)`
    );
  }
  if (mods.highHpTargetDmgPercent) {
    parts.push(
      lang === 'th'
        ? `ดาเมจ +${pct(mods.highHpTargetDmgPercent)}% (ศัตรู HP≥70%)`
        : `DMG +${pct(mods.highHpTargetDmgPercent)}% (Target HP≥70%)`
    );
  }
  if (mods.risingForceActiveDmgPercent) {
    parts.push(
      lang === 'th'
        ? `หลังตีปกติ สกิลActive +${pct(mods.risingForceActiveDmgPercent)}%`
        : `Basic → Active Skill +${pct(mods.risingForceActiveDmgPercent)}%`
    );
  }
  if (mods.highHpDmgReductionPercent) {
    parts.push(
      lang === 'th'
        ? `ลดดาเมจ ${pct(mods.highHpDmgReductionPercent)}% (HP≥70%)`
        : `DMG Taken -${pct(mods.highHpDmgReductionPercent)}% (HP≥70%)`
    );
  }
  if (mods.onDamagedDefUpPercent) {
    parts.push(
      lang === 'th'
        ? `รับดาเมจ DEF +${pct(mods.onDamagedDefUpPercent)}% (1 เทิร์น)`
        : `On Hit: DEF +${pct(mods.onDamagedDefUpPercent)}% (1 Turn)`
    );
  }
  if (mods.lowHpOutgoingHealPercent) {
    parts.push(
      lang === 'th'
        ? `ฟื้นฟู +${pct(mods.lowHpOutgoingHealPercent)}% (เป้าหมาย HP<50%)`
        : `Heal +${pct(mods.lowHpOutgoingHealPercent)}% (Target HP<50%)`
    );
  }
  if (mods.tacticalLinkAllyDefUpPercent) {
    parts.push(
      lang === 'th'
        ? `ซัพพอร์ต Active: DEF เพื่อน +${pct(mods.tacticalLinkAllyDefUpPercent)}%`
        : `Active Support: Ally DEF +${pct(mods.tacticalLinkAllyDefUpPercent)}%`
    );
  }
  if (mods.lowHpTargetDmgPercent) {
    parts.push(
      lang === 'th'
        ? `ดาเมจ +${pct(mods.lowHpTargetDmgPercent)}% (ศัตรู HP≤40%)`
        : `DMG +${pct(mods.lowHpTargetDmgPercent)}% (Target HP≤40%)`
    );
  }
  if (mods.firstAttackDmgReductionPercent) {
    parts.push(
      lang === 'th'
        ? `ลดดาเมจการโจมตีแรก ${pct(mods.firstAttackDmgReductionPercent)}%`
        : `First Hit Guard -${pct(mods.firstAttackDmgReductionPercent)}%`
    );
  }
  if (mods.activeSkillSelfDefUpPercent) {
    parts.push(
      lang === 'th'
        ? `หลังสกิลActive: DEF +${pct(mods.activeSkillSelfDefUpPercent)}% (2 เทิร์น)`
        : `Active Skill: DEF +${pct(mods.activeSkillSelfDefUpPercent)}% (2 Turns)`
    );
  }
  if (mods.lowHpHealAllyDefUpPercent) {
    parts.push(
      lang === 'th'
        ? `ฮีลเพื่อน HP<50%: DEF +${pct(mods.lowHpHealAllyDefUpPercent)}%`
        : `Heal Ally HP<50%: DEF +${pct(mods.lowHpHealAllyDefUpPercent)}%`
    );
  }
  if (mods.battleSymphonyAllyAtkUpPercent) {
    parts.push(
      lang === 'th'
        ? `ซัพพอร์ต Active: เพื่อน ATK สูงสุด +${pct(mods.battleSymphonyAllyAtkUpPercent)}%`
        : `Active Support: Top Ally ATK +${pct(mods.battleSymphonyAllyAtkUpPercent)}%`
    );
  }
  return parts;
}

// =============================================================================
// AUTHORITATIVE ASSIGNMENT & LOCK TRANSACTIONS
// =============================================================================

export type CardTxResult<TExtra = object> =
  | ({ readonly ok: true; readonly nextInventory: PlayerInventoryState } & TExtra)
  | {
      readonly ok: false;
      readonly code:
        | 'CARD_NOT_FOUND'
        | 'RIDER_NOT_FOUND'
        | 'RIDER_NOT_OWNED'
        | 'CLASS_MISMATCH'
        | 'CARD_ALREADY_ASSIGNED'
        | 'MAX_LEVEL'
        | 'MAX_RANK'
        | 'INSUFFICIENT_RESOURCES'
        | 'INVALID_MATERIALS'
        | 'CANNOT_CONSUME_SELF'
        | 'DUPLICATE_MISMATCH'
        | 'CARD_LOCKED'
        | 'CARD_EQUIPPED'
        | 'NO_DUPLICATES';
      readonly message: string;
      readonly nextInventory: PlayerInventoryState;
    };

export function equipSignatureCard(
  inventory: PlayerInventoryState,
  roster: PlayerRosterSaveData,
  instanceId: string,
  riderId: string,
  options?: { readonly allowTransfer?: boolean }
): CardTxResult<{ readonly transferredFromRiderId: string | null; readonly replacedInstanceId: string | null }> {
  const cards = inventory.signatureCardInstances ?? {};
  const instance = cards[instanceId];
  if (!instance) {
    return {
      ok: false,
      code: 'CARD_NOT_FOUND',
      message: 'Signature Card instance not found.',
      nextInventory: inventory,
    };
  }
  const cardDef = getSignatureCardById(instance.cardId);
  if (!cardDef) {
    return {
      ok: false,
      code: 'CARD_NOT_FOUND',
      message: 'Signature Card definition missing.',
      nextInventory: inventory,
    };
  }
  const canonicalRiderId = resolveCanonicalRiderId(riderId);
  const riderDef = RIDER_BY_ID[canonicalRiderId];
  if (!riderDef) {
    return {
      ok: false,
      code: 'RIDER_NOT_FOUND',
      message: 'Target Rider not found.',
      nextInventory: inventory,
    };
  }
  const riderRec = roster.ownedRiders[canonicalRiderId];
  if (!riderRec || riderRec.ownershipStatus !== 'OWNED') {
    return {
      ok: false,
      code: 'RIDER_NOT_OWNED',
      message: 'Cannot equip a Signature Card to an unowned Rider.',
      nextInventory: inventory,
    };
  }

  // Strict Combat Class enforcement inside authoritative transaction layer.
  const compat = checkCardCompatibility(cardDef, riderDef);
  if (!compat.compatible) {
    return {
      ok: false,
      code: 'CLASS_MISMATCH',
      message: compat.reasonEn ?? 'Rider Combat Class is incompatible with this card.',
      nextInventory: inventory,
    };
  }

  const prevOwner = instance.assignedRiderId
    ? resolveCanonicalRiderId(instance.assignedRiderId)
    : null;
  if (prevOwner && prevOwner !== canonicalRiderId && !options?.allowTransfer) {
    return {
      ok: false,
      code: 'CARD_ALREADY_ASSIGNED',
      message: `This card is currently equipped on ${RIDER_BY_ID[prevOwner]?.name ?? prevOwner}. Confirm transfer first.`,
      nextInventory: inventory,
    };
  }

  const nextCards: Record<string, SignatureCardInstance> = { ...cards };
  let replacedInstanceId: string | null = null;

  // Enforce max 1 Signature Card per Rider: unassign whatever the target Rider currently holds.
  for (const [id, existing] of Object.entries(nextCards)) {
    if (
      id !== instanceId &&
      existing.assignedRiderId &&
      resolveCanonicalRiderId(existing.assignedRiderId) === canonicalRiderId
    ) {
      replacedInstanceId = id;
      nextCards[id] = { ...existing, assignedRiderId: null };
    }
  }

  // Assign target card (preserving level, currentExp, rank, locked, acquisition info).
  nextCards[instanceId] = {
    ...instance,
    assignedRiderId: canonicalRiderId,
  };

  return {
    ok: true,
    nextInventory: {
      ...inventory,
      signatureCardInstances: nextCards,
    },
    transferredFromRiderId: prevOwner && prevOwner !== canonicalRiderId ? prevOwner : null,
    replacedInstanceId,
  };
}

export function unequipSignatureCard(
  inventory: PlayerInventoryState,
  instanceId: string
): CardTxResult {
  const cards = inventory.signatureCardInstances ?? {};
  const instance = cards[instanceId];
  if (!instance) {
    return {
      ok: false,
      code: 'CARD_NOT_FOUND',
      message: 'Signature Card instance not found.',
      nextInventory: inventory,
    };
  }
  return {
    ok: true,
    nextInventory: {
      ...inventory,
      signatureCardInstances: {
        ...cards,
        [instanceId]: { ...instance, assignedRiderId: null },
      },
    },
  };
}

export function setSignatureCardLock(
  inventory: PlayerInventoryState,
  instanceId: string,
  locked: boolean
): CardTxResult {
  const cards = inventory.signatureCardInstances ?? {};
  const instance = cards[instanceId];
  if (!instance) {
    return {
      ok: false,
      code: 'CARD_NOT_FOUND',
      message: 'Signature Card instance not found.',
      nextInventory: inventory,
    };
  }
  return {
    ok: true,
    nextInventory: {
      ...inventory,
      signatureCardInstances: {
        ...cards,
        [instanceId]: { ...instance, locked: Boolean(locked) },
      },
    },
  };
}

// =============================================================================
// CARD LEVEL UPGRADE & RANK UP TRANSACTIONS
// =============================================================================

export const CARD_EXP_MATERIAL_VALUES: Readonly<Record<CardExpMaterialId, number>> = Object.freeze({
  card_data_basic: 150,
  card_data_advanced: 600,
  card_data_premium: 2400,
});

export interface CardLevelUpgradePreview {
  readonly expGained: number;
  readonly goldCost: number;
  readonly fromLevel: number;
  readonly toLevel: number;
  readonly fromExp: number;
  readonly toExp: number;
  readonly beforeStats: SignatureCardStatVector;
  readonly afterStats: SignatureCardStatVector;
}

export function previewSignatureCardLevelUpgrade(
  instance: SignatureCardInstance,
  materials: Partial<Record<CardExpMaterialId, number>>
): CardLevelUpgradePreview | null {
  const def = getSignatureCardById(instance.cardId);
  if (!def) return null;
  let expGained = 0;
  for (const [id, rawQty] of Object.entries(materials)) {
    const val = CARD_EXP_MATERIAL_VALUES[id as CardExpMaterialId];
    if (!val || typeof rawQty !== 'number' || !Number.isFinite(rawQty) || rawQty <= 0) continue;
    expGained += val * Math.floor(rawQty);
  }
  const fromLevel = normalizeSignatureCardLevel(instance.level);
  const fromExp = fromLevel >= CARD_PROGRESSION_CONFIG.maxLevel ? 0 : Math.max(0, Math.floor(instance.currentExp));
  let level = fromLevel;
  let exp = fromExp + expGained;
  while (level < CARD_PROGRESSION_CONFIG.maxLevel) {
    const req = getCardExpRequiredForNextLevel(level);
    if (exp >= req) {
      exp -= req;
      level += 1;
    } else {
      break;
    }
  }
  if (level >= CARD_PROGRESSION_CONFIG.maxLevel) {
    exp = 0;
  }
  return {
    expGained,
    goldCost: expGained * CARD_PROGRESSION_CONFIG.goldPerExp,
    fromLevel,
    toLevel: level,
    fromExp,
    toExp: exp,
    beforeStats: calculateSignatureCardBaseStats(def, fromLevel),
    afterStats: calculateSignatureCardBaseStats(def, level),
  };
}

export function upgradeSignatureCardLevel(
  inventory: PlayerInventoryState,
  instanceId: string,
  materials: Partial<Record<CardExpMaterialId, number>>
): CardTxResult<{ readonly preview: CardLevelUpgradePreview }> {
  const cards = inventory.signatureCardInstances ?? {};
  const instance = cards[instanceId];
  if (!instance) {
    return { ok: false, code: 'CARD_NOT_FOUND', message: 'Signature Card not found.', nextInventory: inventory };
  }
  if (normalizeSignatureCardLevel(instance.level) >= CARD_PROGRESSION_CONFIG.maxLevel) {
    return { ok: false, code: 'MAX_LEVEL', message: 'Card is already at max level.', nextInventory: inventory };
  }
  const sanitized: Partial<Record<CardExpMaterialId, number>> = {};
  let totalCount = 0;
  for (const [matId, rawQty] of Object.entries(materials)) {
    const qty = typeof rawQty === 'number' && Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;
    if (qty <= 0) continue;
    if (!CARD_EXP_MATERIAL_VALUES[matId as CardExpMaterialId]) {
      return { ok: false, code: 'INVALID_MATERIALS', message: `Unsupported material: ${matId}.`, nextInventory: inventory };
    }
    const owned = Math.max(0, Math.floor(inventory.items[matId] ?? 0));
    if (owned < qty) {
      return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: `Insufficient ${matId}.`, nextInventory: inventory };
    }
    sanitized[matId as CardExpMaterialId] = qty;
    totalCount += qty;
  }
  if (totalCount === 0) {
    return { ok: false, code: 'INVALID_MATERIALS', message: 'Select at least 1 Card Data material.', nextInventory: inventory };
  }
  const preview = previewSignatureCardLevelUpgrade(instance, sanitized);
  if (!preview || preview.expGained <= 0) {
    return { ok: false, code: 'INVALID_MATERIALS', message: 'No valid EXP gained.', nextInventory: inventory };
  }
  if (inventory.gold < preview.goldCost) {
    return {
      ok: false,
      code: 'INSUFFICIENT_RESOURCES',
      message: `Requires ${preview.goldCost.toLocaleString()} Gold.`,
      nextInventory: inventory,
    };
  }

  const nextItems = { ...inventory.items };
  for (const [matId, qty] of Object.entries(sanitized)) {
    if (!qty) continue;
    nextItems[matId] = Math.max(0, Math.floor((nextItems[matId] ?? 0) - qty));
  }

  const nextCards: Record<string, SignatureCardInstance> = {
    ...cards,
    [instanceId]: {
      ...instance,
      level: preview.toLevel,
      currentExp: preview.toExp,
    },
  };

  return {
    ok: true,
    preview,
    nextInventory: {
      ...inventory,
      gold: inventory.gold - preview.goldCost,
      items: nextItems,
      signatureCardInstances: nextCards,
    },
  };
}

export function rankUpSignatureCard(
  inventory: PlayerInventoryState,
  targetInstanceId: string,
  sacrificeInstanceIds: readonly string[]
): CardTxResult<{ readonly newRank: number; readonly consumedCount: number }> {
  const cards = inventory.signatureCardInstances ?? {};
  const target = cards[targetInstanceId];
  if (!target) {
    return { ok: false, code: 'CARD_NOT_FOUND', message: 'Target Signature Card not found.', nextInventory: inventory };
  }
  const curRank = normalizeSignatureCardRank(target.rank);
  if (curRank >= CARD_PROGRESSION_CONFIG.maxRank) {
    return { ok: false, code: 'MAX_RANK', message: 'Card is already at max rank (R5).', nextInventory: inventory };
  }
  const uniqueSacrifices = Array.from(new Set(sacrificeInstanceIds.filter(Boolean)));
  if (uniqueSacrifices.length === 0) {
    return { ok: false, code: 'NO_DUPLICATES', message: 'Select at least 1 duplicate copy.', nextInventory: inventory };
  }
  const maxUsable = CARD_PROGRESSION_CONFIG.maxRank - curRank;
  const toConsume = uniqueSacrifices.slice(0, maxUsable);

  for (const sacId of toConsume) {
    if (sacId === targetInstanceId) {
      return { ok: false, code: 'CANNOT_CONSUME_SELF', message: 'Cannot consume the card being upgraded.', nextInventory: inventory };
    }
    const sac = cards[sacId];
    if (!sac) {
      return { ok: false, code: 'CARD_NOT_FOUND', message: 'Selected duplicate copy not found.', nextInventory: inventory };
    }
    if (sac.cardId !== target.cardId) {
      return { ok: false, code: 'DUPLICATE_MISMATCH', message: 'Only identical Signature Card copies can be consumed.', nextInventory: inventory };
    }
    if (sac.locked) {
      return { ok: false, code: 'CARD_LOCKED', message: 'Cannot consume a locked Signature Card.', nextInventory: inventory };
    }
    if (sac.assignedRiderId) {
      return { ok: false, code: 'CARD_EQUIPPED', message: 'Unequip the duplicate copy before consuming it.', nextInventory: inventory };
    }
  }

  const nextCards: Record<string, SignatureCardInstance> = { ...cards };
  for (const sacId of toConsume) {
    delete nextCards[sacId];
  }
  const newRank = curRank + toConsume.length;
  nextCards[targetInstanceId] = {
    ...target,
    rank: newRank,
  };

  return {
    ok: true,
    newRank,
    consumedCount: toConsume.length,
    nextInventory: {
      ...inventory,
      signatureCardInstances: nextCards,
    },
  };
}
