/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.4.2-C Developer Attribute Lab (DEV-ONLY)
 *
 * Strictly gated by `import.meta.env.DEV && debugMode` in BattleScreen -> CombatStateInspector.
 * Uses ONLY the centralized Attribute Registry (src/attributeSystem.ts), Rider Database,
 * and Damage Calculation Engine (src/combat/damage/).
 * Never mutates permanent databases, rosters, or player saves.
 */

import { memo, useMemo, useState } from 'react';
import {
  ATTRIBUTES,
  ATTRIBUTE_ADVANTAGE_MATRIX,
  ATTRIBUTE_ORDER,
  isValidAttribute,
  migrateAttributeFilter,
  migrateLegacyAttributeValue,
} from './attributeSystem';
import type { RiderAttribute } from './attributeSystem';
import { AttributeIcon } from './AttributeIcon';
import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  getRiderBaseForm,
  resolveEffectiveFormTraits,
} from './riderDatabase';
import type { RiderFormDefinition } from './riderDatabase';
import { BATTLE_LAYER_Z_INDEX } from './battleData';
import { calculateDamage, resolveAttributeRelationship } from './combat/damage';
import type { DamageType, DamageUnitSnapshot } from './combat/damage';
import { runAllAttributeTests } from './combat/attributeTests';
import type { AttributeTestSuiteReport } from './combat/attributeTests';

export interface AttributeLabModalProps {
  onClose: () => void;
}

type AssetStatus = 'loading' | 'loaded' | 'error';

export const AttributeLabModal = memo(function AttributeLabModal({
  onClose,
}: AttributeLabModalProps) {
  const [attackerAttr, setAttackerAttr] = useState<RiderAttribute | 'NEUTRAL'>('FORCE');
  const [defenderAttr, setDefenderAttr] = useState<RiderAttribute | 'NEUTRAL'>('NATURE');
  const [damageType, setDamageType] = useState<DamageType>('direct');
  const [enableDotAttr, setEnableDotAttr] = useState(false);

  const [assetStates, setAssetStates] = useState<Record<RiderAttribute, AssetStatus>>({
    FORCE: 'loading',
    TECH: 'loading',
    NATURE: 'loading',
    COSMIC: 'loading',
    MYSTIC: 'loading',
  });

  const [testReport, setTestReport] = useState<AttributeTestSuiteReport | null>(null);

  // Distribution summary across all 20 Riders
  const distribution = useMemo(() => {
    const counts: Record<RiderAttribute, number> = {
      FORCE: 0,
      TECH: 0,
      NATURE: 0,
      COSMIC: 0,
      MYSTIC: 0,
    };
    for (const rider of RIDER_DATABASE) {
      counts[rider.attribute] += 1;
    }
    return counts;
  }, []);

  // Controlled 1,000 Base Damage Preview using real production engine
  const controlledPreview = useMemo(() => {
    const atkA = attackerAttr === 'NEUTRAL' ? null : attackerAttr;
    const defA = defenderAttr === 'NEUTRAL' ? null : defenderAttr;
    const rel = resolveAttributeRelationship(atkA, defA, damageType, {
      enableAttributeForDot: enableDotAttr,
    });

    const makeSnap = (id: string, side: 'player' | 'enemy', attr: RiderAttribute | null): DamageUnitSnapshot => ({
      battleUnitId: id,
      side,
      attribute: attr,
      element: attr,
      effectiveStats: {
        hp: 3000,
        attack: 2000,
        defense: 100,
        speed: 100,
        criticalRate: 0,
        criticalDamage: 150,
        effectHitRate: 0,
        effectResistance: 0,
        blockRate: 0,
        healingBonus: 0,
      },
      maxHp: 3000,
      currentHp: 3000,
      currentShield: 0,
      lifeState: 'alive',
    });

    const outcome = calculateDamage(
      makeSnap('attr_lab_atk', 'player', atkA),
      makeSnap('attr_lab_def', 'enemy', defA),
      {
        attackerBattleUnitId: 'attr_lab_atk',
        targetBattleUnitId: 'attr_lab_def',
        damageType,
        damageSource: damageType === 'damageOverTime' ? 'statusEffect' : 'basic',
        scalingComponents: damageType === 'true' ? [] : [{ stat: 'ATK', multiplier: 1.0 }],
        flatDamage: damageType === 'true' ? 1000 : undefined,
        forceCritical: false,
        forceBlock: false,
        enableAttributeForDot: enableDotAttr,
      }
    );

    return { rel, outcome };
  }, [attackerAttr, defenderAttr, damageType, enableDotAttr]);

  // Isolated Form resolution diagnostics (never mutates RIDER_DATABASE)
  const formDiagnostics = useMemo(() => {
    const kuuga = RIDER_BY_ID.heisei_01_kuuga;
    const base = getRiderBaseForm(kuuga.id);
    if (!base) return [];
    const inherited = resolveEffectiveFormTraits(kuuga, base);

    const explicitForm: RiderFormDefinition = {
      formId: 'lab_synthetic_tech',
      parentRiderId: kuuga.id,
      formName: 'Synthetic TECH Override',
      formType: 'UNLOCKABLE_FORM',
      description: 'Isolated dev-only synthetic form fixture.',
      attributeOverride: 'TECH',
      elementOverride: 'TECH',
      classOverride: null,
      statOverrides: null,
      skillReferences: null,
      assetReferences: null,
      unlockRequirement: null,
      independentRiderId: null,
      availabilityStatus: 'COMING_SOON',
    };
    const explicitResolved = resolveEffectiveFormTraits(kuuga, explicitForm);

    const legacyForm: RiderFormDefinition = {
      ...explicitForm,
      formId: 'lab_synthetic_legacy_wind',
      formName: 'Synthetic Legacy WIND Override',
      attributeOverride: null,
      elementOverride: 'WIND' as unknown as RiderAttribute,
    };
    const legacyResolved = resolveEffectiveFormTraits(kuuga, legacyForm);

    return [
      { label: 'Kuuga Base (Inherit)', expected: 'FORCE', actual: inherited.attribute },
      { label: 'Synthetic attributeOverride: TECH', expected: 'TECH', actual: explicitResolved.attribute },
      { label: 'Legacy elementOverride: WIND → NATURE', expected: 'NATURE', actual: legacyResolved.attribute },
      { label: 'Parent Rider Unmutated', expected: 'FORCE', actual: kuuga.attribute },
    ];
  }, []);

  // Safe Legacy Migration diagnostics
  const migrationSamples = useMemo(() => {
    const inputs = ['FIRE', 'WATER', 'WIND', 'LIGHT', 'DARK', 'FORCE', 'COSMIC', 'UNKNOWN_XYZ'];
    return inputs.map((raw) => ({
      raw,
      migrated: migrateLegacyAttributeValue(raw).attribute,
      filter: migrateAttributeFilter(raw),
      alreadyCanonical: isValidAttribute(raw),
    }));
  }, []);

  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-[#06080D]/85 p-3"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.overlayModal }}
      role="dialog"
      aria-modal="true"
      aria-label="Developer Attribute Lab"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden border-2 border-[#D4B477] bg-[#0C0E12] text-[#E8E9ED] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#303642] bg-[#181C24] px-4 py-2.5">
          <div>
            <h2 className="font-pixel text-[10px] tracking-wider text-[#D4B477]">
              DEV ATTRIBUTE LAB · PHASE 03.4.2-C
            </h2>
            <p className="mt-0.5 text-[10px] text-[#9299A6]">
              Read-only diagnostics using centralized Attribute Registry &amp; Damage Engine
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTestReport(runAllAttributeTests())}
              className="border border-[#45D9FF] bg-[#121822] px-2.5 py-1 font-pixel text-[8px] text-[#45D9FF] hover:bg-[#1B2638]"
            >
              RUN ATTRIBUTE TESTS
            </button>
            <button
              type="button"
              onClick={onClose}
              className="border border-[#303642] bg-[#181C24] px-2.5 py-1 font-pixel text-[8px] text-[#E8E9ED] hover:border-[#D4B477] hover:text-[#D4B477]"
            >
              CLOSE
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[11px]">
          {/* Inline Automated Test Suite Results */}
          {testReport && (
            <section className="border border-[#303642] bg-[#141820] p-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-pixel text-[8.5px] text-[#45D9FF]">
                  TEST SUITE REPORT ({testReport.passed}/{testReport.total} PASSED)
                </h3>
                <span
                  className={`font-pixel text-[8px] ${
                    testReport.failed === 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                  }`}
                >
                  {testReport.failed === 0 ? 'ALL PASSED' : `${testReport.failed} FAILED`}
                </span>
              </div>
              <div className="space-y-1">
                {testReport.results.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-[#303642]/70 bg-[#0C0E12] px-2 py-1 text-[10px]"
                  >
                    <span className={r.passed ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                      {r.passed ? 'PASS' : 'FAIL'} · {r.name}
                    </span>
                    <span className="text-[#9299A6]">{r.details}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section 1: 5 Attribute Definitions & Asset Diagnostics */}
          <section className="border border-[#303642] bg-[#141820] p-3">
            <h3 className="mb-2 font-pixel text-[8.5px] text-[#D4B477]">
              1. FIVE ATTRIBUTES &amp; ICON ASSET DIAGNOSTICS
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              {ATTRIBUTE_ORDER.map((attr) => {
                const def = ATTRIBUTES[attr];
                const status = assetStates[attr];
                return (
                  <div
                    key={attr}
                    className="flex flex-col gap-1.5 border border-[#303642] bg-[#0C0E12] p-2.5"
                    style={{ borderTopColor: def.color, borderTopWidth: '2px' }}
                  >
                    <div className="flex items-center gap-2">
                      <AttributeIcon attribute={attr} size="lg" />
                      <div>
                        <div className="font-semibold" style={{ color: def.color }}>
                          {def.displayName}
                        </div>
                        <div className="text-[9px] text-[#9299A6]">
                          {def.color} · Count: {distribution[attr]}
                        </div>
                      </div>
                    </div>
                    <p className="text-[9.5px] leading-snug text-[#9299A6]">{def.description}</p>
                    <div className="mt-auto flex items-center justify-between border-t border-[#303642]/70 pt-1 text-[9px]">
                      <span className="truncate text-[#9299A6]" title={def.iconAsset}>
                        {def.iconAsset.split('/').pop()}
                      </span>
                      <img
                        src={def.iconAsset}
                        alt=""
                        className="hidden"
                        onLoad={() =>
                          setAssetStates((prev) =>
                            prev[attr] === 'loaded' ? prev : { ...prev, [attr]: 'loaded' }
                          )
                        }
                        onError={() =>
                          setAssetStates((prev) =>
                            prev[attr] === 'error' ? prev : { ...prev, [attr]: 'error' }
                          )
                        }
                      />
                      <span
                        className={
                          status === 'loaded'
                            ? 'text-[#22C55E]'
                            : status === 'error'
                            ? 'text-[#EF4444]'
                            : 'text-[#EAB308]'
                        }
                      >
                        {status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2: 5×5 Advantage Matrix & Controlled Damage Tester */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <section className="border border-[#303642] bg-[#141820] p-3">
              <h3 className="mb-2 font-pixel text-[8.5px] text-[#D4B477]">
                2. 5×5 ATTRIBUTE ADVANTAGE MATRIX (ROW → COL)
              </h3>
              <table className="w-full border-collapse text-center text-[10px]">
                <thead>
                  <tr>
                    <th className="border border-[#303642] bg-[#181C24] p-1 text-[9px] text-[#9299A6]">
                      ATK \ DEF
                    </th>
                    {ATTRIBUTE_ORDER.map((defAttr) => (
                      <th
                        key={defAttr}
                        className="border border-[#303642] bg-[#181C24] p-1"
                        style={{ color: ATTRIBUTES[defAttr].color }}
                      >
                        <div className="flex flex-col items-center gap-0.5">
                          <AttributeIcon attribute={defAttr} size="xs" />
                          <span className="text-[8px]">{defAttr}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ATTRIBUTE_ORDER.map((atkAttr) => (
                    <tr key={atkAttr}>
                      <th
                        className="border border-[#303642] bg-[#181C24] p-1 text-left"
                        style={{ color: ATTRIBUTES[atkAttr].color }}
                      >
                        <div className="flex items-center gap-1">
                          <AttributeIcon attribute={atkAttr} size="xs" />
                          <span className="text-[8px]">{atkAttr}</span>
                        </div>
                      </th>
                      {ATTRIBUTE_ORDER.map((defAttr) => {
                        const mult = ATTRIBUTE_ADVANTAGE_MATRIX[atkAttr][defAttr];
                        const isSelected = attackerAttr === atkAttr && defenderAttr === defAttr;
                        return (
                          <td
                            key={defAttr}
                            onClick={() => {
                              setAttackerAttr(atkAttr);
                              setDefenderAttr(defAttr);
                            }}
                            className={`cursor-pointer border border-[#303642] p-1.5 tabular-nums font-semibold ${
                              mult > 1
                                ? 'bg-[#22C55E]/15 text-[#22C55E]'
                                : mult < 1
                                ? 'bg-[#EF4444]/15 text-[#EF4444]'
                                : 'bg-[#0C0E12] text-[#9299A6]'
                            } ${isSelected ? 'ring-1 ring-[#D4B477]' : ''}`}
                          >
                            {mult.toFixed(2)}×
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Controlled 1,000 Base Damage Tester */}
            <section className="border border-[#303642] bg-[#141820] p-3">
              <h3 className="mb-2 font-pixel text-[8.5px] text-[#D4B477]">
                3. CONTROLLED DAMAGE TESTER (1,000 BASE)
              </h3>
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <label className="flex flex-col gap-1">
                  <span className="text-[#9299A6]">Attacker Attribute</span>
                  <select
                    value={attackerAttr}
                    onChange={(e) => setAttackerAttr(e.target.value as RiderAttribute | 'NEUTRAL')}
                    className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[#E8E9ED]"
                  >
                    {ATTRIBUTE_ORDER.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                    <option value="NEUTRAL">NEUTRAL (null)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[#9299A6]">Defender Attribute</span>
                  <select
                    value={defenderAttr}
                    onChange={(e) => setDefenderAttr(e.target.value as RiderAttribute | 'NEUTRAL')}
                    className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[#E8E9ED]"
                  >
                    {ATTRIBUTE_ORDER.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                    <option value="NEUTRAL">NEUTRAL (null)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[#9299A6]">Damage Type</span>
                  <select
                    value={damageType}
                    onChange={(e) => setDamageType(e.target.value as DamageType)}
                    className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[#E8E9ED]"
                  >
                    <option value="direct">Direct (uses matrix)</option>
                    <option value="true">True Damage (bypasses)</option>
                    <option value="damageOverTime">DoT (neutral unless opt-in)</option>
                  </select>
                </label>
                <label className="flex items-end gap-2 pb-1">
                  <input
                    type="checkbox"
                    checked={enableDotAttr}
                    onChange={(e) => setEnableDotAttr(e.target.checked)}
                    disabled={damageType !== 'damageOverTime'}
                  />
                  <span className={damageType === 'damageOverTime' ? 'text-[#E8E9ED]' : 'text-[#9299A6]/50'}>
                    DoT Opt-In Matrix
                  </span>
                </label>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border border-[#303642] bg-[#0C0E12] p-2.5 text-center">
                <div>
                  <div className="text-[9px] text-[#9299A6]">RELATIONSHIP</div>
                  <div
                    className={`mt-0.5 font-semibold uppercase ${
                      controlledPreview.rel.attributeRelationship === 'advantage'
                        ? 'text-[#22C55E]'
                        : controlledPreview.rel.attributeRelationship === 'disadvantage'
                        ? 'text-[#EF4444]'
                        : 'text-[#E8E9ED]'
                    }`}
                  >
                    {controlledPreview.rel.attributeRelationship}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-[#9299A6]">MULTIPLIER</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#D4B477]">
                    {controlledPreview.rel.attributeMultiplier.toFixed(2)}×
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-[#9299A6]">FINAL DAMAGE</div>
                  <div className="mt-0.5 font-pixel text-[12px] tabular-nums text-[#45D9FF]">
                    {controlledPreview.outcome.ok
                      ? controlledPreview.outcome.data.calculatedDamage
                      : 'ERR'}
                  </div>
                </div>
              </div>
              <p className="mt-1.5 text-[9.5px] text-[#9299A6]">
                Fixed fixture: ATK 2,000 vs DEF 100 (DefMult 0.50 → 1,000 base), no Crit/Block/Modifiers.
              </p>
            </section>
          </div>

          {/* Section 4: All 20 Heisei Rider Assignments */}
          <section className="border border-[#303642] bg-[#141820] p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-pixel text-[8.5px] text-[#D4B477]">
                4. AUTHORITATIVE 20 HEISEI RIDER ASSIGNMENTS
              </h3>
              <div className="flex flex-wrap gap-2 text-[9.5px] tabular-nums">
                {ATTRIBUTE_ORDER.map((a) => (
                  <span key={a} style={{ color: ATTRIBUTES[a].color }}>
                    {a}: {distribution[a]}
                  </span>
                ))}
                <span className="text-[#E8E9ED]">TOTAL: {RIDER_DATABASE.length}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-5">
              {RIDER_DATABASE.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between gap-1 border bg-[#0C0E12] px-2 py-1 text-[10px] ${
                    r.id === 'heisei_08_den_o'
                      ? 'border-[#EF4444]'
                      : 'border-[#303642]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#E8E9ED]">
                      #{String(r.eraIndex).padStart(2, '0')} {r.name}
                    </div>
                    <div className="text-[8.5px] text-[#9299A6]">{r.class}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <AttributeIcon attribute={r.attribute} size="xs" />
                    <span
                      className="text-[8.5px] font-semibold"
                      style={{ color: ATTRIBUTES[r.attribute].color }}
                    >
                      {r.attribute}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Section 5 & 6: Isolated Form Resolution & Legacy Migration */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <section className="border border-[#303642] bg-[#141820] p-3">
              <h3 className="mb-2 font-pixel text-[8.5px] text-[#D4B477]">
                5. FORM ATTRIBUTE RESOLUTION (ISOLATED)
              </h3>
              <div className="space-y-1 text-[10px]">
                {formDiagnostics.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between border border-[#303642]/70 bg-[#0C0E12] px-2 py-1"
                  >
                    <span className="text-[#9299A6]">{row.label}</span>
                    <span
                      className={
                        row.actual === row.expected ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }
                    >
                      {row.actual} (exp {row.expected})
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="border border-[#303642] bg-[#141820] p-3">
              <h3 className="mb-2 font-pixel text-[8.5px] text-[#D4B477]">
                6. LEGACY MIGRATION SAFETY CHECKS
              </h3>
              <div className="grid grid-cols-2 gap-1 text-[9.5px]">
                {migrationSamples.map((m) => (
                  <div
                    key={m.raw}
                    className="flex items-center justify-between border border-[#303642]/70 bg-[#0C0E12] px-2 py-1"
                  >
                    <span className="text-[#9299A6]">{m.raw}</span>
                    <span className="text-[#E8E9ED]">
                      → {m.migrated ?? 'null'} (flt: {m.filter})
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
});

export default AttributeLabModal;
