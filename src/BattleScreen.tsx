/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RIDER_BY_ID } from './riderDatabase';
import { SKILL_DATABASE } from './skillDatabase';
import type { SkillDefinition } from './skillDatabase';
import { selectBattleHudSnapshot, selectSkillReservations } from './combat/skills';
import type { BattleHudSnapshot } from './combat/skills';
import {
  BURNING_CHURCH_STAGE,
  BATTLE_CHARACTER_SCALE_POLICY,
  DEV_MONSTER_TEST_STAGE,
  PROTOTYPE_ENEMY_PLACEHOLDERS,
  computeBattleBackgroundRect,
  getCampaignStageById,
} from './battleData';
import type { PlayerRosterSaveData } from './riderDatabase';
import type { BattleEntrySnapshot } from './teamFormation';
import {
  DEFAULT_SAVE_SLOT_ID,
  createBattleAttemptId,
  createDevPrototypeSnapshot,
  createImmutableBattleResultSnapshot,
  initializeCombatSessionFromSnapshot,
  isUnitEligibleForAction,
} from './combatState';
import type { BattleResultSnapshot, CombatSession } from './combatState';
import type { BattleSettlementOutcome } from './progression/equipmentFarming';
import { CombatSimulationDriver } from './combat/simulation';
import {
  BattleBackground,
  BattleCamera,
  BattleFormation,
} from './BattleArena';
import type { FloatingCombatTextItem } from './BattleArena';
import {
  AutoBattleControl,
  BattleBossHPBar,
  BattleControl,
  BattleOpeningBanner,
  BattleOutcomeIndicator,
  BattlePauseOverlay,
  BattleSpeedControl,
  BattleTopHUD,
  BattleWaveTransitionBanner,
  PlaybackModeControl,
  SkillInformationOverlay,
} from './BattleControls';
import { CombatStateInspector } from './CombatStateInspector';
import ActionOrderPanel from './ActionOrderPanel';
import { SkillCutsceneStage } from './UltimateCutIn';
import {
  DEFAULT_READY_ASSET_VALIDATION,
  KUUGA_SKILL_ANIMATION_CONFIG,
  getRiderSkillAnimationConfig,
  getSkillAnimationSequenceBySkillId,
  preloadAllChapter01MonsterAssets,
  resolveBattleFrameForPhase,
  resolveCinematicRoute,
  resolveEffectiveAnimationSpeed,
  useSkillCutsceneController,
} from './skillAnimation';
import type {
  CameraShakeStrength,
  CinematicActionKind,
  CutsceneCompletionReason,
  SkillPreviewAssetValidation,
} from './skillAnimation';

const SKILL_BY_ID_MAP = new Map(SKILL_DATABASE.map((s) => [s.skillId, s]));

export interface BattleScreenProps {
  battleSnapshot?: BattleEntrySnapshot | null;
  /** Authoritative player roster (read-only) for Combat Session validation. */
  roster?: PlayerRosterSaveData;
  settlementState?: BattleSettlementOutcome | null;
  onExit: () => void;
  onReturnToLobby?: () => void;
  onBattleOutcome?: (snapshot: BattleResultSnapshot) => BattleSettlementOutcome | string | null | void;
  onRetrySave?: () => void;
  onNextStage?: () => void;
}

const FLOATING_TEXT_LIFETIME_SIM_MS = 900;
const MAX_FLOATING_COMBAT_TEXTS = 18;

interface ViewportSize {
  width: number;
  height: number;
}

function readViewportSize(): ViewportSize {
  if (typeof window === 'undefined') {
    return { width: 1366, height: 768 };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

/**
 * Medium Battle Sprite standard (~30–33% visible character body height
 * relative to usable battle viewport height at Front 100% depth).
 * Gently tightened on narrower 4:3/3:2 tablets to prevent horizontal crowding.
 */
function computeMediumBaseCanvasSize(viewport: ViewportSize): number {
  const {
    targetVisibleBodyRatio,
    referenceVisibleCanvasRatio,
    minBaseCanvasPx,
    maxBaseCanvasPx,
  } = BATTLE_CHARACTER_SCALE_POLICY;

  const viewRatio = viewport.height > 0 ? viewport.width / viewport.height : 1.78;
  const aspectFactor = viewRatio < 1.55 ? 0.88 : 1.0;
  const targetVisiblePx = viewport.height * targetVisibleBodyRatio * aspectFactor;
  const rawCanvasPx = targetVisiblePx / referenceVisibleCanvasRatio;
  const widthCapPx = viewport.width * 0.235;

  return Math.round(
    Math.max(minBaseCanvasPx, Math.min(rawCanvasPx, widthCapPx, maxBaseCanvasPx))
  );
}

function createFreshCombatBundle(
  battleSnapshot: BattleEntrySnapshot | null,
  roster: PlayerRosterSaveData | undefined,
  attemptNonce: number
): { session: CombatSession; effectiveSnapshot: BattleEntrySnapshot; attemptId: string } {
  const effectiveSnapshot = battleSnapshot ?? createDevPrototypeSnapshot();
  const isDevMonsterTest = effectiveSnapshot.stageId === DEV_MONSTER_TEST_STAGE.stageId;
  const isDevFixture = !battleSnapshot || isDevMonsterTest;
  const stageDef = isDevMonsterTest
    ? DEV_MONSTER_TEST_STAGE
    : getCampaignStageById(effectiveSnapshot.stageId);
  const runtimeWaves = stageDef?.waves.map((wave, idx) => ({
    waveNumber: wave.waveNumber,
    waveLabel: wave.label,
    isBossWave: Boolean(wave.isBossWave),
    isFinalWave: idx === stageDef.waves.length - 1,
    enemies: wave.enemies,
  }));
  const session = initializeCombatSessionFromSnapshot(effectiveSnapshot, {
    roster,
    isDevFixtureSession: isDevFixture,
    stageCode: stageDef?.stageCode ?? BURNING_CHURCH_STAGE.stageCode,
    stageName: stageDef?.stageName ?? BURNING_CHURCH_STAGE.stageName,
    waveCurrent: 1,
    waveTotal: stageDef ? stageDef.waves.length : BURNING_CHURCH_STAGE.waveTotal,
    waves: runtimeWaves,
    initialReservations: effectiveSnapshot.initialReservations,
  });
  const attemptId = createBattleAttemptId(
    session.sessionId,
    session.createdAt + attemptNonce,
    DEFAULT_SAVE_SLOT_ID
  );
  return { session, effectiveSnapshot, attemptId };
}

/**
 * Phase 04.3.3 — Real-Time Sequential Basic Attack & Action Timing
 *
 * - Runs ONE authoritative CombatSimulationDriver per active CombatSession
 * - Displays unscaled 1.00s BATTLE START opening banner once per session
 * - Executes automatic front-first Basic Attacks via Phase 04.3.2 Damage Engine
 * - Updates Battlefield & Battle Control HP bars only on meaningful events
 *   (no 20Hz full-battlefield rerendering while units are waiting)
 * - Cleanly disposes simulation, listeners, and stale callbacks on exit/restart/unmount
 */
export default function BattleScreen({
  battleSnapshot = null,
  roster,
  settlementState = null,
  onExit,
  onReturnToLobby,
  onBattleOutcome,
  onRetrySave,
  onNextStage,
}: BattleScreenProps) {
  const sessionKey = battleSnapshot
    ? `${battleSnapshot.presetId}:${battleSnapshot.createdAt}`
    : 'dev_prototype';

  const [restartToken, setRestartToken] = useState(0);
  const attemptNonceRef = useRef(0);

  const initialBundle = useMemo(() => {
    attemptNonceRef.current += 1;
    return createFreshCombatBundle(battleSnapshot, roster, attemptNonceRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey, restartToken]);

  const [combatSession, setCombatSession] = useState<CombatSession>(initialBundle.session);
  const [resultSnapshot, setResultSnapshot] = useState<BattleResultSnapshot | null>(null);
  const [localSettlement, setLocalSettlement] = useState<BattleSettlementOutcome | null>(null);
  const effectiveSnapshot = initialBundle.effectiveSnapshot;
  const deployedTeamSlots = effectiveSnapshot.teamSlots;

  const [viewport, setViewport] = useState<ViewportSize>(readViewportSize);
  const [selectedSkillKey, setSelectedSkillKey] = useState<string | null>(null);
  const [inspectedSkill, setInspectedSkill] = useState<SkillDefinition | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [debugMode, setDebugMode] = useState<boolean>(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') {
      return false;
    }
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1';
  });
  const [kuugaProtoEnabled, setKuugaProtoEnabled] = useState<boolean>(true);
  const [battleHud, setBattleHud] = useState<BattleHudSnapshot>(() =>
    selectBattleHudSnapshot(initialBundle.session)
  );
  const hudSignatureRef = useRef<string>(battleHud.hudSignature);
  const [stageResultNotice, setStageResultNotice] = useState<string | null>(null);
  const [unitPassiveAuras, setUnitPassiveAuras] = useState<
    Record<
      string,
      { key: string; label: string; stacks: number; maxStacks: number; durationMs?: number }
    >
  >({});

  const driverRef = useRef<CombatSimulationDriver | null>(null);
  const [activeDriver, setActiveDriver] = useState<CombatSimulationDriver | null>(null);
  const [floatingTexts, setFloatingTexts] = useState<FloatingCombatTextItem[]>([]);
  const seenDamageEventIdsRef = useRef<Set<string>>(new Set());
  const seenCutsceneActionIdsRef = useRef<Set<string>>(new Set());
  const settledSessionIdsRef = useRef<Set<string>>(new Set());
  const onBattleOutcomeRef = useRef(onBattleOutcome);
  onBattleOutcomeRef.current = onBattleOutcome;
  const kuugaProtoEnabledRef = useRef<boolean>(kuugaProtoEnabled);
  kuugaProtoEnabledRef.current = kuugaProtoEnabled;
  const fctOffsetCounterRef = useRef<number>(0);
  const finishCleanupTimerRef = useRef<number | null>(null);
  const passiveAuraTimersRef = useRef<Map<string, number>>(new Map());

  const cutsceneHoldOwnerRef = useRef<string | null>(null);
  const finalizedHoldTokensRef = useRef<Set<string>>(new Set());
  const cutsceneFacingRef = useRef<'left' | 'right'>('right');
  const [resultCardDeferred, setResultCardDeferred] = useState(false);

  /**
   * Unified BattleScreen cinematic finalizer.
   * Ensures each (sessionId, actionId) presentation hold is released at most once,
   * never clears an unrelated hold, and never overrides explicit player pause.
   */
  const finalizeBattleCutscene = useCallback(
    (token?: string, reason: CutsceneCompletionReason = 'NORMAL_COMPLETION') => {
      const targetToken = token ?? cutsceneHoldOwnerRef.current ?? undefined;
      if (targetToken && finalizedHoldTokensRef.current.has(targetToken)) {
        return;
      }
      if (targetToken) {
        finalizedHoldTokensRef.current.add(targetToken);
      }

      if (reason === 'SESSION_DISPOSAL') {
        if (targetToken && cutsceneHoldOwnerRef.current === targetToken) {
          cutsceneHoldOwnerRef.current = null;
          driverRef.current?.setPresentationHold(false, targetToken);
        } else if (!token && cutsceneHoldOwnerRef.current) {
          const currentOwner = cutsceneHoldOwnerRef.current;
          cutsceneHoldOwnerRef.current = null;
          driverRef.current?.setPresentationHold(false, currentOwner);
        }
        setResultCardDeferred(false);
        return;
      }

      if (!targetToken || cutsceneHoldOwnerRef.current === targetToken) {
        if (cutsceneHoldOwnerRef.current === targetToken || !token) {
          cutsceneHoldOwnerRef.current = null;
        }
        if (targetToken) {
          driverRef.current?.setPresentationHold(false, targetToken);
        } else {
          driverRef.current?.setPresentationHold(false);
        }
        setResultCardDeferred(false);
      }
    },
    []
  );

  const cutsceneCtrl = useSkillCutsceneController({
    externalPaused: combatSession.isPaused,
    externalSpeed: combatSession.battleSpeed,
    autoCloseOnComplete: true,
    onCutsceneFinalize: (state, reason) => {
      const driver = driverRef.current;
      const token =
        state?.actionId && driver ? `${driver.getSessionId()}:${state.actionId}` : undefined;
      finalizeBattleCutscene(token, reason);
    },
  });
  const cutsceneCtrlRef = useRef(cutsceneCtrl);
  cutsceneCtrlRef.current = cutsceneCtrl;

  // Keep unscaled wave transition banner timing aligned with Quick/Normal playback mode
  useEffect(() => {
    driverRef.current?.setWaveTransitionQuickMode(cutsceneCtrl.pendingMode === 'quick');
  }, [cutsceneCtrl.pendingMode]);

  // Preload Chapter 01 monster sheets and portraits once so Wave 2/3 spawns never flicker
  useEffect(() => {
    preloadAllChapter01MonsterAssets();
  }, []);

  // Create, subscribe to, start, and cleanly dispose ONE simulation driver per session
  useEffect(() => {
    const freshSession = initialBundle.session;
    setCombatSession(freshSession);
    setSelectedSkillKey(null);
    setInspectedSkill(null);
    setNotice(null);
    setFloatingTexts([]);
    setUnitPassiveAuras({});
    const initialHud = selectBattleHudSnapshot(freshSession);
    hudSignatureRef.current = initialHud.hudSignature;
    setBattleHud(initialHud);
    setStageResultNotice(null);
    setResultSnapshot(null);
    setLocalSettlement(null);
    setResultCardDeferred(false);
    finalizedHoldTokensRef.current.clear();
    cutsceneCtrlRef.current.clear();
    finalizeBattleCutscene(undefined, 'SESSION_DISPOSAL');
    seenDamageEventIdsRef.current = new Set();
    seenCutsceneActionIdsRef.current = new Set();
    fctOffsetCounterRef.current = 0;
    if (finishCleanupTimerRef.current !== null) {
      window.clearTimeout(finishCleanupTimerRef.current);
      finishCleanupTimerRef.current = null;
    }
    passiveAuraTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    passiveAuraTimersRef.current.clear();

    if (freshSession.status === 'ERROR') {
      driverRef.current = null;
      setActiveDriver(null);
      return;
    }

    const driver = new CombatSimulationDriver(freshSession);
    cutsceneHoldOwnerRef.current = null;
    driverRef.current = driver;
    setActiveDriver(driver);

    const syncHudIfChanged = (candidateSession: CombatSession) => {
      const nextHud = selectBattleHudSnapshot(candidateSession);
      if (nextHud.hudSignature !== hudSignatureRef.current) {
        hudSignatureRef.current = nextHud.hudSignature;
        setBattleHud(nextHud);
      }
    };

    // Subscribe ONLY to meaningful combat events/lifecycle/controls for Battlefield rerenders.
    // Tick notifications only update the HUD snapshot when visible ceiling seconds, progress
    // buckets, or state actually change — zero per-frame React churn and zero parallel timers.
    const unsubscribe = driver.subscribe((nextSession, reason) => {
      if (driverRef.current !== driver) return;

      if (reason === 'meaningful' || reason === 'lifecycle' || reason === 'control') {
        setCombatSession(nextSession);
        syncHudIfChanged(nextSession);
      } else if (reason === 'tick') {
        syncHudIfChanged(nextSession);
      }

      if (
        nextSession.phase === 'finished' &&
        nextSession.battleOutcome &&
        !settledSessionIdsRef.current.has(initialBundle.attemptId)
      ) {
        const snapshot = createImmutableBattleResultSnapshot(nextSession, {
          attemptId: initialBundle.attemptId,
          saveSlotId: DEFAULT_SAVE_SLOT_ID,
        });
        if (snapshot) {
          settledSessionIdsRef.current.add(snapshot.attemptId);
          setResultSnapshot(snapshot);
          // Defer ONLY the visual result card while a finishing cinematic plays
          // (e.g., Mighty Kick landing/zoom-out/delayed explosion). Settlement always runs once now.
          if (cutsceneCtrlRef.current.active) {
            setResultCardDeferred(true);
          } else {
            setResultCardDeferred(false);
          }
          const outcomeRes = onBattleOutcomeRef.current?.(snapshot);
          if (typeof outcomeRes === 'string') {
            setStageResultNotice(outcomeRes);
          } else if (outcomeRes && typeof outcomeRes === 'object') {
            setLocalSettlement(outcomeRes);
            setStageResultNotice(outcomeRes.message);
          } else {
            setStageResultNotice(null);
          }
        }
      }

      // Phase 04.9-A/B: Authoritative Cinematic Router for ALL live production combat actions
      // (Manual, Auto Battle, Enemy AI) using S-Tier signatures, A-Tier templates, and B-Tier fallbacks.
      if (
        reason === 'meaningful' &&
        nextSession.phase === 'running' &&
        nextSession.activeAction &&
        (nextSession.activeAction.phase === 'windup' ||
          nextSession.activeAction.phase === 'hit')
      ) {
        const act = nextSession.activeAction;
        if (!seenCutsceneActionIdsRef.current.has(act.actionId)) {
          const allUnits = [...nextSession.playerUnits, ...nextSession.enemyUnits];
          const actor = allUnits.find((u) => u.battleUnitId === act.actorBattleUnitId);
          if (actor) {
            const skillDef = SKILL_BY_ID_MAP.get(act.skillId);
            const rawType = skillDef?.skillType ?? 'BASIC_ATTACK';
            const skillType: CinematicActionKind =
              rawType === 'ACTIVE_SKILL' ||
              rawType === 'ULTIMATE_SKILL' ||
              rawType === 'PASSIVE_SKILL'
                ? rawType
                : 'BASIC_ATTACK';
            const riderDef = actor.riderId ? RIDER_BY_ID[actor.riderId] : undefined;
            const isKuugaDisabledByDevToggle =
              actor.riderId === KUUGA_SKILL_ANIMATION_CONFIG.riderId &&
              !kuugaProtoEnabledRef.current;

            const route = resolveCinematicRoute({
              sessionId: driver.getSessionId(),
              actionId: act.actionId,
              battleUnitId: actor.battleUnitId,
              side: actor.side,
              riderId: actor.riderId,
              formId: actor.formId ?? null,
              skillId: act.skillId,
              skillName: skillDef?.skillName ?? act.skillId,
              skillType,
              targetBattleUnitId: act.targetBattleUnitId,
              mode: cutsceneCtrlRef.current.pendingMode,
              requestedSpeed: nextSession.battleSpeed,
              assetsMissing: isKuugaDisabledByDevToggle,
              unitContext: {
                riderId: actor.riderId,
                displayName: actor.displayName,
                attribute: riderDef?.attribute ?? null,
                accentColor: actor.assets?.accentColor ?? null,
                fullArtAsset: riderDef?.assets?.fullArt ?? null,
                portraitAsset: riderDef?.assets?.portrait ?? null,
                hasSkillSheet: Boolean(getRiderSkillAnimationConfig(actor.riderId)),
              },
            });

            if (
              route.sequence &&
              (route.cutsceneMode === 'mini' || route.cutsceneMode === 'fullscreen')
            ) {
              seenCutsceneActionIdsRef.current.add(act.actionId);
              const target = allUnits.find((u) => u.battleUnitId === act.targetBattleUnitId);
              const enemyMeta = target
                ? PROTOTYPE_ENEMY_PLACEHOLDERS.find((e) => e.slotId === target.slotId)
                : undefined;
              const holdToken = `${driver.getSessionId()}:${act.actionId}`;
              cutsceneFacingRef.current = actor.side === 'enemy' ? 'left' : 'right';
              cutsceneHoldOwnerRef.current = holdToken;
              driver.setPresentationHold(true, holdToken);
              try {
                cutsceneCtrlRef.current.start({
                  sequence: route.sequence,
                  actionId: act.actionId,
                  targetLabel: target?.displayName ?? enemyMeta?.displayLabel ?? 'Target',
                  targetAccentColor:
                    target?.assets.accentColor ?? enemyMeta?.accentColor ?? '#D74444',
                  targetVariant:
                    target?.assets.silhouetteVariant ?? enemyMeta?.silhouetteVariant ?? 'front',
                  targetBattleUnitId: target?.battleUnitId ?? null,
                  targetRiderId: target?.riderId ?? null,
                  targetSpriteAsset: target?.assets.battleSprite ?? null,
                  targetPortraitAsset: target?.assets.portrait ?? null,
                  targetIsDefeated: target
                    ? target.lifeState === 'defeated' || target.currentHp <= 0
                    : false,
                  targetFacing: actor.side === 'enemy' ? 'right' : 'left',
                  isDeveloperPreview: false,
                  initialSpeed: nextSession.battleSpeed,
                  onFinalize: (reason) => finalizeBattleCutscene(holdToken, reason),
                });
              } catch {
                finalizeBattleCutscene(holdToken, 'PRESENTATION_ERROR');
              }
            }
          }
        }
      }

      if (reason === 'meaningful' || reason === 'tick' || reason === 'lifecycle') {
        const seen = seenDamageEventIdsRef.current;
        const incoming: FloatingCombatTextItem[] = [];

        if (reason === 'meaningful' || reason === 'lifecycle') {
          const triggerKuugaPassiveAura = (
            ownerId: string,
            eventId: string,
            stacks: number,
            maxStacks: number
          ) => {
            const prevTimer = passiveAuraTimersRef.current.get(ownerId);
            if (prevTimer !== undefined) {
              window.clearTimeout(prevTimer);
            }
            // Passive aura duration depends strictly on battleSpeed (×1 / ×2), never Quick Mode.
            const passiveBaseMs = KUUGA_SKILL_ANIMATION_CONFIG.passive.previewDurationMs;
            const effectiveSpeed = resolveEffectiveAnimationSpeed(
              'normal',
              nextSession.battleSpeed
            );
            const clearMs = Math.max(200, Math.round(passiveBaseMs / effectiveSpeed));
            setUnitPassiveAuras((prev) => ({
              ...prev,
              [ownerId]: {
                key: eventId,
                label: 'ANCIENT WARRIOR',
                stacks,
                maxStacks,
                durationMs: Math.min(clearMs, Math.round(920 / effectiveSpeed)),
              },
            }));
            const timerId = window.setTimeout(() => {
              passiveAuraTimersRef.current.delete(ownerId);
              if (driverRef.current !== driver) return;
              setUnitPassiveAuras((prev) => {
                if (prev[ownerId]?.key !== eventId) return prev;
                const copy = { ...prev };
                delete copy[ownerId];
                return copy;
              });
            }, clearMs);
            passiveAuraTimersRef.current.set(ownerId, timerId);
          };

          for (const evt of nextSession.events) {
            if ((!evt.targetBattleUnitId && !evt.actorBattleUnitId) || seen.has(evt.eventId)) {
              continue;
            }
            const eventSimMs = evt.timestampMs ?? nextSession.simulationTimeMs;

            if (evt.type === 'PASSIVE_STACK_CHANGED') {
              seen.add(evt.eventId);
              const ownerId = evt.actorBattleUnitId ?? evt.targetBattleUnitId;
              const stackName =
                typeof evt.payload?.stackName === 'string'
                  ? evt.payload.stackName
                  : 'STACK';
              const count =
                typeof evt.payload?.count === 'number' ? evt.payload.count : 1;
              const maxStacks =
                typeof evt.payload?.maxStacks === 'number' ? evt.payload.maxStacks : count;
              if (ownerId) {
                incoming.push({
                  eventId: evt.eventId,
                  targetBattleUnitId: ownerId,
                  kind: 'passive_stack',
                  displayDamage: 0,
                  labelText: `${stackName.toUpperCase()} ${count}/${maxStacks}`,
                  isCritical: false,
                  isBlocked: false,
                  attributeRelationship: 'neutral',
                  createdAtSimMs: eventSimMs,
                  expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                  offsetIndex: fctOffsetCounterRef.current++,
                });
              }

              // Phase 04.9-P0: Trigger Kuuga Ancient Warrior golden aura strictly from authoritative passive event
              const gained =
                typeof evt.payload?.gained === 'number' ? evt.payload.gained : 0;
              if (
                ownerId &&
                evt.skillId === KUUGA_SKILL_ANIMATION_CONFIG.passive.skillId &&
                gained > 0
              ) {
                triggerKuugaPassiveAura(ownerId, evt.eventId, count, maxStacks);
              }
              continue;
            }

            if (evt.type === 'CONDITIONAL_EFFECT_APPLIED' || evt.type === 'PASSIVE_TRIGGERED') {
              seen.add(evt.eventId);
              const isKuugaAncientWarrior =
                evt.type === 'PASSIVE_TRIGGERED' &&
                evt.skillId === KUUGA_SKILL_ANIMATION_CONFIG.passive.skillId;
              // passiveEngine.ts emits PASSIVE_TRIGGERED with actorBattleUnitId=owner and targetBattleUnitId=enemy
              const displayOwnerId = isKuugaAncientWarrior
                ? (evt.actorBattleUnitId ?? evt.targetBattleUnitId)
                : evt.targetBattleUnitId;
              const skillName =
                typeof evt.payload?.skillName === 'string'
                  ? evt.payload.skillName.toUpperCase()
                  : 'PASSIVE';

              let labelText = skillName;
              if (isKuugaAncientWarrior && displayOwnerId) {
                const ownerUnit = nextSession.playerUnits.find(
                  (u) => u.battleUnitId === displayOwnerId
                );
                const maxStacks =
                  typeof evt.payload?.maxActivations === 'number' && evt.payload.maxActivations > 0
                    ? evt.payload.maxActivations
                    : 5;
                const statusStacks = ownerUnit?.statusEffects
                  .filter(
                    (s) =>
                      s.statusId === 'ATK_UP' &&
                      s.sourceSkillId === KUUGA_SKILL_ANIMATION_CONFIG.passive.skillId
                  )
                  .reduce((acc, s) => Math.max(acc, s.stacks), 0);
                const rawStacks =
                  statusStacks && statusStacks > 0
                    ? statusStacks
                    : typeof evt.payload?.activationCount === 'number'
                      ? evt.payload.activationCount
                      : 1;
                const resolvedStacks = Math.max(1, Math.min(maxStacks, rawStacks));
                labelText = `ANCIENT WARRIOR ${resolvedStacks}/${maxStacks}`;
                triggerKuugaPassiveAura(displayOwnerId, evt.eventId, resolvedStacks, maxStacks);
              }

              if (displayOwnerId) {
                incoming.push({
                  eventId: evt.eventId,
                  targetBattleUnitId: displayOwnerId,
                  kind: isKuugaAncientWarrior ? 'passive_stack' : 'passive',
                  displayDamage: 0,
                  labelText,
                  isCritical: false,
                  isBlocked: false,
                  attributeRelationship: 'neutral',
                  createdAtSimMs: eventSimMs,
                  expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                  offsetIndex: fctOffsetCounterRef.current++,
                });
              }
              continue;
            }

            if (evt.type === 'COUNTERATTACK_SCHEDULED') {
              seen.add(evt.eventId);
              const counterOwnerId = evt.actorBattleUnitId ?? evt.targetBattleUnitId;
              if (counterOwnerId) {
                incoming.push({
                  eventId: evt.eventId,
                  targetBattleUnitId: counterOwnerId,
                  kind: 'counterattack',
                  displayDamage: 0,
                  labelText: 'COUNTER',
                  isCritical: false,
                  isBlocked: false,
                  attributeRelationship: 'neutral',
                  createdAtSimMs: eventSimMs,
                  expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                  offsetIndex: fctOffsetCounterRef.current++,
                });
              }
              continue;
            }

            if (!evt.targetBattleUnitId) {
              continue;
            }

            if (evt.type === 'DAMAGE_APPLIED' && evt.damageResult) {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'damage',
                displayDamage: evt.damageResult.displayDamage,
                isCritical: evt.damageResult.isCritical,
                isBlocked: evt.damageResult.isBlocked,
                isTrueDamage: evt.damageResult.damageType === 'true',
                isSplash: evt.payload?.role === 'splash',
                hitIndex:
                  typeof evt.payload?.hitIndex === 'number'
                    ? evt.payload.hitIndex
                    : undefined,
                damagePattern:
                  typeof evt.payload?.damagePattern === 'string'
                    ? evt.payload.damagePattern
                    : undefined,
                attributeRelationship: evt.damageResult.attributeRelationship,
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'HEAL_APPLIED' && evt.healResult) {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'heal',
                displayDamage: evt.healResult.actualHpRestored,
                labelText:
                  evt.healResult.overhealing > 0
                    ? `HEAL · +${evt.healResult.overhealing} OH`
                    : 'HEAL',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'SHIELD_APPLIED' && evt.shieldResult) {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'shield',
                displayDamage: evt.shieldResult.amountApplied,
                labelText: 'SHIELD',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'SHIELD_BROKEN') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'shield_break',
                displayDamage: 0,
                labelText: 'SHIELD',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'DEATH_PREVENTION_TRIGGERED') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'death_prevention',
                displayDamage: evt.deathPreventionResult?.hpAfterSave ?? 1,
                labelText: 'DEATH PREVENTED',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'UNIT_REVIVED') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'revive',
                displayDamage: evt.reviveResult?.hpAfter ?? 1,
                labelText: 'REVIVED',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'DOT_TICK_APPLIED') {
              seen.add(evt.eventId);
              const amt =
                typeof evt.payload?.calculatedDamage === 'number'
                  ? evt.payload.calculatedDamage
                  : evt.damageResult?.calculatedDamage ?? 0;
              const statusName =
                typeof evt.payload?.displayName === 'string'
                  ? evt.payload.displayName.toUpperCase()
                  : 'DOT';
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'dot',
                displayDamage: amt,
                labelText: statusName,
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'STATUS_APPLIED') {
              seen.add(evt.eventId);
              const statusName =
                typeof evt.payload?.displayName === 'string'
                  ? evt.payload.displayName.toUpperCase()
                  : String(evt.payload?.statusId ?? 'STATUS');
              const cat = evt.payload?.category;
              const kind =
                evt.payload?.effectKind === 'CONTROL'
                  ? 'status_control'
                  : cat === 'DEBUFF'
                    ? 'status_debuff'
                    : 'status_buff';
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind,
                displayDamage: 0,
                labelText: statusName,
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'STATUS_RESISTED') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'resist',
                displayDamage: 0,
                labelText: 'RESIST',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'STATUS_IMMUNE') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'immune',
                displayDamage: 0,
                labelText: 'IMMUNE',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'STATUS_CLEANSED') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'cleanse',
                displayDamage: 0,
                labelText: 'CLEANSE',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'STATUS_DISPELLED') {
              seen.add(evt.eventId);
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'dispel',
                displayDamage: 0,
                labelText: 'DISPEL',
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'ACTION_MANIPULATED') {
              seen.add(evt.eventId);
              const mode = evt.payload?.mode === 'ADVANCE' ? 'ADV' : 'DELAY';
              const frac =
                typeof evt.payload?.fraction === 'number'
                  ? Math.round(evt.payload.fraction * 100)
                  : 0;
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'action_manip',
                displayDamage: 0,
                labelText: `${mode} ${frac}%`,
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'TEAM_AURA_APPLIED') {
              seen.add(evt.eventId);
              const skillName =
                typeof evt.payload?.skillName === 'string'
                  ? evt.payload.skillName.toUpperCase()
                  : 'AURA';
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'passive_aura',
                displayDamage: 0,
                labelText: `${skillName} AURA`,
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            } else if (evt.type === 'EQUIPMENT_LIFESTEAL_APPLIED') {
              seen.add(evt.eventId);
              const restored =
                typeof evt.payload?.actualHpRestored === 'number'
                  ? evt.payload.actualHpRestored
                  : 0;
              if (restored > 0) {
                incoming.push({
                  eventId: evt.eventId,
                  targetBattleUnitId: evt.targetBattleUnitId,
                  kind: 'lifesteal',
                  displayDamage: restored,
                  labelText: 'LIFESTEAL',
                  isCritical: false,
                  isBlocked: false,
                  attributeRelationship: 'neutral',
                  createdAtSimMs: eventSimMs,
                  expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                  offsetIndex: fctOffsetCounterRef.current++,
                });
              }
            } else if (evt.type === 'AWAKENING_EFFECT_ACTIVATED') {
              seen.add(evt.eventId);
              const label =
                typeof evt.payload?.label === 'string'
                  ? evt.payload.label.toUpperCase()
                  : 'AWAKENED';
              incoming.push({
                eventId: evt.eventId,
                targetBattleUnitId: evt.targetBattleUnitId,
                kind: 'awakening',
                displayDamage: 0,
                labelText: label,
                isCritical: false,
                isBlocked: false,
                attributeRelationship: 'neutral',
                createdAtSimMs: eventSimMs,
                expiresAtSimMs: eventSimMs + FLOATING_TEXT_LIFETIME_SIM_MS,
                offsetIndex: fctOffsetCounterRef.current++,
              });
            }
          }
          // Keep deduplication set bounded alongside the rolling combat event log
          if (seen.size > 200) {
            const recentIds = new Set(nextSession.events.map((e) => e.eventId));
            for (const id of seen) {
              if (!recentIds.has(id)) {
                seen.delete(id);
              }
            }
          }
        }

        const simNowMs = nextSession.simulationTimeMs;
        setFloatingTexts((prev) => {
          const surviving = prev.filter((item) => simNowMs < item.expiresAtSimMs);
          if (incoming.length === 0 && surviving.length === prev.length) {
            return prev;
          }
          const combined =
            incoming.length > 0 ? [...surviving, ...incoming] : surviving;
          return combined.length > MAX_FLOATING_COMBAT_TEXTS
            ? combined.slice(combined.length - MAX_FLOATING_COMBAT_TEXTS)
            : combined;
        });

        if (
          nextSession.phase === 'finished' &&
          finishCleanupTimerRef.current === null
        ) {
          finishCleanupTimerRef.current = window.setTimeout(() => {
            finishCleanupTimerRef.current = null;
            setFloatingTexts([]);
          }, FLOATING_TEXT_LIFETIME_SIM_MS + 100);
        }
      }
    });

    driver.start();

    return () => {
      unsubscribe();
      if (finishCleanupTimerRef.current !== null) {
        window.clearTimeout(finishCleanupTimerRef.current);
        finishCleanupTimerRef.current = null;
      }
      passiveAuraTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      passiveAuraTimersRef.current.clear();
      cutsceneCtrlRef.current.clear();
      finalizeBattleCutscene(undefined, 'SESSION_DISPOSAL');
      finalizedHoldTokensRef.current.clear();
      driver.setPresentationHold(false);
      if (driverRef.current === driver) {
        driverRef.current = null;
      }
      driver.dispose();
    };
  }, [initialBundle, finalizeBattleCutscene]);

  // Authoritative read-only reservation queue derived directly from CombatSession
  const reservations = useMemo(
    () => selectSkillReservations(combatSession),
    [combatSession]
  );

  useEffect(() => {
    const handleResize = () => {
      setViewport(readViewportSize());
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const handleSetPaused = useCallback((nextPaused: boolean) => {
    driverRef.current?.setPaused(nextPaused);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (cutsceneCtrlRef.current.active && !combatSession.isPaused) {
        cutsceneCtrlRef.current.cancel();
      } else if (inspectedSkill) {
        setInspectedSkill(null);
      } else if (
        combatSession.status !== 'ERROR' &&
        combatSession.phase !== 'finished' &&
        combatSession.phase !== 'disposed'
      ) {
        handleSetPaused(!combatSession.isPaused);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [combatSession.isPaused, combatSession.phase, combatSession.status, handleSetPaused, inspectedSkill]);

  const bgRect = useMemo(
    () => computeBattleBackgroundRect(viewport.width, viewport.height, BURNING_CHURCH_STAGE),
    [viewport.height, viewport.width]
  );

  const baseCanvasSize = useMemo(
    () => computeMediumBaseCanvasSize(viewport),
    [viewport]
  );

  const handleToggleReserve = useCallback(
    (teamSlotId: string, battleUnitId: string, riderId: string, skill: SkillDefinition) => {
      const driver = driverRef.current;
      if (!driver) return;

      const currentSession = driver.getSession();
      if (
        currentSession.phase !== 'running' ||
        currentSession.battleOutcome !== null ||
        currentSession.status === 'ERROR' ||
        currentSession.status === 'ABORTED'
      ) {
        return;
      }

      const unit = currentSession.playerUnits.find(
        (u) => u.battleUnitId === battleUnitId && u.slotId === teamSlotId
      );
      if (!unit || !isUnitEligibleForAction(unit)) {
        return;
      }

      // Never allow cancelling or toggling an actively executing skill through pending controls.
      if (
        currentSession.activeAction &&
        currentSession.activeAction.actorBattleUnitId === unit.battleUnitId &&
        currentSession.activeAction.skillId === skill.skillId
      ) {
        return;
      }

      const key = `${teamSlotId}:${skill.skillId}`;
      setSelectedSkillKey(key);
      setNotice(null);

      const result = driver.toggleReservation({
        teamSlotId,
        riderId,
        skillId: skill.skillId,
      });

      if (result.status === 'REMOVED') {
        setSelectedSkillKey(null);
      } else if (!result.ok && result.reason) {
        const maxRes =
          currentSession.maxSkillReservations ?? BURNING_CHURCH_STAGE.maxReservations;
        setNotice(
          result.status === 'LIMIT_REACHED'
            ? `MAX ${maxRes}`
            : result.reason
        );
      }
    },
    []
  );

  const handleCancelReservation = useCallback(
    (teamSlotId: string, skillId: string, reservationOrder: number) => {
      const driver = driverRef.current;
      if (!driver) return;
      const currentSession = driver.getSession();
      if (currentSession.phase !== 'running' || currentSession.battleOutcome !== null) {
        return;
      }
      setNotice(null);
      const res = driver.cancelReservation({ teamSlotId, skillId, reservationOrder });
      if (res.status === 'REMOVED') {
        setSelectedSkillKey((prev) => (prev === `${teamSlotId}:${skillId}` ? null : prev));
      }
    },
    []
  );

  const handleResetReservations = useCallback(() => {
    const driver = driverRef.current;
    if (!driver) return;
    const currentSession = driver.getSession();
    if (currentSession.phase !== 'running' || currentSession.battleOutcome !== null) {
      return;
    }
    driver.resetReservations();
    setSelectedSkillKey(null);
    setNotice(null);
  }, []);

  const handleToggleAuto = useCallback(() => {
    driverRef.current?.toggleAutoBattle();
  }, []);

  const handleToggleSpeed = useCallback(() => {
    const driver = driverRef.current;
    if (!driver) return;
    const currentSpeed = driver.getSession().battleSpeed;
    driver.setBattleSpeed(currentSpeed === 1 ? 2 : 1);
  }, []);

  const handleInspectSkill = useCallback((skill: SkillDefinition) => {
    setInspectedSkill(skill);
  }, []);

  const handleSetUnitHpRatio = useCallback((battleUnitId: string, ratio: number) => {
    driverRef.current?.applyDebugUnitHpRatio(battleUnitId, ratio);
  }, []);

  const handleReinitializeSession = useCallback(() => {
    setRestartToken((prev) => prev + 1);
  }, []);

  const handlePreviewKuugaCutIn = useCallback(() => {
    if (!import.meta.env.DEV) return;
    if (cutsceneCtrlRef.current.active) return;
    const driver = driverRef.current;
    const previewSpeed = driver?.getSession().battleSpeed ?? combatSession.battleSpeed;
    const canHold =
      Boolean(driver) &&
      driver!.getSession().phase === 'running' &&
      driver!.getSession().battleOutcome === null;
    const holdToken = canHold ? `${driver!.getSessionId()}:dev_preview` : undefined;
    if (holdToken && driver) {
      cutsceneHoldOwnerRef.current = holdToken;
      driver.setPresentationHold(true, holdToken);
    }
    try {
      cutsceneCtrlRef.current.start({
        sequence: KUUGA_SKILL_ANIMATION_CONFIG.sequences.ultimateSkill,
        actionId: 'dev_preview',
        targetLabel: PROTOTYPE_ENEMY_PLACEHOLDERS[0]?.displayLabel ?? 'Enemy',
        targetAccentColor: PROTOTYPE_ENEMY_PLACEHOLDERS[0]?.accentColor ?? '#D74444',
        targetVariant: PROTOTYPE_ENEMY_PLACEHOLDERS[0]?.silhouetteVariant ?? 'front',
        isDeveloperPreview: true,
        initialSpeed: previewSpeed,
        onFinalize: holdToken ? (reason) => finalizeBattleCutscene(holdToken, reason) : undefined,
      });
    } catch {
      if (holdToken) finalizeBattleCutscene(holdToken, 'PRESENTATION_ERROR');
    }
  }, [combatSession.battleSpeed, finalizeBattleCutscene]);

  const handleExitBattle = useCallback(() => {
    if (finishCleanupTimerRef.current !== null) {
      window.clearTimeout(finishCleanupTimerRef.current);
      finishCleanupTimerRef.current = null;
    }
    passiveAuraTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    passiveAuraTimersRef.current.clear();
    setResultCardDeferred(false);
    cutsceneCtrlRef.current.clear();
    finalizeBattleCutscene(undefined, 'SESSION_DISPOSAL');
    finalizedHoldTokensRef.current.clear();
    const driver = driverRef.current;
    if (driver) {
      driver.setPresentationHold(false);
      driverRef.current = null;
      driver.dispose();
    }
    setFloatingTexts([]);
    setUnitPassiveAuras({});
    seenDamageEventIdsRef.current.clear();
    seenCutsceneActionIdsRef.current.clear();
    setSelectedSkillKey(null);
    setInspectedSkill(null);
    setNotice(null);
    onExit();
  }, [onExit, finalizeBattleCutscene]);

  // Safe error boundary view for failed Combat Session initialization
  if (combatSession.status === 'ERROR') {
    const errors = combatSession.diagnostics.filter((d) => d.severity === 'error');
    return (
      <section
        className="battle-screen battle-error-screen"
        aria-label="Battle initialization error"
        data-session-id={combatSession.sessionId}
        data-battle-status={combatSession.status}
      >
        <div className="battle-error-panel" role="alert">
          <div className="font-pixel text-xs tracking-[0.08em] text-[#EF4444]">
            BATTLE INITIALIZATION ERROR
          </div>
          <p className="mt-2 text-xs text-[#9299A6]">
            Unable to initialize combat session. Your saved Team Preset and Rider data were not modified.
          </p>
          <ul className="battle-error-list">
            {(errors.length > 0 ? errors : combatSession.diagnostics).map((diag, idx) => (
              <li key={`${diag.code}_${idx}`}>
                <span className="font-mono text-[#D4B477]">[{diag.code}]</span> {diag.message}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={handleExitBattle}
            className="battle-modal-primary-btn mt-4"
          >
            RETURN TO TEAM FORMATION
          </button>
        </div>
      </section>
    );
  }

  const showOpeningBanner = combatSession.phase === 'opening' && !combatSession.openingCompleted;
  const activeCutscene = cutsceneCtrl.active;
  const isFullscreenCutscene = activeCutscene?.sequence.cutsceneMode === 'fullscreen';
  const hideHudForCutscene = Boolean(activeCutscene);
  const activeKuugaShake = useMemo<CameraShakeStrength>(() => {
    if (!kuugaProtoEnabled || !combatSession.activeAction) {
      return 'none';
    }
    const act = combatSession.activeAction;
    if (act.phase !== 'hit') return 'none';
    const actor = combatSession.playerUnits.find((u) => u.battleUnitId === act.actorBattleUnitId);
    if (!actor || actor.riderId !== KUUGA_SKILL_ANIMATION_CONFIG.riderId) return 'none';
    const seq = getSkillAnimationSequenceBySkillId(actor.riderId, act.skillId);
    if (!seq) return 'none';
    return resolveBattleFrameForPhase(seq, 'hit').cameraShake;
  }, [combatSession.activeAction, combatSession.playerUnits, kuugaProtoEnabled]);

  return (
    <section
      className="battle-screen"
      aria-label="Burning Church battle scene"
      data-stage-id={combatSession.stageId}
      data-session-id={combatSession.sessionId}
      data-battle-status={combatSession.status}
      data-session-phase={combatSession.phase}
      data-auto-ui={battleHud.isAutoBattleEnabled ? 'ON' : 'OFF'}
      data-control-mode={battleHud.battleControlMode}
      data-speed-ui={combatSession.battleSpeed}
      data-paused={combatSession.isPaused ? 'true' : 'false'}
      data-debug-mode={debugMode ? 'ON' : 'OFF'}
    >
      {/* Battlefield Camera, Floor-Locked Dedicated Background & Formation */}
      <div
        className={isFullscreenCutscene ? 'pointer-events-none invisible' : undefined}
        aria-hidden={isFullscreenCutscene || undefined}
      >
        <BattleCamera
          mode={BURNING_CHURCH_STAGE.activeCameraMode}
          shakeStrength={activeKuugaShake}
          shakeKey={combatSession.activeAction?.actionId}
          isPaused={combatSession.isPaused}
        >
          <BattleBackground
            backgroundAsset={BURNING_CHURCH_STAGE.backgroundAsset}
            stageName={combatSession.stageName}
            bgRect={bgRect}
          />

          <BattleFormation
            teamSlots={deployedTeamSlots}
            enemies={PROTOTYPE_ENEMY_PLACEHOLDERS}
            playerUnits={combatSession.playerUnits}
            enemyUnits={combatSession.enemyUnits}
            activeAction={combatSession.activeAction}
            isPaused={combatSession.isPaused}
            battleSpeed={combatSession.battleSpeed}
            floatingTexts={floatingTexts}
            baseCanvasSize={baseCanvasSize}
            bgRect={bgRect}
            floorRegion={BURNING_CHURCH_STAGE.floorRegion}
            debugMode={debugMode && !hideHudForCutscene}
            kuugaPrototypeEnabled={kuugaProtoEnabled}
            unitPassiveAuras={kuugaProtoEnabled ? unitPassiveAuras : undefined}
            sessionId={combatSession.sessionId}
            waveCurrent={combatSession.waveCurrent}
            isQuickMode={cutsceneCtrl.pendingMode === 'quick'}
          />
        </BattleCamera>
      </div>

      {/* Lightweight Premium Metallic Pixel "BATTLE START" Opening Banner (1.00s unscaled) */}
      {showOpeningBanner && !hideHudForCutscene && <BattleOpeningBanner />}

      {/* Authoritative Boss Encounter HP Plate (visible while a living Boss exists) */}
      {!hideHudForCutscene &&
        combatSession.phase === 'running' &&
        combatSession.waveTransitionState !== 'TRANSITIONING' &&
        (() => {
          const livingBoss = combatSession.enemyUnits.find(
            (u) => u.isBoss && u.lifeState !== 'defeated' && u.currentHp > 0
          );
          if (!livingBoss) return null;
          const totalPhases = livingBoss.bossPhases?.length ?? 0;
          const triggeredCount = (combatSession.bossPhaseTriggeredKeys ?? []).filter((k) =>
            k.startsWith(`${livingBoss.battleUnitId}:`)
          ).length;
          return (
            <BattleBossHPBar
              name={livingBoss.displayName}
              title={livingBoss.bossTitle}
              portraitAsset={livingBoss.assets.portrait}
              currentHP={livingBoss.currentHp}
              maxHP={livingBoss.maxHp}
              shieldAmount={livingBoss.currentShield ?? 0}
              phaseCurrent={totalPhases > 0 ? Math.min(totalPhases + 1, triggeredCount + 1) : undefined}
              phaseTotal={totalPhases > 0 ? totalPhases + 1 : undefined}
              statuses={livingBoss.statusEffects
                .filter((st) => st.metadata?.hideFromStatusBar !== true)
                .map((st) => ({
                  statusId: String(st.statusId),
                  category:
                    st.effectKind === 'SHIELD' || String(st.statusId).toUpperCase() === 'SHIELD'
                      ? 'SHIELD'
                      : st.effectKind === 'CONTROL'
                        ? 'CONTROL'
                        : st.category === 'DEBUFF'
                          ? 'DEBUFF'
                          : 'BUFF',
                  instanceId: st.instanceId,
                  displayName: st.displayName,
                  stacks: st.stacks,
                }))}
            />
          );
        })()}

      {/* Multi-Wave Transition Banner (unscaled real time, freezes simulation clock) */}
      {!hideHudForCutscene && combatSession.waveTransitionState === 'TRANSITIONING' && (
        <BattleWaveTransitionBanner
          completedLabel={combatSession.waveTransitionCompletedLabel}
          nextLabel={combatSession.waveTransitionNextLabel}
        />
      )}

      {/* Terminal Outcome & Results Card (Victory / Defeat / Draw) */}
      {combatSession.phase === 'finished' &&
        combatSession.battleOutcome &&
        !hideHudForCutscene &&
        !resultCardDeferred &&
        (() => {
          const matchesAttempt = (s: BattleSettlementOutcome | null): boolean => {
            if (!s || !resultSnapshot) return false;
            if (s.receipt?.attemptId === resultSnapshot.attemptId) return true;
            if (s.inventory?.pendingBattleSettlement?.attemptId === resultSnapshot.attemptId) {
              return true;
            }
            return false;
          };
          const activeSettlement = matchesAttempt(settlementState)
            ? settlementState
            : matchesAttempt(localSettlement)
              ? localSettlement
              : localSettlement ?? settlementState;
          const receipt = activeSettlement?.receipt ?? null;
          const resolvedOutcome = resultSnapshot?.outcome ?? combatSession.battleOutcome;
          const resolvedDurationSec = resultSnapshot
            ? resultSnapshot.simulationDurationMs / 1000
            : combatSession.simulationTimeMs / 1000;
          const resolvedActions = resultSnapshot?.actionCount ?? combatSession.actionSequence;
          const resolvedSurviving =
            resultSnapshot?.statistics.survivingAllies ??
            combatSession.playerUnits.filter((u) => u.currentHp > 0).length;
          const resolvedTotalAllies =
            resultSnapshot?.statistics.totalAllies ?? combatSession.playerUnits.length;

          return (
            <BattleOutcomeIndicator
              outcome={resolvedOutcome}
              stageCode={resultSnapshot?.stageCode ?? combatSession.stageCode}
              stageName={resultSnapshot?.stageName ?? combatSession.stageName}
              durationSeconds={resolvedDurationSec}
              actionsCount={resolvedActions}
              survivingAllies={resolvedSurviving}
              totalAllies={resolvedTotalAllies}
              resultNotice={activeSettlement?.message ?? stageResultNotice}
              settlementStatus={
                activeSettlement?.settlementStatus ??
                (resultSnapshot ? 'PENDING' : 'PROCESSING')
              }
              settlementError={activeSettlement?.error ?? null}
              isFirstClear={receipt?.isFirstClear ?? null}
              rewardConfigStatus={receipt?.rewardConfigStatus ?? null}
              goldGranted={receipt?.goldGranted ?? 0}
              expGranted={receipt?.expGranted ?? 0}
              itemsGranted={receipt?.itemsGranted ?? []}
              equipmentGranted={receipt?.equipmentGranted ?? []}
              equipmentDropsBlockedByCapacity={receipt?.equipmentDropsBlockedByCapacity ?? 0}
              dungeonUnlocksCount={receipt?.dungeonUnlocksGranted.length ?? 0}
              characterProgressions={receipt?.characterProgressions ?? []}
              controlModeLabel={resultSnapshot?.controlMode}
              nextDestinationLabel={activeSettlement?.nextDestination?.label ?? null}
              battleDetails={resultSnapshot?.statistics ?? null}
              onRetrySave={onRetrySave}
              onNextStage={activeSettlement?.nextDestination ? onNextStage : undefined}
              onRestart={handleReinitializeSession}
              onExit={handleExitBattle}
              onReturnToLobby={onReturnToLobby}
            />
          );
        })()}

      {/* Top Floating Battle HUD (hidden visually during cinematics) */}
      {!hideHudForCutscene && (
        <BattleTopHUD
          stageCode={combatSession.stageCode}
          stageName={combatSession.stageName}
          waveCurrent={combatSession.waveCurrent}
          waveTotal={combatSession.waveTotal}
          battleStateLabel={battleHud.battleStateLabel}
          activeActionLabel={
            battleHud.activeCasterName && battleHud.activeSkillName
              ? `${battleHud.activeCasterName.replace(/^Kamen Rider\s+/i, '')} · ${battleHud.activeSkillName}`
              : null
          }
          livingCounts={{
            alliesAlive: battleHud.livingAlliesCount,
            alliesTotal: battleHud.totalAlliesCount,
            enemiesAlive: battleHud.livingEnemiesCount,
            enemiesTotal: battleHud.totalEnemiesCount,
          }}
          onPause={() => handleSetPaused(true)}
        />
      )}

      {/* Left-Side Compact HSR-Inspired Dynamic Action Order Panel (hidden during cinematics) */}
      {!hideHudForCutscene && (
        <ActionOrderPanel session={combatSession} driver={activeDriver} />
      )}

      {/* Bottom-Left Compact Utility Controls (hidden during cinematics) */}
      {!hideHudForCutscene && (
        <div className="battle-bottom-left" aria-label="Battle utility toggles">
          <AutoBattleControl
            enabled={battleHud.isAutoBattleEnabled}
            disabled={
              combatSession.phase === 'finished' ||
              combatSession.phase === 'disposed' ||
              combatSession.status === 'ABORTED' ||
              combatSession.battleOutcome !== null
            }
            onToggle={handleToggleAuto}
          />
          <BattleSpeedControl
            speed={combatSession.battleSpeed}
            quickModeActive={cutsceneCtrl.pendingMode === 'quick'}
            onToggle={handleToggleSpeed}
          />
          <PlaybackModeControl
            mode={cutsceneCtrl.pendingMode}
            onToggle={() =>
              cutsceneCtrl.setMode(cutsceneCtrl.pendingMode === 'quick' ? 'normal' : 'quick')
            }
          />
        </div>
      )}

      {/* Bottom-Right Authoritative 7K Battle Control & Live 3-Slot FIFO Action Queue */}
      {!hideHudForCutscene && (
        <BattleControl
          teamSlots={deployedTeamSlots}
          playerUnits={combatSession.playerUnits}
          battleHud={battleHud}
          reservations={reservations}
          maxReservations={combatSession.maxSkillReservations ?? BURNING_CHURCH_STAGE.maxReservations}
          selectedSkillKey={selectedSkillKey}
          notice={notice}
          isBattleFinished={combatSession.phase === 'finished'}
          onToggleReserve={handleToggleReserve}
          onCancelReservation={handleCancelReservation}
          onResetReservations={handleResetReservations}
          onInspectSkill={handleInspectSkill}
        />
      )}

      {/* Developer-ONLY Combat State Inspector (hidden during cinematics & prod builds) */}
      {import.meta.env.DEV && debugMode && !hideHudForCutscene && (
        <CombatStateInspector
          session={combatSession}
          driver={activeDriver}
          onSetUnitHpRatio={handleSetUnitHpRatio}
          onReinitialize={handleReinitializeSession}
          kuugaProtoEnabled={kuugaProtoEnabled}
          onToggleKuugaProto={() => setKuugaProtoEnabled((prev) => !prev)}
          onPreviewKuugaCutIn={handlePreviewKuugaCutIn}
        />
      )}

      {/* Shared Immersive Skill Cutscene Stage (Mini for Active, Fullscreen for Ultimate) */}
      {activeCutscene && (() => {
        const hasSheet = Boolean(getRiderSkillAnimationConfig(activeCutscene.sequence.riderId));
        const activeRider = RIDER_BY_ID[activeCutscene.sequence.riderId];
        const validation: SkillPreviewAssetValidation = {
          ...DEFAULT_READY_ASSET_VALIDATION,
          hasSkillSheet: hasSheet,
          hasFullArt: hasSheet || Boolean(activeRider?.assets?.fullArt),
        };
        const liveTargetUnit = activeCutscene.targetBattleUnitId
          ? [...combatSession.enemyUnits, ...combatSession.playerUnits].find(
              (u) => u.battleUnitId === activeCutscene.targetBattleUnitId
            )
          : undefined;
        const liveTargetDefeated =
          !activeCutscene.isDeveloperPreview &&
          Boolean(
            liveTargetUnit
              ? liveTargetUnit.lifeState === 'defeated' || liveTargetUnit.currentHp <= 0
              : activeCutscene.targetIsDefeated
          );
        return (
          <SkillCutsceneStage
            cutscene={activeCutscene}
            backgroundAsset={BURNING_CHURCH_STAGE.backgroundAsset}
            canvasPx={Math.round(baseCanvasSize * (activeCutscene.sequence.cutsceneMode === 'fullscreen' ? 1.18 : 1.04))}
            facing={cutsceneFacingRef.current}
            externalPaused={combatSession.isPaused}
            showMinimalControls={true}
            layout="overlay"
            assetValidation={validation}
            pendingMode={cutsceneCtrl.pendingMode}
            targetIsDefeated={liveTargetDefeated}
            onTogglePause={() => cutsceneCtrl.togglePause()}
            onToggleMode={() =>
              cutsceneCtrl.setMode(cutsceneCtrl.pendingMode === 'quick' ? 'normal' : 'quick')
            }
            onToggleSpeed={handleToggleSpeed}
            onCancel={() => cutsceneCtrl.cancel('PLAYER_SKIP')}
          />
        );
      })()}

      {/* Skill Information Overlay (long-press / right-click / i button) */}
      {inspectedSkill && !hideHudForCutscene && (
        <SkillInformationOverlay
          skill={inspectedSkill}
          onClose={() => setInspectedSkill(null)}
        />
      )}

      {/* Lightweight Presentation Pause Overlay */}
      {combatSession.isPaused && combatSession.phase !== 'finished' && (
        <BattlePauseOverlay
          stageCode={combatSession.stageCode}
          stageName={combatSession.stageName}
          debugMode={debugMode}
          onToggleDebug={
            import.meta.env.DEV ? () => setDebugMode((prev) => !prev) : undefined
          }
          onResume={() => handleSetPaused(false)}
          onExit={handleExitBattle}
        />
      )}
    </section>
  );
}
