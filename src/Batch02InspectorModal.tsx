/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useMemo, useState } from 'react';
import { BATTLE_LAYER_Z_INDEX } from './battleData';
import { RIDER_BY_ID, getRiderBaseForm } from './riderDatabase';
import type { RiderAttribute } from './riderDatabase';
import {
  BATCH_02_SKILL_IDS,
  COMBAT_RESOURCES,
  SKILL_BY_ID,
  STATUS_EFFECT_BY_ID,
} from './skillDatabase';
import {
  ATTRIBUTE_ORDER,
  getAttributeDisplayName,
  getAttributeMultiplier,
  resolveAdvantageousAttributeAgainst,
} from './attributeSystem';
import { AttributeIcon } from './AttributeIcon';
import { calculateInitialActionValue } from './combat/actionOrder';
import { calculateDamage } from './combat/damage/damageCalculator';
import type { DamageUnitSnapshot } from './combat/damage/damageTypes';
import { runAllBatch02Tests } from './combat/batch02Tests';
import type { Batch02TestSuiteReport } from './combat/batch02Tests';
import { COMBAT_TIMING_CONFIG } from './combatState';

interface Batch02InspectorModalProps {
  onClose: () => void;
}

const BATCH_02_ENTRIES = [
  { riderId: 'heisei_06_hibiki', skills: BATCH_02_SKILL_IDS.hibiki },
  { riderId: 'heisei_07_kabuto', skills: BATCH_02_SKILL_IDS.kabuto },
  { riderId: 'heisei_08_den_o', skills: BATCH_02_SKILL_IDS.denO },
  { riderId: 'heisei_09_kiva', skills: BATCH_02_SKILL_IDS.kiva },
  { riderId: 'heisei_10_decade', skills: BATCH_02_SKILL_IDS.decade },
] as const;

function makePreviewSnapshot(
  id: string,
  side: 'player' | 'enemy',
  attribute: RiderAttribute,
  attack: number,
  defense: number
): DamageUnitSnapshot {
  return {
    battleUnitId: id,
    side,
    attribute,
    element: attribute,
    effectiveStats: {
      hp: 5000,
      attack,
      defense,
      speed: 100,
      criticalRate: 100,
      criticalDamage: 200,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 100,
      healingBonus: 0,
    },
    maxHp: 5000,
    currentHp: 5000,
    currentShield: 0,
    lifeState: 'alive',
  };
}

export const Batch02InspectorModal = memo(function Batch02InspectorModal({
  onClose,
}: Batch02InspectorModalProps) {
  const [missingHpInput, setMissingHpInput] = useState(100);
  const [clockUpOn, setClockUpOn] = useState(false);
  const [targetSpdInput, setTargetSpdInput] = useState(100);
  const [denOAlive, setDenOAlive] = useState(true);
  const [bleedStacks, setBleedStacks] = useState(5);
  const [targetDefInput, setTargetDefInput] = useState(100);
  const [decadeDefenderAttr, setDecadeDefenderAttr] = useState<RiderAttribute>('MYSTIC');
  const [decadeCards, setDecadeCards] = useState(3);
  const [testReport, setTestReport] = useState<Batch02TestSuiteReport | null>(null);
  const [brokenIcons, setBrokenIcons] = useState<Record<string, boolean>>({});

  // Hibiki preview
  const hibikiBaseHeal = RIDER_BY_ID.heisei_06_hibiki.baseStats.hp * 0.15;
  const hibikiEnhancedHeal = hibikiBaseHeal * 1.2;
  const hibikiClampedHeal = Math.min(hibikiEnhancedHeal, Math.max(0, missingHpInput));

  // Kabuto preview
  const kabutoBaseSpd = RIDER_BY_ID.heisei_07_kabuto.baseStats.speed;
  const kabutoEffSpd = clockUpOn ? Math.round(kabutoBaseSpd * 1.4) : kabutoBaseSpd;
  const kabutoIntervalSec = COMBAT_TIMING_CONFIG.actionIntervalConstant / kabutoEffSpd;
  const kabutoAv = calculateInitialActionValue(kabutoEffSpd);
  const kabutoFastestBonus = kabutoEffSpd > targetSpdInput ? 20 : 0;

  // Den-O preview
  const denOBuffAtk = 300 * 1.25;
  const denOBuffCrit = 15 + 20;

  // Kiva preview via real calculateDamage
  const kivaDotResult = useMemo(() => {
    const kiva = RIDER_BY_ID.heisei_09_kiva;
    const atkSnap = makePreviewSnapshot('kiva_prev', 'player', 'MYSTIC', kiva.baseStats.attack, kiva.baseStats.defense);
    const defSnap = makePreviewSnapshot('foe_prev', 'enemy', 'COSMIC', 100, targetDefInput);
    const perStack = (STATUS_EFFECT_BY_ID.BLEED.effectModifiers[0]?.value ?? 15) / 100;
    if (bleedStacks <= 0) return { unrounded: 0, rounded: 0 };
    const out = calculateDamage(atkSnap, defSnap, {
      attackerBattleUnitId: atkSnap.battleUnitId,
      targetBattleUnitId: defSnap.battleUnitId,
      damageType: 'damageOverTime',
      damageSource: 'statusEffect',
      scalingComponents: [{ stat: 'ATK', multiplier: perStack * bleedStacks }],
      canCritical: false,
      canBlock: false,
      enableAttributeForDot: false,
      defensePenetration: 0,
    });
    return out.ok
      ? { unrounded: out.data.unroundedDamage, rounded: out.data.calculatedDamage }
      : { unrounded: 0, rounded: 0 };
  }, [bleedStacks, targetDefInput]);
  const kivaUltPct = 420 * (1 + bleedStacks * 0.08);

  // Decade preview
  const decadeResolvedAttr = resolveAdvantageousAttributeAgainst(decadeDefenderAttr);
  const decadeAttrMult = decadeResolvedAttr
    ? getAttributeMultiplier(decadeResolvedAttr, decadeDefenderAttr)
    : 1;
  const decadeUltPct = 550 * (1 + decadeCards * 0.1);
  const cardRes = COMBAT_RESOURCES.DECADE_RIDER_CARD;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-[#0C0E12]/88 p-3"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.overlayModal }}
      role="dialog"
      aria-modal="true"
      aria-label="Phase 03.4.3 Batch 02 Developer Inspector"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden border-2 border-[#303641] bg-[#12151B] text-[#F3E6C9] shadow-[0_8px_0_#08090D]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b-2 border-[#303641] bg-[#181C24] px-4 py-2.5">
          <div>
            <h2 className="font-pixel text-[10px] tracking-wider text-[#C9A353]">
              PHASE 03.4.3 · BATCH 02 INSPECTOR
            </h2>
            <p className="text-[10px] text-[#9299A6]">
              Read-only declarative data &amp; isolated formula previews (runtime engines inactive)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTestReport(runAllBatch02Tests())}
              className="border border-[#22C55E] bg-[#22C55E]/10 px-2.5 py-1 text-[9px] font-bold tracking-wider text-[#22C55E] hover:bg-[#22C55E]/20"
            >
              RUN BATCH 02 TESTS
            </button>
            <button
              type="button"
              onClick={onClose}
              className="border border-[#303642] bg-[#0C0E12] px-2.5 py-1 text-[9px] font-bold tracking-wider text-[#E8E9ED] hover:border-[#D4B477]"
            >
              CLOSE
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[10px]">
          {testReport && (
            <section className="border border-[#303642] bg-[#181C24] p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-pixel text-[9px] text-[#D4B477]">
                  TEST RESULTS: {testReport.passed}/{testReport.total} PASSED
                </span>
                <span className={testReport.failed === 0 ? 'text-[#22C55E]' : 'text-[#F06A6A]'}>
                  {testReport.failed === 0 ? 'ALL PASS' : `${testReport.failed} FAILED`}
                </span>
              </div>
              <div className="grid gap-1 sm:grid-cols-2">
                {testReport.results.map((r) => (
                  <div
                    key={r.id}
                    className={`border px-2 py-1 ${
                      r.passed
                        ? 'border-[#22C55E]/40 bg-[#22C55E]/5 text-[#E8E9ED]'
                        : 'border-[#F06A6A]/50 bg-[#F06A6A]/10 text-[#F06A6A]'
                    }`}
                  >
                    <div className="font-semibold">
                      [{r.passed ? 'PASS' : 'FAIL'}] {r.id} · {r.name}
                    </div>
                    <div className="text-[9px] text-[#9299A6]">{r.detail}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Authoritative Roster & Skill Asset Check */}
          <section className="space-y-2">
            <h3 className="font-pixel text-[9px] tracking-wider text-[#D4B477]">
              BATCH 02 ROSTER &amp; SKILL DEFINITIONS (20 SKILLS)
            </h3>
            <div className="grid gap-2 md:grid-cols-2">
              {BATCH_02_ENTRIES.map(({ riderId, skills }) => {
                const rider = RIDER_BY_ID[riderId];
                const baseForm = getRiderBaseForm(riderId);
                const orderedSkills = [
                  skills.basicAttack,
                  skills.activeSkill,
                  skills.ultimateSkill,
                  skills.passiveSkill,
                ].map((id) => SKILL_BY_ID[id]);

                return (
                  <div key={riderId} className="border border-[#303642] bg-[#181C24] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <AttributeIcon attribute={rider.attribute} size="xs" />
                        <span className="font-bold text-[#E8E9ED]">{rider.name}</span>
                        <span className="text-[9px] text-[#D4B477]">{rider.rarity}</span>
                        <span className="text-[9px] text-[#9299A6]">{rider.class}</span>
                      </div>
                      <span className="text-[9px] text-[#9299A6]">{baseForm?.formName}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[8.5px] text-[#9299A6]">
                      {rider.id} · {baseForm?.formId}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-2 text-[9px] text-[#E8E9ED] tabular-nums">
                      <span>HP {rider.baseStats.hp}</span>
                      <span>ATK {rider.baseStats.attack}</span>
                      <span>DEF {rider.baseStats.defense}</span>
                      <span>SPD {rider.baseStats.speed}</span>
                      <span>CRIT {rider.baseStats.criticalRate}%</span>
                      <span>CDMG {rider.baseStats.criticalDamage}%</span>
                    </div>
                    <ul className="mt-1.5 space-y-1 border-t border-[#303642]/70 pt-1.5">
                      {orderedSkills.map((sk) => {
                        const isBroken = Boolean(brokenIcons[sk.skillId]);
                        return (
                          <li key={sk.skillId} className="flex items-center justify-between gap-1 text-[9px]">
                            <div className="flex items-center gap-1.5 truncate">
                              {sk.iconAsset && !isBroken ? (
                                <img
                                  src={sk.iconAsset}
                                  alt={sk.skillName}
                                  className="h-4 w-4 shrink-0 border border-[#303642] object-contain"
                                  onError={() =>
                                    setBrokenIcons((prev) => ({ ...prev, [sk.skillId]: true }))
                                  }
                                />
                              ) : (
                                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center border border-dashed border-[#D4B477]/60 text-[7px] text-[#D4B477]">
                                  ?
                                </span>
                              )}
                              <span className="truncate font-semibold text-[#E8E9ED]">
                                {sk.skillName}
                              </span>
                            </div>
                            <span className="shrink-0 tabular-nums text-[8px] text-[#9299A6]">
                              {sk.cooldownSeconds ? `${sk.cooldownSeconds}s` : '—'} ·{' '}
                              <span className={isBroken ? 'text-[#D4B477]' : 'text-[#22C55E]'}>
                                {isBroken ? 'PLACEHOLDER' : 'ASSET'}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Isolated Formula Previews */}
          <section className="space-y-2">
            <h3 className="font-pixel text-[9px] tracking-wider text-[#D4B477]">
              ISOLATED FORMULA PREVIEWS
            </h3>
            <div className="grid gap-2 md:grid-cols-2">
              {/* Hibiki */}
              <div className="border border-[#303642] bg-[#181C24] p-2.5">
                <div className="font-bold text-[#E8E9ED]">Hibiki · Healing Preview</div>
                <div className="mt-1 text-[9px] text-[#9299A6] tabular-nums">
                  Base: 1250 × 15% = {hibikiBaseHeal.toFixed(1)} HP · Pure Sound (+20pp):{' '}
                  <span className="text-[#22C55E]">{hibikiEnhancedHeal.toFixed(1)} HP</span>
                </div>
                <label className="mt-1.5 flex items-center gap-2 text-[9px]">
                  Target Missing HP:
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={missingHpInput}
                    onChange={(e) => setMissingHpInput(Number(e.target.value) || 0)}
                    className="w-16 border border-[#303642] bg-[#0C0E12] px-1.5 py-0.5 tabular-nums text-[#E8E9ED]"
                  />
                  <span className="text-[#D4B477] tabular-nums">Clamped: {hibikiClampedHeal.toFixed(1)} HP</span>
                </label>
              </div>

              {/* Kabuto */}
              <div className="border border-[#303642] bg-[#181C24] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#E8E9ED]">Kabuto · Clock Up &amp; SPD</span>
                  <button
                    type="button"
                    onClick={() => setClockUpOn((v) => !v)}
                    className={`border px-1.5 py-0.5 text-[8px] font-bold ${
                      clockUpOn
                        ? 'border-[#22C55E] text-[#22C55E]'
                        : 'border-[#303642] text-[#9299A6]'
                    }`}
                  >
                    CLOCK UP {clockUpOn ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="mt-1 text-[9px] text-[#9299A6] tabular-nums">
                  SPD <span className="text-[#E8E9ED]">{kabutoEffSpd}</span> · Int{' '}
                  {kabutoIntervalSec.toFixed(2)}s · AV{' '}
                  <span className="text-[#45D9FF]">{kabutoAv}</span>
                </div>
                <label className="mt-1.5 flex items-center gap-2 text-[9px]">
                  Target SPD:
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={targetSpdInput}
                    onChange={(e) => setTargetSpdInput(Number(e.target.value) || 1)}
                    className="w-16 border border-[#303642] bg-[#0C0E12] px-1.5 py-0.5 tabular-nums text-[#E8E9ED]"
                  />
                  <span className="text-[#D4B477] tabular-nums">Bonus: +{kabutoFastestBonus}%</span>
                </label>
              </div>

              {/* Den-O */}
              <div className="border border-[#303642] bg-[#181C24] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#E8E9ED]">Den-O · Buffs &amp; Aura</span>
                  <button
                    type="button"
                    onClick={() => setDenOAlive((v) => !v)}
                    className={`border px-1.5 py-0.5 text-[8px] font-bold ${
                      denOAlive
                        ? 'border-[#22C55E] text-[#22C55E]'
                        : 'border-[#F06A6A] text-[#F06A6A]'
                    }`}
                  >
                    {denOAlive ? 'ALIVE' : 'DEFEATED'}
                  </button>
                </div>
                <div className="mt-1 text-[9px] text-[#9299A6] tabular-nums">
                  300 ATK × 1.25 = <span className="text-[#E8E9ED]">{denOBuffAtk}</span> · CRIT 15% + 20pp ={' '}
                  <span className="text-[#E8E9ED]">{denOBuffCrit}%</span>
                </div>
                <div className="mt-1 text-[9px]">
                  Team Aura (+10% DMG Dealt):{' '}
                  <span className={denOAlive ? 'text-[#22C55E]' : 'text-[#F06A6A]'}>
                    {denOAlive ? 'ACTIVE' : 'INACTIVE (source defeated)'}
                  </span>
                </div>
              </div>

              {/* Kiva */}
              <div className="border border-[#303642] bg-[#181C24] p-2.5">
                <div className="font-bold text-[#E8E9ED]">Kiva · Bleeding DoT &amp; Ultimate</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[9px]">
                  <label className="flex items-center gap-1">
                    Stacks ({bleedStacks}):
                    <input
                      type="range"
                      min={0}
                      max={5}
                      value={bleedStacks}
                      onChange={(e) => setBleedStacks(Number(e.target.value))}
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    DEF:
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={targetDefInput}
                      onChange={(e) => setTargetDefInput(Number(e.target.value) || 0)}
                      className="w-14 border border-[#303642] bg-[#0C0E12] px-1 py-0.5 tabular-nums text-[#E8E9ED]"
                    />
                  </label>
                </div>
                <div className="mt-1 text-[9px] text-[#9299A6] tabular-nums">
                  DoT Tick: <span className="text-[#F06A6A]">{kivaDotResult.unrounded.toFixed(2)} ({kivaDotResult.rounded})</span> ·
                  5 Ticks: {kivaDotResult.rounded * 5} · Ult Coeff:{' '}
                  <span className="text-[#D4B477]">{kivaUltPct.toFixed(1)}%</span>
                </div>
              </div>

              {/* Decade */}
              <div className="border border-[#303642] bg-[#181C24] p-2.5 md:col-span-2">
                <div className="font-bold text-[#E8E9ED]">
                  Decade · Advantage Override &amp; {cardRes.displayName} ({cardRes.initialValue}..{cardRes.maxValue})
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[9px]">
                  <div className="flex items-center gap-1">
                    <span className="text-[#9299A6]">Defender:</span>
                    {ATTRIBUTE_ORDER.map((attr) => (
                      <button
                        key={attr}
                        type="button"
                        onClick={() => setDecadeDefenderAttr(attr)}
                        className={`border px-1.5 py-0.5 text-[8px] font-bold ${
                          decadeDefenderAttr === attr
                            ? 'border-[#45D9FF] bg-[#45D9FF]/15 text-[#45D9FF]'
                            : 'border-[#303642] text-[#9299A6]'
                        }`}
                      >
                        {getAttributeDisplayName(attr)}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-1.5">
                    <span className="text-[#9299A6]">Cards ({decadeCards}):</span>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      value={decadeCards}
                      onChange={(e) => setDecadeCards(Number(e.target.value))}
                    />
                  </label>
                </div>
                <div className="mt-1.5 text-[9px] text-[#9299A6] tabular-nums">
                  Dimension Slash vs {getAttributeDisplayName(decadeDefenderAttr)} → resolves{' '}
                  <span className="text-[#45D9FF]">
                    {decadeResolvedAttr ? getAttributeDisplayName(decadeResolvedAttr) : 'NEUTRAL'} ({decadeAttrMult.toFixed(2)}×)
                  </span>{' '}
                  · Canonical: COSMIC · Ultimate:{' '}
                  <span className="text-[#D4B477]">{decadeUltPct.toFixed(0)}% ATK</span> + 30% DEF Pen (usable at 0 Cards)
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
});

export default Batch02InspectorModal;
