/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.4-D0
 * Centralized Skill Resolver (Shared Read-Only Resolution & Scaling Pipeline).
 *
 * Resolution Order:
 *  1. Original Skill Definition (`SKILL_BY_ID` / base Rider skills — immutable)
 *  2. Compatible Form-specific Skill Overrides (`resolveRiderSkills`)
 *  3. Eligible Star Awakening Parameter Overrides (ascending star order, cumulative, replaced once)
 *  4. Skill Level Scaling (linear formula, explicitly mapped & non-protected parameters only)
 *  5. Resolved Skill Parameters (never persisted, zero side effects)
 *
 * Strict scope guarantees (Phase 03.5.4-D3.3 — COMPLETE):
 *  - Registered production mappings: 80 / 80 skills
 *    (Batch 01 complete: Kuuga 4, Agito 4, Ryuki 4, Faiz 4, Blade 4 = 20;
 *     Batch 02 complete: Hibiki 4, Kabuto 4, Den-O 4, Kiva 4, Decade 4 = 20;
 *     Batch 03 complete: W 4, OOO 4, Fourze 4, Wizard 4, Gaim 4 = 20;
 *     Batch 04 complete: Drive 4, Ghost 4, Ex-Aid 4, Build 4, Zi-O 4 = 20).
 *  - Reuses `HYBRID_SKILL_SCALING_CONFIG` and `isParameterProtectedFromSkillScaling` from `./skillLevel`
 *    (zero duplicated growth tables).
 *  - Reuses `AWAKENING_REGISTRY`, `getAwakeningAbilitiesForRider`, `getAwakeningTargetSkillIds`,
 *    and `resolveAwakeningParameters` from `./awakeningDatabase` (zero mutation; PvE default keeps
 *    optional PvP overrides inactive).
 *  - Conditional Awakening effects remain strictly separate in `conditionalEffects[]`.
 *  - Explicitly authorized Special Active/Passive Scaling metadata (Faiz Photon Blood,
 *    Blade Rouse Combination, Kiva Bleeding, Decade Master of Rider Cards,
 *    W Cyclone Acceleration ERES, OOO Core Medal Resonance CRIT Rate,
 *    Wizard The Last Hope post-Death-Prevention recovery, Drive Top Gear ATK/Stack)
 *    remains strictly separate in `conditionalScalingParameters[]` (metadata only; no combat execution).
 *  - ZERO combat execution, ZERO trigger evaluation, ZERO save mutation, ZERO resource consumption.
 */

import {
  RIDER_BY_ID,
  RIDER_FORMS,
  getRiderBaseForm,
  getRiderById,
  normalizeStarLevelValue,
  resolveRiderSkills,
} from '../riderDatabase';
import type {
  PlayerRosterSaveData,
  RiderFormDefinition,
} from '../riderDatabase';
import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  BATCH_03_SKILL_IDS,
  BATCH_04_SKILL_IDS,
  SKILL_BY_ID,
} from '../skillDatabase';
import type {
  SkillDefinition,
  SkillEffectDefinition,
  SkillSlotKey,
  SkillType,
} from '../skillDatabase';
import {
  AWAKENING_REGISTRY,
  getAwakeningAbilitiesForRider,
  getAwakeningTargetSkillIds,
  resolveAwakeningParameters,
} from './awakeningDatabase';
import type {
  AwakeningAbilityDefinition,
  AwakeningGameMode,
  AwakeningImplementationStatus,
  AwakeningParameterMap,
  AwakeningResolutionMode,
  AwakeningValueDelta,
} from './awakeningDatabase';
import {
  DEFAULT_SKILL_LEVEL,
  HYBRID_SKILL_SCALING_CONFIG,
  MAX_SKILL_LEVEL,
  SKILL_LEVEL_SLOTS,
  SLOT_TO_SKILL_TYPE,
  isParameterProtectedFromSkillScaling,
  isValidSkillLevel,
} from './skillLevel';

// =============================================================================
// EXPLICIT PARAMETER MAPPING SCHEMA (EMPTY IN D0; POPULATED IN D1–D4)
// =============================================================================

export type ScalableParameterCategory =
  | 'ATK_DAMAGE_MULTIPLIER'
  | 'DEF_DAMAGE_MULTIPLIER'
  | 'HEALING_AMOUNT'
  | 'SHIELD_AMOUNT'
  | 'PASSIVE_STAT_BONUS'
  | 'PASSIVE_DAMAGE_BONUS'
  | 'BUFF_DEBUFF_STRENGTH';

export type SkillParameterMappingStatus =
  | 'PENDING'
  | 'MAPPED'
  | 'LOCKED_NON_SCALABLE';

export type SpecialScalingFormulaType =
  | 'ADDITIVE_PER_LEVEL_ABOVE_BASE'
  | 'LINEAR_MULTIPLICATIVE_PER_LEVEL';

export type SpecialScalingUnit =
  | 'PERCENT_POINTS'
  | 'ATK_PERCENT_PER_STACK_PER_TICK'
  | 'RECIPIENT_MAX_HP_PERCENT';

export interface SpecialSkillParameterSpec {
  readonly formulaType: SpecialScalingFormulaType;
  /** Baseline value at Skill Level 1 (e.g. 0 pp, or 15% ATK/stack/tick, or 15% Recipient Max HP). */
  readonly baseValue: number;
  /** Additive percentage-point increment per level above Level 1 (for ADDITIVE_PER_LEVEL_ABOVE_BASE). */
  readonly incrementPerLevelAboveBase: number;
  readonly unit: SpecialScalingUnit;
  readonly isConditional: true;
  readonly requiresActiveStatusId: string;
  readonly linkedStatusLifecycle: string;
  readonly noIndependentTimer: true;
  readonly nonStacking: boolean;
  readonly nonRetroactive: true;
  readonly removeOnStatusExpiry: true;
  readonly combinesAdditivelyWithAwakeningParam?: {
    readonly awakeningId: string;
    readonly effectParameterKey: string;
    readonly statusEffectId?: string;
  };
  /** Optional Awakening replacement applied BEFORE linear Skill Level Scaling (no double-counting). */
  readonly replacesBaseWithAwakeningParam?: {
    readonly awakeningId: string;
    readonly effectParameterKey: string;
  };
  readonly tickIntervalSeconds?: number;
  readonly sourceScopedOnly?: boolean;
  readonly doesNotModifyGlobalStatus?: boolean;
  readonly appliesToSourceSkills?: readonly string[];
  readonly conditionLabelEn: string;
  readonly conditionLabelTh: string;
  readonly displayLabelEn?: string;
  readonly displayLabelTh?: string;
  readonly stackLimitParameterKey?: string;
  readonly implementationStatus: 'DEFINED' | 'IMPLEMENTED';
}

export interface SkillParameterMapping {
  readonly skillId: string;
  /** Stable parameter reference key (e.g. 'effects[0].scalingMultiplier'). */
  readonly parameterKey: string;
  /** Must be explicitly true to allow Skill Level Scaling. */
  readonly scalable: boolean;
  readonly category: ScalableParameterCategory;
  /** Default linear growth rate sourced from HYBRID_SKILL_SCALING_CONFIG. */
  readonly defaultGrowthRate: number;
  /** Optional explicit growth-rate override (still blocked for protected parameters). */
  readonly growthRateOverride?: number;
  /** Optional explicit lower/upper bounds applied after linear scaling. */
  readonly minValue?: number;
  readonly maxValue?: number;
  /** Optional explicitly authorized Special Passive Scaling metadata (kept strictly conditional). */
  readonly specialScaling?: SpecialSkillParameterSpec;
  readonly mappingStatus: SkillParameterMappingStatus;
}

export type SkillScalingParameterRegistry = Readonly<
  Record<string, readonly SkillParameterMapping[]>
>;

const GROWTH_RATES = HYBRID_SKILL_SCALING_CONFIG.growthRatePerLevelAboveBase;

function createMapping(
  skillId: string,
  parameterKey: string,
  category: ScalableParameterCategory,
  slotKey: SkillSlotKey
): SkillParameterMapping {
  return Object.freeze({
    skillId,
    parameterKey,
    scalable: true,
    category,
    defaultGrowthRate: GROWTH_RATES[slotKey],
    mappingStatus: 'MAPPED' as const,
  });
}

/**
 * Centralized registry of explicit per-skill scalable parameter mappings.
 *
 * Cumulative registered skills: 80 / 80 (COMPLETE — 20 Riders × 4 skills)
 *  - Phase 03.5.4-D1.1 (Batch 01 / Part 01): Kuuga (4) + Agito (4) = 8 unique skills
 *  - Phase 03.5.4-D1.2 (Batch 01 / Part 02): Ryuki (4) + Faiz (4) = 8 unique skills
 *  - Phase 03.5.4-D1.3 (Batch 01 / Part 03): Blade (4) = 4 unique skills (Batch 01 complete: 20/20)
 *  - Phase 03.5.4-D2.1 (Batch 02 / Part 01): Hibiki (4) + Kabuto (4) = 8 unique skills
 *  - Phase 03.5.4-D2.2 (Batch 02 / Part 02): Den-O (4) + Kiva (4) = 8 unique skills
 *  - Phase 03.5.4-D2.3 (Batch 02 / Part 03): Decade (4) = 4 unique skills (Batch 02 complete: 20/20)
 *  - Phase 03.5.4-D3.1 (Batch 03 / Part 01): W (4) + OOO (4) = 8 unique skills
 *  - Phase 03.5.4-D3.2 (Batch 03 / Part 02): Fourze (4) + Wizard (4) = 8 unique skills
 *  - Phase 03.5.4-D3.3 (Batch 03 / Part 03): Gaim (4) = 4 unique skills (Batch 03 complete: 20/20)
 *  - Phase 03.5.4-D4.1 (Batch 04 / Part 01): Drive (4) + Ghost (4) = 8 unique skills
 *  - Phase 03.5.4-D4.2 (Batch 04 / Part 02): Ex-Aid (4) + Build (4) = 8 unique skills
 *  - Phase 03.5.4-D4.3 (Batch 04 / Part 03): Zi-O (4) = 4 unique skills (Batch 04 complete: 20/20)
 */
export const SKILL_SCALING_PARAMETER_REGISTRY: SkillScalingParameterRegistry =
  Object.freeze({
    // 01. KAMEN RIDER KUUGA
    [BATCH_01_SKILL_IDS.kuuga.basicAttack]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.kuuga.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_01_SKILL_IDS.kuuga.activeSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.kuuga.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.kuuga.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.kuuga.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.kuuga.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.kuuga.passiveSkill,
        'effects[0].flatValue',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // 02. KAMEN RIDER AGITO
    [BATCH_01_SKILL_IDS.agito.basicAttack]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.agito.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_01_SKILL_IDS.agito.activeSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.agito.activeSkill,
        'effects[0].scalingMultiplier',
        'SHIELD_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.agito.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.agito.ultimateSkill,
        'effects[0].scalingMultiplier',
        'DEF_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.agito.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.agito.passiveSkill,
        'effects[0].flatValue',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // 03. KAMEN RIDER RYUKI
    [BATCH_01_SKILL_IDS.ryuki.basicAttack]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.ryuki.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_01_SKILL_IDS.ryuki.activeSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.ryuki.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.ryuki.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.ryuki.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
      createMapping(
        BATCH_01_SKILL_IDS.ryuki.ultimateSkill,
        'effects[1].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.ryuki.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.ryuki.passiveSkill,
        'effects[0].flatValue',
        'PASSIVE_DAMAGE_BONUS',
        'passiveSkill'
      ),
    ]),

    // 04. KAMEN RIDER FAIZ
    [BATCH_01_SKILL_IDS.faiz.basicAttack]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.faiz.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_01_SKILL_IDS.faiz.activeSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.faiz.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.faiz.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.faiz.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.faiz.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_01_SKILL_IDS.faiz.passiveSkill,
        parameterKey: 'conditional.photonBloodCritDamagePoints',
        scalable: true,
        category: 'BUFF_DEBUFF_STRENGTH' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        mappingStatus: 'MAPPED' as const,
        specialScaling: Object.freeze({
          formulaType: 'ADDITIVE_PER_LEVEL_ABOVE_BASE' as const,
          baseValue: 0,
          incrementPerLevelAboveBase: 2,
          unit: 'PERCENT_POINTS' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'SPD_UP',
          linkedStatusLifecycle: 'Photon Blood',
          noIndependentTimer: true as const,
          nonStacking: true as const,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          combinesAdditivelyWithAwakeningParam: Object.freeze({
            awakeningId: 'awk_heisei_04_faiz_05_overcharged_photon',
            effectParameterKey: 'bonusCritDamagePoints',
            statusEffectId: 'CRIT_DMG_UP',
          }),
          conditionLabelEn: 'While Photon Blood is active (non-retroactive)',
          conditionLabelTh: 'เมื่อ Photon Blood ทำงานอยู่ (ไม่มีผลย้อนหลัง)',
          displayLabelEn: 'CRIT DMG Bonus',
          displayLabelTh: 'โบนัส CRIT DMG',
          implementationStatus: 'DEFINED' as const,
        }),
      }),
    ]),

    // 05. KAMEN RIDER BLADE
    [BATCH_01_SKILL_IDS.blade.basicAttack]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.blade.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_01_SKILL_IDS.blade.activeSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.blade.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.blade.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_01_SKILL_IDS.blade.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
      createMapping(
        BATCH_01_SKILL_IDS.blade.ultimateSkill,
        'effects[0].perStackScalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_01_SKILL_IDS.blade.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_01_SKILL_IDS.blade.passiveSkill,
        parameterKey: 'conditional.rouseStackAtkBonusPointsPerStack',
        scalable: true,
        category: 'PASSIVE_STAT_BONUS' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        mappingStatus: 'MAPPED' as const,
        specialScaling: Object.freeze({
          formulaType: 'ADDITIVE_PER_LEVEL_ABOVE_BASE' as const,
          baseValue: 0,
          incrementPerLevelAboveBase: 0.2,
          unit: 'PERCENT_POINTS' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'ROUSE_STACK',
          linkedStatusLifecycle: 'Rouse Stack',
          noIndependentTimer: true as const,
          nonStacking: true as const,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          stackLimitParameterKey: 'effects[0].stackLimit',
          displayLabelEn: 'ATK Bonus / Rouse Stack',
          displayLabelTh: 'โบนัส ATK / สแต็ก Rouse',
          conditionLabelEn: 'Per current Rouse Stack (0 stacks = 0%; non-retroactive)',
          conditionLabelTh: 'ตามจำนวนสแต็ก Rouse ปัจจุบัน (0 สแต็ก = 0%; ไม่มีผลย้อนหลัง)',
          implementationStatus: 'DEFINED' as const,
        }),
      }),
    ]),

    // 06. KAMEN RIDER HIBIKI
    [BATCH_02_SKILL_IDS.hibiki.basicAttack]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.hibiki.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_02_SKILL_IDS.hibiki.activeSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.hibiki.activeSkill,
        'effects[0].scalingMultiplier',
        'HEALING_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.hibiki.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.hibiki.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.hibiki.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.hibiki.passiveSkill,
        'effects[0].healingBonusPoints',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // 07. KAMEN RIDER KABUTO
    [BATCH_02_SKILL_IDS.kabuto.basicAttack]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kabuto.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_02_SKILL_IDS.kabuto.activeSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kabuto.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.kabuto.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kabuto.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.kabuto.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kabuto.passiveSkill,
        'effects[0].damageDealtBonusPoints',
        'PASSIVE_DAMAGE_BONUS',
        'passiveSkill'
      ),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 02 / PART 02 — DEN-O & KIVA (Phase 03.5.4-D2.2) — 8 skills
    // -------------------------------------------------------------------------

    // 08. Kamen Rider Den-O (SSR · FORCE · SUPPORT)
    [BATCH_02_SKILL_IDS.denO.basicAttack]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.denO.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_02_SKILL_IDS.denO.activeSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.denO.activeSkill,
        'effects[0].flatValue',
        'BUFF_DEBUFF_STRENGTH',
        'activeSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.denO.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.denO.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.denO.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.denO.passiveSkill,
        'effects[0].damageDealtBonusPoints',
        'PASSIVE_DAMAGE_BONUS',
        'passiveSkill'
      ),
    ]),

    // 09. Kamen Rider Kiva (SR · MYSTIC · DPS)
    [BATCH_02_SKILL_IDS.kiva.basicAttack]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kiva.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_02_SKILL_IDS.kiva.activeSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kiva.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.kiva.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.kiva.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.kiva.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_02_SKILL_IDS.kiva.passiveSkill,
        parameterKey: 'conditional.kivaBleedDamagePercentPerStackPerTick',
        scalable: true,
        category: 'PASSIVE_DAMAGE_BONUS' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        specialScaling: Object.freeze({
          formulaType: 'LINEAR_MULTIPLICATIVE_PER_LEVEL' as const,
          baseValue: 15,
          incrementPerLevelAboveBase: 0,
          unit: 'ATK_PERCENT_PER_STACK_PER_TICK' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'BLEED',
          linkedStatusLifecycle: 'KIVA_SOURCE_BLEED_STACK',
          noIndependentTimer: true as const,
          nonStacking: false,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          tickIntervalSeconds: 2,
          sourceScopedOnly: true,
          doesNotModifyGlobalStatus: true,
          appliesToSourceSkills: Object.freeze([
            BATCH_02_SKILL_IDS.kiva.basicAttack,
            BATCH_02_SKILL_IDS.kiva.activeSkill,
          ]),
          conditionLabelEn:
            'Kiva-applied Bleeding stacks only (Basic & Active); global Bleeding & other Riders unaffected',
          conditionLabelTh:
            'เฉพาะ Bleeding จาก Kiva (โจมตีปกติและสกิลแอคทีฟ) ไม่กระทบ Bleeding กลางหรือไรเดอร์อื่น',
          displayLabelEn: 'Kiva Bleeding DMG / Stack',
          displayLabelTh: 'ดาเมจ Bleeding ของ Kiva / สแต็ก',
          stackLimitParameterKey: 'effects[0].stackLimit',
          implementationStatus: 'DEFINED' as const,
        }),
        mappingStatus: 'MAPPED' as const,
      }),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 02 / PART 03 — DECADE (Phase 03.5.4-D2.3) — 4 skills (Batch 02 Complete: 20/20)
    // -------------------------------------------------------------------------

    // 10. Kamen Rider Decade (UR · COSMIC · DPS)
    [BATCH_02_SKILL_IDS.decade.basicAttack]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.decade.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_02_SKILL_IDS.decade.activeSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.decade.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.decade.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_02_SKILL_IDS.decade.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_02_SKILL_IDS.decade.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_02_SKILL_IDS.decade.passiveSkill,
        parameterKey: 'conditional.riderCardDirectDamageBonusPointsPerStack',
        scalable: true,
        category: 'PASSIVE_DAMAGE_BONUS' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        specialScaling: Object.freeze({
          formulaType: 'ADDITIVE_PER_LEVEL_ABOVE_BASE' as const,
          baseValue: 0,
          incrementPerLevelAboveBase: 0.3,
          unit: 'PERCENT_POINTS' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'DECADE_RIDER_CARD',
          linkedStatusLifecycle: 'DECADE_RIDER_CARD_STACK',
          noIndependentTimer: true as const,
          nonStacking: false,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          sourceScopedOnly: true,
          conditionLabelEn:
            'Direct DMG only per active combat Rider Card stack (0–3, max 4 at ★3+); excludes DoT & inventory cards',
          conditionLabelTh:
            'เฉพาะดาเมจตรงตามจำนวน Rider Card ในการต่อสู้ (0–3, สูงสุด 4 ที่ ★3+) ไม่รวม DoT และการ์ดในคลัง',
          displayLabelEn: 'Direct DMG / Rider Card',
          displayLabelTh: 'ดาเมจตรง / Rider Card',
          stackLimitParameterKey: 'effects[0].stackLimit',
          implementationStatus: 'DEFINED' as const,
        }),
        mappingStatus: 'MAPPED' as const,
      }),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 03 / PART 01 — W & OOO (Phase 03.5.4-D3.1) — 8 skills
    // -------------------------------------------------------------------------

    // 11. Kamen Rider W (SSR · NATURE · SUPPORT)
    [BATCH_03_SKILL_IDS.w.basicAttack]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.w.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_03_SKILL_IDS.w.activeSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_03_SKILL_IDS.w.activeSkill,
        parameterKey: 'conditional.cycloneAccelerationEffectResPoints',
        scalable: true,
        category: 'BUFF_DEBUFF_STRENGTH' as const,
        defaultGrowthRate: GROWTH_RATES.activeSkill,
        specialScaling: Object.freeze({
          formulaType: 'ADDITIVE_PER_LEVEL_ABOVE_BASE' as const,
          baseValue: 0,
          incrementPerLevelAboveBase: 2,
          unit: 'PERCENT_POINTS' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'SPD_UP',
          linkedStatusLifecycle: 'CYCLONE_ACCELERATION_BUFF',
          noIndependentTimer: true as const,
          nonStacking: true,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          conditionLabelEn:
            'While Cyclone Acceleration SPD Up buff is active on eligible living allies (incl. W)',
          conditionLabelTh:
            'ขณะที่บัฟ SPD Up ของ Cyclone Acceleration ทำงานอยู่กับพันธมิตรที่ยังมีชีวิต (รวม W)',
          displayLabelEn: 'Additional Team Effect RES',
          displayLabelTh: 'ต้านทานสถานะทีมเพิ่มเติม',
          implementationStatus: 'DEFINED' as const,
        }),
        mappingStatus: 'MAPPED' as const,
      }),
    ]),
    [BATCH_03_SKILL_IDS.w.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.w.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.w.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.w.passiveSkill,
        'effects[0].effectHitRateBonusPoints',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // 12. Kamen Rider OOO (SSR · NATURE · DPS)
    [BATCH_03_SKILL_IDS.ooo.basicAttack]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.ooo.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_03_SKILL_IDS.ooo.activeSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.ooo.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.ooo.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.ooo.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.ooo.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_03_SKILL_IDS.ooo.passiveSkill,
        parameterKey: 'conditional.coreMedalCritRatePointsPerStack',
        scalable: true,
        category: 'PASSIVE_STAT_BONUS' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        specialScaling: Object.freeze({
          formulaType: 'ADDITIVE_PER_LEVEL_ABOVE_BASE' as const,
          baseValue: 0,
          incrementPerLevelAboveBase: 0.2,
          unit: 'PERCENT_POINTS' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'OOO_CORE_MEDAL',
          linkedStatusLifecycle: 'OOO_CORE_MEDAL_STACK',
          noIndependentTimer: true as const,
          nonStacking: false,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          sourceScopedOnly: true,
          conditionLabelEn:
            'Per active Core Medal stack (0–3, max 4 at ★3+); separate from Ultimate Awakening CRIT Rate',
          conditionLabelTh:
            'ต่อจำนวน Core Medal ที่สะสมอยู่ (0–3, สูงสุด 4 ที่ ★3+) แยกจาก CRIT Rate ชั่วคราวของอัลติเมท',
          displayLabelEn: 'CRIT Rate / Core Medal',
          displayLabelTh: 'CRIT Rate / Core Medal',
          stackLimitParameterKey: 'effects[0].stackLimit',
          implementationStatus: 'DEFINED' as const,
        }),
        mappingStatus: 'MAPPED' as const,
      }),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 03 / PART 02 — FOURZE & WIZARD (Phase 03.5.4-D3.2) — 8 skills
    // -------------------------------------------------------------------------

    // 13. Kamen Rider Fourze (SR · TECH · TANK)
    [BATCH_03_SKILL_IDS.fourze.basicAttack]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.fourze.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_03_SKILL_IDS.fourze.activeSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.fourze.activeSkill,
        'effects[0].scalingMultiplier',
        'SHIELD_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.fourze.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.fourze.ultimateSkill,
        'effects[0].scalingMultiplier',
        'DEF_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.fourze.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.fourze.passiveSkill,
        'effects[0].flatValue',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // 14. Kamen Rider Wizard (SSR · FORCE · SUPPORT)
    [BATCH_03_SKILL_IDS.wizard.basicAttack]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.wizard.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_03_SKILL_IDS.wizard.activeSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.wizard.activeSkill,
        'effects[0].scalingMultiplier',
        'HEALING_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.wizard.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.wizard.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.wizard.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_03_SKILL_IDS.wizard.passiveSkill,
        parameterKey: 'conditional.deathPreventionRecoveryMaxHpPercent',
        scalable: true,
        category: 'HEALING_AMOUNT' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        specialScaling: Object.freeze({
          formulaType: 'LINEAR_MULTIPLICATIVE_PER_LEVEL' as const,
          baseValue: 15,
          incrementPerLevelAboveBase: 0,
          unit: 'RECIPIENT_MAX_HP_PERCENT' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'DEATH_PREVENTION',
          linkedStatusLifecycle: 'WIZARD_LAST_HOPE_DEATH_PREVENTION',
          noIndependentTimer: true as const,
          nonStacking: true as const,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          sourceScopedOnly: true,
          replacesBaseWithAwakeningParam: Object.freeze({
            awakeningId: 'awk_heisei_14_wizard_05_final_hope',
            effectParameterKey: 'recoveryMaxHpPercent',
          }),
          conditionLabelEn:
            '1× shared team/battle · Wizard alive · HP→1 first · recipient Max HP · no revive/invulnerability · before Ghost Undying Soul',
          conditionLabelTh:
            'ใช้ร่วมกันทั้งทีม 1 ครั้ง/การต่อสู้ · Wizard ยังมีชีวิต · HP→1 ก่อน · Max HP ผู้รับผล · ไม่ชุบชีวิต/ไม่อมตะ · ก่อน Undying Soul ของ Ghost',
          displayLabelEn: 'Death Prevention Recovery',
          displayLabelTh: 'ฟื้นฟูหลังป้องกันความตาย',
          implementationStatus: 'DEFINED' as const,
        }),
        mappingStatus: 'MAPPED' as const,
      }),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 03 / PART 03 — GAIM (Phase 03.5.4-D3.3) — 4 skills (Batch 03: 20/20)
    // -------------------------------------------------------------------------

    // 15. Kamen Rider Gaim (SSR · NATURE · TANK)
    [BATCH_03_SKILL_IDS.gaim.basicAttack]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.gaim.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_03_SKILL_IDS.gaim.activeSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.gaim.activeSkill,
        'effects[0].flatValue',
        'BUFF_DEBUFF_STRENGTH',
        'activeSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.gaim.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.gaim.ultimateSkill,
        'effects[0].scalingMultiplier',
        'DEF_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_03_SKILL_IDS.gaim.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_03_SKILL_IDS.gaim.passiveSkill,
        'effects[0].perStackDefBonusPoints',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 04 / PART 01 — DRIVE & GHOST (Phase 03.5.4-D4.1) — 8 skills
    // -------------------------------------------------------------------------

    // 16. Kamen Rider Drive (SSR · TECH · DPS)
    [BATCH_04_SKILL_IDS.drive.basicAttack]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.drive.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_04_SKILL_IDS.drive.activeSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.drive.activeSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'activeSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.drive.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.drive.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.drive.passiveSkill]: Object.freeze([
      Object.freeze({
        skillId: BATCH_04_SKILL_IDS.drive.passiveSkill,
        parameterKey: 'conditional.gearStackAtkBonusPointsPerStack',
        scalable: true,
        category: 'PASSIVE_STAT_BONUS' as const,
        defaultGrowthRate: GROWTH_RATES.passiveSkill,
        specialScaling: Object.freeze({
          formulaType: 'ADDITIVE_PER_LEVEL_ABOVE_BASE' as const,
          baseValue: 0,
          incrementPerLevelAboveBase: 0.3,
          unit: 'PERCENT_POINTS' as const,
          isConditional: true as const,
          requiresActiveStatusId: 'DRIVE_GEAR_STACK',
          linkedStatusLifecycle: 'DRIVE_GEAR_STACK',
          noIndependentTimer: true as const,
          nonStacking: false,
          nonRetroactive: true as const,
          removeOnStatusExpiry: true as const,
          sourceScopedOnly: true,
          stackLimitParameterKey: 'effects[0].stackLimit',
          conditionLabelEn:
            'Per current Gear Stack (0–5, max 6 at ★3+; 0 stacks = 0%; non-retroactive; SPD stays +5%/stack)',
          conditionLabelTh:
            'ต่อจำนวน Gear Stack ปัจจุบัน (0–5, สูงสุด 6 ที่ ★3+; 0 สแต็ก = 0%; ไม่มีผลย้อนหลัง; SPD คงที่ +5%/สแต็ก)',
          displayLabelEn: 'ATK Bonus / Gear Stack',
          displayLabelTh: 'โบนัส ATK / Gear Stack',
          implementationStatus: 'DEFINED' as const,
        }),
        mappingStatus: 'MAPPED' as const,
      }),
    ]),

    // 17. Kamen Rider Ghost (SR · FORCE · SUPPORT)
    [BATCH_04_SKILL_IDS.ghost.basicAttack]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ghost.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_04_SKILL_IDS.ghost.activeSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ghost.activeSkill,
        'effects[0].scalingMultiplier',
        'HEALING_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.ghost.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ghost.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.ghost.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ghost.passiveSkill,
        'effects[0].scalingMultiplier',
        'HEALING_AMOUNT',
        'passiveSkill'
      ),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 04 / PART 02 — EX-AID & BUILD (Phase 03.5.4-D4.2) — 8 skills
    // -------------------------------------------------------------------------

    // 18. Kamen Rider Ex-Aid (SSR · TECH · SUPPORT)
    [BATCH_04_SKILL_IDS.exAid.basicAttack]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.exAid.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_04_SKILL_IDS.exAid.activeSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.exAid.activeSkill,
        'effects[0].scalingMultiplier',
        'HEALING_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.exAid.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.exAid.ultimateSkill,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.exAid.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.exAid.passiveSkill,
        'effects[0].healingBonusPoints',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // 19. Kamen Rider Build (SSR · TECH · TANK)
    [BATCH_04_SKILL_IDS.build.basicAttack]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.build.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_04_SKILL_IDS.build.activeSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.build.activeSkill,
        'effects[0].scalingMultiplier',
        'SHIELD_AMOUNT',
        'activeSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.build.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.build.ultimateSkill,
        'effects[0].scalingMultiplier',
        'DEF_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.build.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.build.passiveSkill,
        'effects[0].perStackDamageReductionPoints',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),

    // -------------------------------------------------------------------------
    // BATCH 04 / PART 03 — ZI-O (Phase 03.5.4-D4.3) — 4 skills (Batch 04: 20/20)
    // -------------------------------------------------------------------------

    // 20. Kamen Rider Zi-O (UR · MYSTIC · TANK)
    [BATCH_04_SKILL_IDS.ziO.basicAttack]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ziO.basicAttack,
        'effects[0].scalingMultiplier',
        'ATK_DAMAGE_MULTIPLIER',
        'basicAttack'
      ),
    ]),
    [BATCH_04_SKILL_IDS.ziO.activeSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ziO.activeSkill,
        'effects[1].flatValue',
        'BUFF_DEBUFF_STRENGTH',
        'activeSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.ziO.ultimateSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ziO.ultimateSkill,
        'effects[0].scalingMultiplier',
        'DEF_DAMAGE_MULTIPLIER',
        'ultimateSkill'
      ),
    ]),
    [BATCH_04_SKILL_IDS.ziO.passiveSkill]: Object.freeze([
      createMapping(
        BATCH_04_SKILL_IDS.ziO.passiveSkill,
        'effects[0].perStackDefBonusPoints',
        'PASSIVE_STAT_BONUS',
        'passiveSkill'
      ),
    ]),
  });

export function getRegisteredScaledSkillIds(
  registry: SkillScalingParameterRegistry = SKILL_SCALING_PARAMETER_REGISTRY
): readonly string[] {
  return Object.keys(registry);
}

// =============================================================================
// PROTECTED PARAMETER ENFORCEMENT (EXTENDS skillLevel.ts)
// =============================================================================

const ADDITIONAL_PROTECTED_LEAF_KEYS: ReadonlySet<string> = new Set([
  'internalCooldownSeconds',
  'durationLabel',
  'baseChance',
  'maxStacks',
  'maxStacksPerAbilityExecution',
  'selfReviveRules',
  'deathPreventionRules',
  'targetType',
  'secondaryTargetType',
  'maximumActivations',
  'passiveTrigger',
  'triggerType',
  'activationConditions',
  'conditionParameters',
  'consumesStacks',
  'doesNotConsumeTargetStatus',
  'spdBonusFraction',
  'effectApplicationChance',
  'bonusCritRatePoints',
  'bonusCritDamagePointsPerStack',
  'defIgnorePercent',
  'cleanseCount',
  'effectResistanceBonusPoints',
  'scalingSource',
  'perStackSpdBonusPoints',
  'conditionalDamageBonusFraction',
  'resolutionOrderAfterDeathPrevention',
  'nonRetroactive',
  'excludesDamageOverTime',
  'minRemainingCooldown',
  'affectsUltimateSkill',
  'excludeCaster',
  'autoExecutesOnReady',
  'shieldMultiplier',
  'shieldBonusPercent',
  'directDamageMultiplier',
  'directDamageBonusPercent',
  'blockRateBonusPoints',
]);

const REPLACEMENT_RESOLUTION_MODES: ReadonlySet<AwakeningResolutionMode> = new Set([
  'SKILL_PARAM_REPLACEMENT',
  'STATUS_CHANCE_REPLACEMENT',
  'STATUS_DURATION_REPLACEMENT',
  'STACK_LIMIT_REPLACEMENT',
  'AURA_PARAM_REPLACEMENT',
]);

/** Leaf keys in Awakening `effectParameters` that represent real canonical skill fields. */
const OVERRIDABLE_EFFECT_KEYS: ReadonlySet<string> = new Set([
  'scalingMultiplier',
  'flatValue',
  'activationProbability',
  'durationSeconds',
  'stackLimit',
  'bonusCritRatePoints',
  'defIgnorePercent',
  'actionAdvanceFraction',
  'actionDelayFraction',
  'cooldownReductionSeconds',
  'healingBonusPoints',
  'damageDealtBonusPoints',
  'effectHitRateBonusPoints',
  'effectResistanceBonusPoints',
  'blockRateBonusPoints',
  'cleanseCount',
  'conditionalDamageBonusFraction',
  'perStackScalingMultiplier',
  'perStackDefBonusPoints',
  'perStackSpdBonusPoints',
  'perStackDamageReductionPoints',
  'bonusCritDamagePointsPerStack',
  'cooldownSeconds',
]);

/** Maps declarative Awakening parameter keys onto their canonical SkillEffectDefinition field. */
const AWAKENING_PARAM_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  damageReductionPercent: 'flatValue',
  defBonusPercent: 'flatValue',
  defReductionPercent: 'flatValue',
  spdBonusPercent: 'flatValue',
  atkBonusPercent: 'flatValue',
  secondaryScalingMultiplier: 'scalingMultiplier',
  perHitScalingMultiplier: 'scalingMultiplier',
  conditionalDamageBonusPercent: 'flatValue',
  damageDealtBonusPercent: 'damageDealtBonusPoints',
  critDmgPointsPerStack: 'bonusCritDamagePointsPerStack',
  cleanseLimitPerAlly: 'cleanseCount',
  spdReductionPercent: 'flatValue',
});

function extractLeafParameterKey(parameterKey: string): string {
  const dotIdx = parameterKey.lastIndexOf('.');
  return dotIdx >= 0 ? parameterKey.slice(dotIdx + 1) : parameterKey;
}

function extractEffectIndex(parameterKey: string): number | null {
  const match = /^effects\[(\d+)\]\./.exec(parameterKey);
  if (!match) return null;
  const idx = Number.parseInt(match[1], 10);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

/**
 * Checks whether a parameter reference (top-level or nested `effects[i].key`) is protected
 * from automatic Skill Level Scaling. Reuses `isParameterProtectedFromSkillScaling` from
 * `./skillLevel` and additionally enforces SPD_UP buff/debuff protection when effect context is known.
 */
export function isProtectedSkillParameter(
  parameterKey: string,
  effectContext?: SkillEffectDefinition | null
): boolean {
  const leaf = extractLeafParameterKey(parameterKey);
  if (
    isParameterProtectedFromSkillScaling(parameterKey) ||
    isParameterProtectedFromSkillScaling(leaf) ||
    ADDITIONAL_PROTECTED_LEAF_KEYS.has(leaf)
  ) {
    return true;
  }
  // Protect SPD Bonus and Action Advance strength even when mirrored in `flatValue`
  if (
    leaf === 'flatValue' &&
    effectContext &&
    (effectContext.statusEffectId === 'SPD_UP' ||
      effectContext.statusEffectId === 'SLOW' ||
      effectContext.effectType === 'ACTION_ADVANCE')
  ) {
    return true;
  }
  return false;
}

// =============================================================================
// LINEAR SCALING FORMULA & DISPLAY FORMATTING (REUSES skillLevel.ts RATES)
// =============================================================================

export function getDefaultGrowthRateForSlot(slotKey: SkillSlotKey): number {
  return HYBRID_SKILL_SCALING_CONFIG.growthRatePerLevelAboveBase[slotKey];
}

/**
 * Applies linear Skill Level Scaling without intermediate rounding:
 *   Resolved Value = Awakened Value × [1 + Growth Rate × (Skill Level − 1)]
 * Skill Level 1 always returns the exact awakened value.
 */
export function calculateLinearScaledValue(
  awakenedValue: number,
  growthRate: number,
  skillLevel: number,
  limits?: { minValue?: number; maxValue?: number }
): number {
  if (!Number.isFinite(awakenedValue) || !Number.isFinite(growthRate)) {
    return awakenedValue;
  }
  const safeLevel = isValidSkillLevel(skillLevel)
    ? Math.max(DEFAULT_SKILL_LEVEL, Math.min(MAX_SKILL_LEVEL, skillLevel))
    : DEFAULT_SKILL_LEVEL;

  let resolved =
    safeLevel <= DEFAULT_SKILL_LEVEL
      ? awakenedValue
      : awakenedValue * (1 + growthRate * (safeLevel - 1));

  if (typeof limits?.minValue === 'number' && Number.isFinite(limits.minValue)) {
    resolved = Math.max(limits.minValue, resolved);
  }
  if (typeof limits?.maxValue === 'number' && Number.isFinite(limits.maxValue)) {
    resolved = Math.min(limits.maxValue, resolved);
  }
  return resolved;
}

/**
 * Formats a numeric percentage (e.g. `127`, `139.7`, `29.92`) cleanly for display
 * without modifying the underlying full-precision calculation value.
 */
export function formatScaledPercentage(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '0%';
  const factor = 10 ** Math.max(0, Math.min(4, maxDecimals));
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return `${rounded}%`;
}

/** Formats a decimal multiplier (e.g. `1.397`) as a percentage string (`139.7%`). */
export function formatMultiplierAsPercent(multiplier: number, maxDecimals = 2): string {
  return formatScaledPercentage(multiplier * 100, maxDecimals);
}

// =============================================================================
// RESOLVED SKILL OUTPUT TYPES
// =============================================================================

export type ResolvedParameterValue = string | number | boolean | null;
export type ResolvedParameterMap = Readonly<Record<string, ResolvedParameterValue>>;

export type ResolvedParameterStatus =
  | 'SCALED'
  | 'AWAKENED_ONLY'
  | 'PROTECTED'
  | 'UNMAPPED'
  | 'UNCHANGED';

export interface ResolvedSkillParameterEntry {
  readonly parameterKey: string;
  readonly originalValue: ResolvedParameterValue;
  readonly awakenedValue: ResolvedParameterValue;
  readonly resolvedValue: ResolvedParameterValue;
  readonly isProtected: boolean;
  readonly hasAwakeningOverride: boolean;
  readonly isScaled: boolean;
  readonly hasLevelImprovement: boolean;
  readonly scalingCategory: ScalableParameterCategory | null;
  readonly growthRateApplied: number | null;
  readonly status: ResolvedParameterStatus;
}

export interface AppliedAwakeningRecord {
  readonly awakeningId: string;
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly displayName: string;
  readonly description: string;
  readonly resolutionMode: AwakeningResolutionMode | null;
  readonly implementationStatus: AwakeningImplementationStatus;
  readonly role: 'PARAMETER_OVERRIDE' | 'CONDITIONAL_EFFECT';
  readonly replacedParameterKeys: readonly string[];
  readonly overrideAppliedForMode: boolean;
}

export interface ResolvedConditionalAwakeningEffect {
  readonly awakeningId: string;
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly displayName: string;
  readonly description: string;
  readonly awakeningCategory: AwakeningAbilityDefinition['awakeningCategory'];
  readonly resolutionMode: AwakeningResolutionMode | null;
  readonly triggerType: AwakeningAbilityDefinition['triggerType'];
  readonly conditionParameters: AwakeningParameterMap;
  readonly effectParameters: AwakeningParameterMap;
  readonly displayComparison: readonly AwakeningValueDelta[];
  readonly implementationStatus: AwakeningImplementationStatus;
}

export interface ResolvedConditionalScalingParameter {
  readonly parameterKey: string;
  readonly category: ScalableParameterCategory;
  readonly formulaType: SpecialScalingFormulaType;
  readonly unit: SpecialScalingUnit;
  readonly baseValue: number;
  readonly awakenedBaseValue?: number;
  readonly incrementPerLevelAboveBase: number;
  readonly levelScaledBonus: number;
  readonly awakeningBonus: number;
  readonly awakeningId: string | null;
  readonly combinedValue: number;
  readonly requiresActiveStatusId: string;
  readonly linkedStatusLifecycle: string;
  readonly noIndependentTimer: true;
  readonly nonStacking: boolean;
  readonly nonRetroactive: true;
  readonly removeOnStatusExpiry: true;
  readonly tickIntervalSeconds?: number;
  readonly sourceScopedOnly?: boolean;
  readonly doesNotModifyGlobalStatus?: boolean;
  readonly appliesToSourceSkills?: readonly string[];
  readonly conditionLabelEn: string;
  readonly conditionLabelTh: string;
  readonly displayLabelEn?: string;
  readonly displayLabelTh?: string;
  readonly resolvedMaxStacks?: number | null;
  readonly maxStackCombinedValue?: number | null;
  readonly implementationStatus: 'DEFINED' | 'IMPLEMENTED';
}

export type SkillScalingMappingStatus = 'PENDING' | 'PARTIAL' | 'MAPPED';

export interface ResolvedSkillData {
  readonly skillId: string;
  readonly skillName: string;
  readonly skillType: SkillType;
  readonly slotKey: SkillSlotKey;
  readonly collectibleId: string;
  readonly baseRiderId: string;
  readonly formId: string | null;
  readonly inheritsFromParent: boolean;
  readonly isIndependentVariant: boolean;
  readonly skillLevel: number;
  readonly starLevel: number;
  readonly gameMode: AwakeningGameMode;
  readonly growthRateForSlot: number;
  readonly originalSkill: SkillDefinition;
  readonly originalParameters: ResolvedParameterMap;
  readonly awakenedParameters: ResolvedParameterMap;
  readonly scaledParameters: ResolvedParameterMap;
  readonly parameterEntries: readonly ResolvedSkillParameterEntry[];
  readonly protectedParameters: ResolvedParameterMap;
  readonly appliedAwakenings: readonly AppliedAwakeningRecord[];
  readonly conditionalEffects: readonly ResolvedConditionalAwakeningEffect[];
  readonly conditionalScalingParameters: readonly ResolvedConditionalScalingParameter[];
  readonly scalingMappingStatus: SkillScalingMappingStatus;
  readonly combatImplementationStatus: 'BASE_ONLY' | 'AWAKENING_PENDING' | 'IMPLEMENTED';
  readonly hasAnyAwakeningOverride: boolean;
  readonly hasAnyConditionalEffect: boolean;
  readonly hasAnyScalingImprovement: boolean;
}

export interface ResolveSkillOptions {
  readonly formId?: string | null;
  readonly starLevel?: number;
  readonly skillLevel?: number;
  readonly gameMode?: AwakeningGameMode;
  /** Optional isolated Awakening registry override (defaults to AWAKENING_REGISTRY). */
  readonly awakeningRegistry?: readonly AwakeningAbilityDefinition[];
  /** Optional isolated scaling mapping fixture (defaults to SKILL_SCALING_PARAMETER_REGISTRY). */
  readonly scalingMappings?: SkillScalingParameterRegistry;
}

// =============================================================================
// INTERNAL EXTRACTION & AWAKENING MATCHING HELPERS
// =============================================================================

function extractOriginalSkillParameters(skill: SkillDefinition): Record<string, ResolvedParameterValue> {
  const params: Record<string, ResolvedParameterValue> = {};

  if (typeof skill.cooldownSeconds === 'number') {
    params.cooldownSeconds = skill.cooldownSeconds;
  }
  if (typeof skill.initialCooldownSeconds === 'number') {
    params.initialCooldownSeconds = skill.initialCooldownSeconds;
  }
  if (typeof skill.internalCooldownSeconds === 'number') {
    params.internalCooldownSeconds = skill.internalCooldownSeconds;
  }
  if (typeof skill.maximumActivations === 'number') {
    params.maximumActivations = skill.maximumActivations;
  }
  params.targetType = skill.targetType;
  if (skill.secondaryTargetType) {
    params.secondaryTargetType = skill.secondaryTargetType;
  }
  if (skill.passiveTrigger) {
    params.passiveTrigger = skill.passiveTrigger;
  }

  skill.effects.forEach((eff, idx) => {
    const prefix = `effects[${idx}].`;
    const record = eff as unknown as Record<string, unknown>;
    for (const key of OVERRIDABLE_EFFECT_KEYS) {
      const value = record[key];
      if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
        params[`${prefix}${key}`] = value;
      }
    }
    if (eff.statusEffectId) {
      params[`${prefix}statusEffectId`] = eff.statusEffectId;
    }
    if (typeof eff.hitCount === 'number') {
      params[`${prefix}hitCount`] = eff.hitCount;
    }
    if (typeof eff.scalingStat === 'string') {
      params[`${prefix}scalingStat`] = eff.scalingStat;
    }
    if (typeof eff.scalingSource === 'string') {
      params[`${prefix}scalingSource`] = eff.scalingSource;
    }
    if (typeof eff.deathPreventionRules?.maxActivationsPerBattle === 'number') {
      params[`${prefix}deathPreventionRules.maxActivationsPerBattle`] =
        eff.deathPreventionRules.maxActivationsPerBattle;
    }
    if (typeof eff.selfReviveRules?.maxActivationsPerBattle === 'number') {
      params[`${prefix}selfReviveRules.maxActivationsPerBattle`] =
        eff.selfReviveRules.maxActivationsPerBattle;
    }
    if (typeof eff.selfReviveRules?.resolutionOrderAfterDeathPrevention === 'boolean') {
      params[`${prefix}selfReviveRules.resolutionOrderAfterDeathPrevention`] =
        eff.selfReviveRules.resolutionOrderAfterDeathPrevention;
    }
    if (typeof eff.cooldownReductionRules?.minRemainingCooldown === 'number') {
      params[`${prefix}cooldownReductionRules.minRemainingCooldown`] =
        eff.cooldownReductionRules.minRemainingCooldown;
    }
    if (typeof eff.cooldownReductionRules?.affectsUltimateSkill === 'boolean') {
      params[`${prefix}cooldownReductionRules.affectsUltimateSkill`] =
        eff.cooldownReductionRules.affectsUltimateSkill;
    }
    if (typeof eff.cooldownReductionRules?.excludeCaster === 'boolean') {
      params[`${prefix}cooldownReductionRules.excludeCaster`] =
        eff.cooldownReductionRules.excludeCaster;
    }
    if (typeof eff.cooldownReductionRules?.autoExecutesOnReady === 'boolean') {
      params[`${prefix}cooldownReductionRules.autoExecutesOnReady`] =
        eff.cooldownReductionRules.autoExecutesOnReady;
    }
    if (eff.nonRetroactive === true) {
      params[`${prefix}nonRetroactive`] = true;
    }
    if (eff.excludesDamageOverTime === true) {
      params[`${prefix}excludesDamageOverTime`] = true;
    }
    if (eff.consumesStacks === true) {
      params[`${prefix}consumesStacks`] = true;
    }
    if (eff.doesNotConsumeTargetStatus === true) {
      params[`${prefix}doesNotConsumeTargetStatus`] = true;
    }
  });

  return params;
}

function isConditionalAwakening(def: AwakeningAbilityDefinition): boolean {
  if (def.awakeningCategory === 'CONDITIONAL_EFFECT') {
    return true;
  }
  return (
    def.resolutionMode !== undefined &&
    !REPLACEMENT_RESOLUTION_MODES.has(def.resolutionMode)
  );
}

function findMatchingEffectIndex(
  skill: SkillDefinition,
  def: AwakeningAbilityDefinition,
  effParams: AwakeningParameterMap,
  paramKey: string
): number {
  const statusId =
    typeof effParams.statusEffectId === 'string' ? effParams.statusEffectId : null;
  const targetType =
    typeof effParams.target === 'string' ? effParams.target : null;

  // 0. Match effectType and explicit target (e.g. secondary splash ALL_OTHER_ENEMIES)
  if (def.effectType && targetType) {
    const exactTarget = skill.effects.findIndex(
      (eff) => eff.effectType === def.effectType && eff.target === targetType
    );
    if (exactTarget >= 0) return exactTarget;
  }

  // 1. Match both effectType and statusEffectId
  if (def.effectType && statusId) {
    const exact = skill.effects.findIndex(
      (eff) => eff.effectType === def.effectType && eff.statusEffectId === statusId
    );
    if (exact >= 0) return exact;
  }

  // 2. Match effectType and existing parameter key
  if (def.effectType) {
    const byTypeAndKey = skill.effects.findIndex(
      (eff) =>
        eff.effectType === def.effectType &&
        paramKey in (eff as unknown as Record<string, unknown>)
    );
    if (byTypeAndKey >= 0) return byTypeAndKey;
  }

  // 3. Match statusEffectId
  if (statusId) {
    const byStatus = skill.effects.findIndex((eff) => eff.statusEffectId === statusId);
    if (byStatus >= 0) return byStatus;
  }

  // 4. Match first effect that already defines paramKey (prevents cross-effect overwrite
  //    when an Awakening uses a generic effectType like APPLY_BUFF for a MODIFY_STAT field)
  const byKey = skill.effects.findIndex(
    (eff) => paramKey in (eff as unknown as Record<string, unknown>)
  );
  if (byKey >= 0) return byKey;

  // 5. Fallback to matching effectType alone
  if (def.effectType) {
    const byType = skill.effects.findIndex((eff) => eff.effectType === def.effectType);
    if (byType >= 0) return byType;
  }

  return -1;
}

function resolveStrictOwner(
  riderId: string,
  formId?: string | null
): {
  baseRiderId: string;
  collectibleId: string;
  form: RiderFormDefinition | null;
  isIndependentVariant: boolean;
  inheritsFromParent: boolean;
} | null {
  const baseRider = getRiderById(riderId);
  if (!baseRider) {
    return null;
  }
  let form: RiderFormDefinition | null = null;
  if (formId !== undefined && formId !== null && formId !== '') {
    form =
      RIDER_FORMS.find(
        (entry) => entry.formId === formId && entry.parentRiderId === baseRider.id
      ) ?? null;
    if (!form) {
      return null;
    }
  } else {
    form = getRiderBaseForm(baseRider.id) ?? null;
  }

  if (
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
  ) {
    return {
      baseRiderId: baseRider.id,
      collectibleId: form.independentRiderId,
      form,
      isIndependentVariant: true,
      inheritsFromParent: false,
    };
  }

  return {
    baseRiderId: baseRider.id,
    collectibleId: baseRider.id,
    form,
    isIndependentVariant: false,
    inheritsFromParent: form?.formType === 'UNLOCKABLE_FORM',
  };
}

// =============================================================================
// CORE CENTRALIZED SKILL RESOLVER
// =============================================================================

/**
 * Resolves a single skill deterministically without mutating any database record,
 * save data, or inventory state.
 *
 * Strictly executes:
 *  1. Original Skill Definition
 *  2. Compatible Form-specific Skill Override
 *  3. Eligible Star Awakening Parameter Overrides (ascending star order, replaced once)
 *  4. Explicit Skill Level Scaling (linear; protected parameters locked)
 *  5. Structured Resolved Skill Output
 */
export function resolveSkill(
  riderId: string,
  slotKey: SkillSlotKey,
  options?: ResolveSkillOptions
): ResolvedSkillData | null {
  if (!SKILL_LEVEL_SLOTS.includes(slotKey)) {
    return null;
  }
  const owner = resolveStrictOwner(riderId, options?.formId);
  if (!owner) {
    return null;
  }
  const baseRiderDef = RIDER_BY_ID[owner.baseRiderId];
  if (!baseRiderDef) {
    return null;
  }

  // Step 1 & 2: Original Skill Definition + Compatible Form-specific Skill Override
  const resolvedSkills = resolveRiderSkills(baseRiderDef, owner.form);
  const slotSkill = resolvedSkills[slotKey];
  if (!slotSkill) {
    return null;
  }
  const skill: SkillDefinition = SKILL_BY_ID[slotSkill.skillId] ?? slotSkill;

  const safeStar = normalizeStarLevelValue(options?.starLevel ?? 0);
  const safeLevel = isValidSkillLevel(options?.skillLevel)
    ? options!.skillLevel
    : DEFAULT_SKILL_LEVEL;
  const gameMode: AwakeningGameMode = options?.gameMode ?? 'pve';
  const growthRateForSlot = getDefaultGrowthRateForSlot(slotKey);

  // Extract immutable baseline parameter map
  const originalParameters = extractOriginalSkillParameters(skill);
  const awakenedParameters: Record<string, ResolvedParameterValue> = {
    ...originalParameters,
  };

  // Step 3: Eligible Star Awakening Parameter Overrides (ascending star order, deduped)
  const registry = options?.awakeningRegistry ?? AWAKENING_REGISTRY;
  const eligibleFormId = owner.form?.formId ?? null;
  const candidateDefs = getAwakeningAbilitiesForRider(
    owner.collectibleId,
    registry,
    eligibleFormId
  )
    .filter(
      (def) =>
        def.requiredStar <= safeStar &&
        getAwakeningTargetSkillIds(def).includes(skill.skillId)
    )
    .slice()
    .sort((a, b) => a.requiredStar - b.requiredStar || a.awakeningTier - b.awakeningTier);

  const seenAwakeningIds = new Set<string>();
  const appliedAwakenings: AppliedAwakeningRecord[] = [];
  const conditionalEffects: ResolvedConditionalAwakeningEffect[] = [];

  for (const def of candidateDefs) {
    if (seenAwakeningIds.has(def.awakeningId)) {
      continue;
    }
    seenAwakeningIds.add(def.awakeningId);

    const resolvedParams = resolveAwakeningParameters(def, gameMode);

    if (isConditionalAwakening(def)) {
      // If a conditional Awakening explicitly replaces an existing canonical parameter
      // (e.g. Agito ★3 DEF bonus 25% -> 35% while HP < 50%, or Ryuki ★5 direct DMG vs Burn
      // 15% -> 30%), apply the base replacement for downstream scaling while STILL keeping it
      // recorded in `conditionalEffects` so its activation condition is never treated as unconditional.
      const conditionalReplacedKeys: string[] = [];
      const allowsConditionalBaseReplacement =
        (def.resolutionMode === 'CONDITIONAL_STAT_MODIFIER' &&
          def.effectType === 'APPLY_BUFF') ||
        (def.resolutionMode === 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER' &&
          def.effectType === 'CONDITIONAL_EFFECT');
      if (allowsConditionalBaseReplacement) {
        for (const [rawKey, rawValue] of Object.entries(resolvedParams.effectParameters)) {
          const canonicalKey = AWAKENING_PARAM_ALIASES[rawKey] ?? rawKey;
          if (!OVERRIDABLE_EFFECT_KEYS.has(canonicalKey) || rawValue === undefined) {
            continue;
          }
          const effectIdx = findMatchingEffectIndex(
            skill,
            def,
            resolvedParams.effectParameters,
            canonicalKey
          );
          if (effectIdx >= 0) {
            const matchedEffect = skill.effects[effectIdx];
            const requiredStatus =
              typeof resolvedParams.effectParameters.statusEffectId === 'string'
                ? resolvedParams.effectParameters.statusEffectId
                : null;
            const strictTypeMatch = matchedEffect.effectType === def.effectType;
            const strictStatusMatch =
              !requiredStatus || matchedEffect.statusEffectId === requiredStatus;
            const resolvedCanonicalKey =
              rawKey === 'conditionalDamageBonusPercent' &&
              typeof matchedEffect.damageDealtBonusPoints === 'number'
                ? 'damageDealtBonusPoints'
                : canonicalKey;
            const fullKey = `effects[${effectIdx}].${resolvedCanonicalKey}`;
            if (strictTypeMatch && strictStatusMatch && fullKey in originalParameters) {
              awakenedParameters[fullKey] = rawValue;
              conditionalReplacedKeys.push(fullKey);
            }
          }
        }
      }

      conditionalEffects.push(
        Object.freeze({
          awakeningId: def.awakeningId,
          requiredStar: def.requiredStar,
          displayName: def.displayName,
          description: def.description,
          awakeningCategory: def.awakeningCategory,
          resolutionMode: def.resolutionMode ?? null,
          triggerType: def.triggerType ?? null,
          conditionParameters: resolvedParams.conditionParameters,
          effectParameters: resolvedParams.effectParameters,
          displayComparison: def.displayComparison ?? Object.freeze([]),
          implementationStatus: def.implementationStatus,
        })
      );
      appliedAwakenings.push(
        Object.freeze({
          awakeningId: def.awakeningId,
          requiredStar: def.requiredStar,
          displayName: def.displayName,
          description: def.description,
          resolutionMode: def.resolutionMode ?? null,
          implementationStatus: def.implementationStatus,
          role: 'CONDITIONAL_EFFECT',
          replacedParameterKeys: Object.freeze(conditionalReplacedKeys),
          overrideAppliedForMode: resolvedParams.overrideApplied,
        })
      );
      continue;
    }

    // Apply unconditional parameter replacements ONCE per parameter key
    const replacedKeys: string[] = [];
    for (const [rawKey, rawValue] of Object.entries(resolvedParams.effectParameters)) {
      const canonicalKey = AWAKENING_PARAM_ALIASES[rawKey] ?? rawKey;
      if (!OVERRIDABLE_EFFECT_KEYS.has(canonicalKey) || rawValue === undefined) {
        continue;
      }
      if (canonicalKey === 'cooldownSeconds') {
        awakenedParameters.cooldownSeconds = rawValue;
        replacedKeys.push('cooldownSeconds');
        continue;
      }
      const effectIdx = findMatchingEffectIndex(
        skill,
        def,
        resolvedParams.effectParameters,
        canonicalKey
      );
      if (effectIdx >= 0) {
        const fullKey = `effects[${effectIdx}].${canonicalKey}`;
        awakenedParameters[fullKey] = rawValue;
        replacedKeys.push(fullKey);
      }
    }

    appliedAwakenings.push(
      Object.freeze({
        awakeningId: def.awakeningId,
        requiredStar: def.requiredStar,
        displayName: def.displayName,
        description: def.description,
        resolutionMode: def.resolutionMode ?? null,
        implementationStatus: def.implementationStatus,
        role: 'PARAMETER_OVERRIDE',
        replacedParameterKeys: Object.freeze(replacedKeys),
        overrideAppliedForMode: resolvedParams.overrideApplied,
      })
    );
  }

  // Step 4: Skill Level Scaling (explicitly mapped & non-protected parameters ONLY)
  const scalingRegistry = options?.scalingMappings ?? SKILL_SCALING_PARAMETER_REGISTRY;
  const skillMappings = scalingRegistry[skill.skillId] ?? [];
  const mappingByKey = new Map<string, SkillParameterMapping>();
  for (const mapping of skillMappings) {
    mappingByKey.set(mapping.parameterKey, mapping);
  }

  const scaledParameters: Record<string, ResolvedParameterValue> = {
    ...awakenedParameters,
  };
  const protectedParameters: Record<string, ResolvedParameterValue> = {};
  const parameterEntries: ResolvedSkillParameterEntry[] = [];

  let scaledCandidateCount = 0;
  let mappedEligibleCount = 0;
  let hasAnyScalingImprovement = false;
  let hasAnyAwakeningOverride = false;

  const allKeys = Object.keys(awakenedParameters);
  for (const key of allKeys) {
    const originalValue = key in originalParameters ? originalParameters[key] : null;
    const awakenedValue = awakenedParameters[key];
    const effectIdx = extractEffectIndex(key);
    const effectContext = effectIdx !== null ? skill.effects[effectIdx] ?? null : null;
    const isProtected = isProtectedSkillParameter(key, effectContext);
    const hasAwakeningOverride = originalValue !== awakenedValue;
    if (hasAwakeningOverride) {
      hasAnyAwakeningOverride = true;
    }

    if (isProtected) {
      protectedParameters[key] = awakenedValue;
    }

    const mapping = mappingByKey.get(key) ?? null;
    let resolvedValue: ResolvedParameterValue = awakenedValue;
    let isScaled = false;
    let growthRateApplied: number | null = null;
    let status: ResolvedSkillParameterEntry['status'] = hasAwakeningOverride
      ? 'AWAKENED_ONLY'
      : 'UNCHANGED';

    if (isProtected) {
      status = 'PROTECTED';
    } else if (
      mapping &&
      mapping.scalable &&
      mapping.mappingStatus === 'MAPPED' &&
      typeof awakenedValue === 'number'
    ) {
      mappedEligibleCount += 1;
      scaledCandidateCount += 1;
      const rate =
        typeof mapping.growthRateOverride === 'number' &&
        Number.isFinite(mapping.growthRateOverride)
          ? mapping.growthRateOverride
          : Number.isFinite(mapping.defaultGrowthRate)
            ? mapping.defaultGrowthRate
            : growthRateForSlot;
      resolvedValue = calculateLinearScaledValue(awakenedValue, rate, safeLevel, {
        minValue: mapping.minValue,
        maxValue: mapping.maxValue,
      });
      scaledParameters[key] = resolvedValue;
      isScaled = true;
      growthRateApplied = rate;
      status = 'SCALED';
      if (resolvedValue !== awakenedValue) {
        hasAnyScalingImprovement = true;
      }
    } else if (mapping && mapping.mappingStatus === 'LOCKED_NON_SCALABLE') {
      status = 'UNCHANGED';
    } else if (typeof awakenedValue === 'number') {
      status = hasAwakeningOverride ? 'AWAKENED_ONLY' : 'UNMAPPED';
    }

    parameterEntries.push(
      Object.freeze({
        parameterKey: key,
        originalValue,
        awakenedValue,
        resolvedValue,
        isProtected,
        hasAwakeningOverride,
        isScaled,
        hasLevelImprovement:
          typeof awakenedValue === 'number' &&
          typeof resolvedValue === 'number' &&
          resolvedValue > awakenedValue,
        scalingCategory: mapping?.category ?? null,
        growthRateApplied,
        status,
      })
    );
  }

  // Step 4b: Evaluate explicitly authorized Special Passive Scaling parameters
  // (strictly separated from unconditional parameters; never uses default multiplicative rate).
  const conditionalScalingParameters: ResolvedConditionalScalingParameter[] = [];
  for (const mapping of skillMappings) {
    if (
      !mapping.scalable ||
      mapping.mappingStatus !== 'MAPPED' ||
      !mapping.specialScaling
    ) {
      continue;
    }
    const spec = mapping.specialScaling;
    mappedEligibleCount += 1;
    scaledCandidateCount += 1;

    let effectiveBaseValue = spec.baseValue;
    let awakeningBonus = 0;
    let awakeningId: string | null = null;

    if (spec.replacesBaseWithAwakeningParam) {
      const link = spec.replacesBaseWithAwakeningParam;
      const matchingDef = candidateDefs.find(
        (def) => def.awakeningId === link.awakeningId
      );
      if (matchingDef) {
        const resolvedAwkParams = resolveAwakeningParameters(matchingDef, gameMode);
        const rawReplacement = resolvedAwkParams.effectParameters[link.effectParameterKey];
        if (typeof rawReplacement === 'number' && Number.isFinite(rawReplacement)) {
          effectiveBaseValue = rawReplacement;
          awakeningId = matchingDef.awakeningId;
          if (effectiveBaseValue !== spec.baseValue) {
            hasAnyAwakeningOverride = true;
          }
        }
      }
    }

    const rawLevelScaledBonus =
      spec.formulaType === 'ADDITIVE_PER_LEVEL_ABOVE_BASE'
        ? effectiveBaseValue + spec.incrementPerLevelAboveBase * Math.max(0, safeLevel - DEFAULT_SKILL_LEVEL)
        : spec.formulaType === 'LINEAR_MULTIPLICATIVE_PER_LEVEL'
          ? calculateLinearScaledValue(
              effectiveBaseValue,
              typeof mapping.growthRateOverride === 'number' &&
                Number.isFinite(mapping.growthRateOverride)
                ? mapping.growthRateOverride
                : Number.isFinite(mapping.defaultGrowthRate)
                  ? mapping.defaultGrowthRate
                  : growthRateForSlot,
              safeLevel,
              { minValue: mapping.minValue, maxValue: mapping.maxValue }
            )
          : effectiveBaseValue;
    const levelScaledBonus = Math.round(rawLevelScaledBonus * 1e6) / 1e6;

    if (spec.combinesAdditivelyWithAwakeningParam) {
      const link = spec.combinesAdditivelyWithAwakeningParam;
      const matchingCond = conditionalEffects.find(
        (cond) => cond.awakeningId === link.awakeningId
      );
      const rawBonus = matchingCond?.effectParameters[link.effectParameterKey];
      if (matchingCond && typeof rawBonus === 'number' && Number.isFinite(rawBonus)) {
        awakeningBonus = rawBonus;
        awakeningId = matchingCond.awakeningId;
      }
    }

    const combinedValue = Math.round((awakeningBonus + levelScaledBonus) * 1e6) / 1e6;
    if (levelScaledBonus > effectiveBaseValue) {
      hasAnyScalingImprovement = true;
    }

    const stackLimitRaw = spec.stackLimitParameterKey
      ? awakenedParameters[spec.stackLimitParameterKey]
      : null;
    const resolvedMaxStacks =
      typeof stackLimitRaw === 'number' && Number.isFinite(stackLimitRaw)
        ? stackLimitRaw
        : null;
    const maxStackCombinedValue =
      resolvedMaxStacks !== null
        ? Math.round(combinedValue * resolvedMaxStacks * 1e6) / 1e6
        : null;

    conditionalScalingParameters.push(
      Object.freeze({
        parameterKey: mapping.parameterKey,
        category: mapping.category,
        formulaType: spec.formulaType,
        unit: spec.unit,
        baseValue: spec.baseValue,
        awakenedBaseValue: effectiveBaseValue,
        incrementPerLevelAboveBase: spec.incrementPerLevelAboveBase,
        levelScaledBonus,
        awakeningBonus,
        awakeningId,
        combinedValue,
        requiresActiveStatusId: spec.requiresActiveStatusId,
        linkedStatusLifecycle: spec.linkedStatusLifecycle,
        noIndependentTimer: spec.noIndependentTimer,
        nonStacking: spec.nonStacking,
        nonRetroactive: spec.nonRetroactive,
        removeOnStatusExpiry: spec.removeOnStatusExpiry,
        tickIntervalSeconds: spec.tickIntervalSeconds,
        sourceScopedOnly: spec.sourceScopedOnly,
        doesNotModifyGlobalStatus: spec.doesNotModifyGlobalStatus,
        appliesToSourceSkills: spec.appliesToSourceSkills,
        conditionLabelEn: spec.conditionLabelEn,
        conditionLabelTh: spec.conditionLabelTh,
        displayLabelEn: spec.displayLabelEn,
        displayLabelTh: spec.displayLabelTh,
        resolvedMaxStacks,
        maxStackCombinedValue,
        implementationStatus: spec.implementationStatus,
      })
    );
  }

  const scalingMappingStatus: SkillScalingMappingStatus =
    skillMappings.length === 0
      ? 'PENDING'
      : mappedEligibleCount > 0 && scaledCandidateCount >= skillMappings.filter((m) => m.scalable).length
        ? 'MAPPED'
        : 'PARTIAL';

  const hasPendingAwakening = appliedAwakenings.some(
    (entry) => entry.implementationStatus !== 'IMPLEMENTED'
  );
  const hasActivePendingSpecialScaling = conditionalScalingParameters.some(
    (entry) =>
      entry.levelScaledBonus > (entry.awakenedBaseValue ?? entry.baseValue) &&
      entry.implementationStatus !== 'IMPLEMENTED'
  );
  const combatImplementationStatus: ResolvedSkillData['combatImplementationStatus'] =
    hasPendingAwakening || hasActivePendingSpecialScaling
      ? 'AWAKENING_PENDING'
      : appliedAwakenings.length === 0
        ? 'BASE_ONLY'
        : 'IMPLEMENTED';

  return Object.freeze({
    skillId: skill.skillId,
    skillName: skill.skillName,
    skillType: skill.skillType ?? SLOT_TO_SKILL_TYPE[slotKey],
    slotKey,
    collectibleId: owner.collectibleId,
    baseRiderId: owner.baseRiderId,
    formId: owner.form?.formId ?? null,
    inheritsFromParent: owner.inheritsFromParent,
    isIndependentVariant: owner.isIndependentVariant,
    skillLevel: safeLevel,
    starLevel: safeStar,
    gameMode,
    growthRateForSlot,
    originalSkill: skill,
    originalParameters: Object.freeze(originalParameters),
    awakenedParameters: Object.freeze(awakenedParameters),
    scaledParameters: Object.freeze(scaledParameters),
    parameterEntries: Object.freeze(parameterEntries),
    protectedParameters: Object.freeze(protectedParameters),
    appliedAwakenings: Object.freeze(appliedAwakenings),
    conditionalEffects: Object.freeze(conditionalEffects),
    conditionalScalingParameters: Object.freeze(conditionalScalingParameters),
    scalingMappingStatus,
    combatImplementationStatus,
    hasAnyAwakeningOverride,
    hasAnyConditionalEffect: conditionalEffects.length > 0,
    hasAnyScalingImprovement,
  });
}

/**
 * Convenience wrapper resolving a skill directly from a player's roster save data.
 * Uses the authoritative collectible (parent for Hybrid Forms, independentRiderId for Variants).
 * Supports overriding `skillLevel` for read-only Upgrade Previews without mutating save data.
 */
export function resolveSkillForRoster(
  roster: PlayerRosterSaveData,
  riderId: string,
  slotKey: SkillSlotKey,
  options?: ResolveSkillOptions
): ResolvedSkillData | null {
  const owner = resolveStrictOwner(riderId, options?.formId);
  if (!owner) {
    return null;
  }
  const record = roster.ownedRiders[owner.collectibleId];
  const isOwned = record?.ownershipStatus === 'OWNED';

  const derivedStar =
    options?.starLevel !== undefined
      ? normalizeStarLevelValue(options.starLevel)
      : isOwned
        ? normalizeStarLevelValue(record.starLevel ?? 0)
        : 0;

  const storedSlotLevel = isOwned ? record.skillLevels?.[slotKey] : undefined;
  const derivedSkillLevel =
    options?.skillLevel !== undefined
      ? isValidSkillLevel(options.skillLevel)
        ? options.skillLevel
        : DEFAULT_SKILL_LEVEL
      : isValidSkillLevel(storedSlotLevel)
        ? storedSlotLevel
        : DEFAULT_SKILL_LEVEL;

  return resolveSkill(riderId, slotKey, {
    ...options,
    formId: options?.formId ?? null,
    starLevel: derivedStar,
    skillLevel: derivedSkillLevel,
  });
}
