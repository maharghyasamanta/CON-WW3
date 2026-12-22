import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_BOT_ASSIGNMENTS } from './game/ai';
import { tacticalAudio } from './game/audio';
import {
  appendWaypointOrder,
  assignOfficer,
  buyMarketResource,
  clearCampaignSave,
  createInitialGameState,
  deploySpyMission,
  issueAttackOrder,
  issueMoveOrder,
  issueStackMoveOrder,
  launchMissile,
  loadCampaign,
  recallSpyMission,
  recruitOfficer,
  saveCampaign,
  sellMarketResource,
  sendTribute,
  setArmyLoadout,
  setDiplomacy,
  setProvinceRallyPoint,
  splitArmy,
  startBuilding,
  startRecruiting,
  startResearch,
  stepSimulation,
  stopUnitOrder,
  toggleArmyBoost,
} from './game/engine';
import {
  ARENA_LIST,
  DEFAULT_ARENA_ID,
  DEFAULT_PLAYER_FACTION,
  INTEL_CORPUS,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  getFactionDef,
} from './game/mapData';
import { loadMapArtStyle, saveMapArtStyle } from './game/settings';
import {
  ArenaId,
  BotStrategyId,
  BuildingType,
  DiplomaticStatus,
  FactionId,
  GameMode,
  GameSpeed,
  GameState,
  LoadoutId,
  MapArtStyle,
  MilitaryDoctrine,
  MissileKind,
  SpyMissionType,
  TradeableResourceKey,
  UnitType,
} from './game/types';
import { AdminModal } from './components/AdminModal';
import { ArmyBar, ArmyCommandMode } from './components/ArmyBar';
import { CommandDrawers } from './components/CommandDrawers';
import { GameModals } from './components/GameModals';
import { ActiveDrawer, HudOverlay } from './components/HudOverlay';
import { ProvincePanel } from './components/ProvincePanel';
import { ResearchModal } from './components/ResearchModal';
import { SettingsModal } from './components/SettingsModal';
import { TheaterCanvas } from './components/TheaterCanvas';
import { TitleScreen } from './components/TitleScreen';

function checkAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

export default function App() {
  const [commanderName, setCommanderName] = useState('Commander');
  const [selectedFaction, setSelectedFaction] = useState<FactionId>(DEFAULT_PLAYER_FACTION);
  const [selectedArena, setSelectedArena] = useState<ArenaId>(DEFAULT_ARENA_ID);
  const [gameMode, setGameMode] = useState<GameMode>('campaign');
  const [seedInput, setSeedInput] = useState<number>(20260401);
  const [botAssignments, setBotAssignments] = useState<Record<FactionId, BotStrategyId>>(() => {
    const map: Record<FactionId, BotStrategyId> = {};
    for (const fid of PLAYABLE_FACTIONS) {
      map[fid] = DEFAULT_BOT_ASSIGNMENTS[fid] ?? 'standard';
    }
    return map;
  });
  const [doctrineAssignments, setDoctrineAssignments] = useState<Record<FactionId, MilitaryDoctrine>>(() => {
    const map: Record<FactionId, MilitaryDoctrine> = {};
    for (const fid of PLAYABLE_FACTIONS) {
      map[fid] = getFactionDef(fid).militaryDoctrine ?? 'european';
    }
    return map;
  });
  const lastSpeedRef = useRef<1 | 4 | 10>(1);
  const [hasSavedGame, setHasSavedGame] = useState(() => loadCampaign() !== null);
  const [muted, setMuted] = useState(false);
  const [artStyle, setArtStyle] = useState<MapArtStyle>(() => loadMapArtStyle());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [commandMode, setCommandMode] = useState<ArmyCommandMode>('default');
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const selectedIdsRef = useRef<string[]>([]);
  selectedIdsRef.current = selectedUnitIds;
  const [toast, setToast] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; seq: number } | null>(
    null
  );

  const handleChangeArtStyle = useCallback((style: MapArtStyle) => {
    setArtStyle(style);
    saveMapArtStyle(style);
  }, []);

  const stateRef = useRef<GameState>(
    (() => {
      const s = createInitialGameState(DEFAULT_PLAYER_FACTION, 'Commander');
      if (checkAutostart()) {
        s.phase = 'playing';
      }
      return s;
    })()
  );

  const [, setRenderTick] = useState(0);
  const syncUi = useCallback(() => {
    setRenderTick((t) => (t + 1) % 1000000);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Mirror game phase onto document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = stateRef.current.phase;
  });

  const simPhase = stateRef.current.phase;
  const simSpeed = stateRef.current.speed;

  // Main simulation loop decoupled from React reconciliation (updates UI snapshot at ~4Hz)
  useEffect(() => {
    const stInit = stateRef.current;
    const needsLoop =
      (stInit.phase === 'playing' && stInit.speed > 0) ||
      stInit.effects.length > 0 ||
      stInit.trauma > 0.01;
    if (!needsLoop) return;

    let lastTs = performance.now();
    let uiAccum = 0;
    let saveAccum = 0;
    let rafId = 0;

    const loop = (now: number) => {
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      const st = stateRef.current;
      const prevPhase = st.phase;
      stepSimulation(st, dt, {
        onCombat: (heavy) => tacticalAudio.playCombat(heavy),
        onCapture: () => tacticalAudio.playCapture(),
        onSonar: () => tacticalAudio.playSonar(),
        onAlert: () => tacticalAudio.playAlert(),
        onVictory: () => tacticalAudio.playVictory(),
      });

      if (st.phase !== prevPhase) {
        document.body.dataset.state = st.phase;
        syncUi();
      }

      uiAccum += dt;
      if (uiAccum >= 0.25 && st.phase === 'playing' && st.speed > 0) {
        uiAccum = 0;
        syncUi();
      }

      saveAccum += dt;
      if (saveAccum >= 6.0 && st.phase === 'playing' && st.speed > 0) {
        saveAccum = 0;
        saveCampaign(st);
        setHasSavedGame(true);
      }

      const keepRunning =
        (st.phase === 'playing' && st.speed > 0) ||
        st.effects.length > 0 ||
        st.trauma > 0.01;
      if (keepRunning) {
        rafId = requestAnimationFrame(loop);
      } else {
        rafId = 0;
      }
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [simPhase, simSpeed, syncUi]);

  const startNewCampaign = useCallback(
    (overrideSpeed?: GameSpeed) => {
      const arenaDef = ARENA_LIST.find((a) => a.id === selectedArena) ?? ARENA_LIST[0];
      const startSpeed: GameSpeed = overrideSpeed ?? arenaDef.speed;
      if (startSpeed !== 0) lastSpeedRef.current = startSpeed;
      const fresh = createInitialGameState(selectedFaction, commanderName, startSpeed, {
        gameMode,
        botAssignments,
        doctrineAssignments,
        seed: seedInput,
      });
      fresh.phase = 'playing';
      stateRef.current = fresh;
      document.body.dataset.state = 'playing';
      setActiveDrawer('none');
      clearCampaignSave();
      saveCampaign(fresh);
      setHasSavedGame(true);
      const capDef = fresh.selectedProvinceId ? PROVINCE_MAP[fresh.selectedProvinceId] : undefined;
      if (capDef) {
        setFocusTarget((prev) => ({ lat: capDef.lat, lng: capDef.lng, seq: (prev?.seq ?? 0) + 1 }));
      }
      tacticalAudio.playSelect();
      (document.activeElement as HTMLElement | null)?.blur?.();
      syncUi();
    },
    [botAssignments, commanderName, doctrineAssignments, gameMode, seedInput, selectedArena, selectedFaction, syncUi]
  );

  const resumeSavedCampaign = useCallback(() => {
    const saved = loadCampaign();
    if (!saved) {
      startNewCampaign();
      return;
    }
    saved.phase = 'playing';
    stateRef.current = saved;
    document.body.dataset.state = 'playing';
    setActiveDrawer('none');
    tacticalAudio.playSelect();
    syncUi();
  }, [startNewCampaign, syncUi]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const st = stateRef.current;

      if (st.phase === 'title') {
        if (tag === 'BUTTON' || target?.getAttribute('role') === 'radio') return;
        if (e.key === 'Enter') {
          e.preventDefault();
          startNewCampaign();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (commandMode !== 'default') {
          setCommandMode('default');
        } else if (activeDrawer !== 'none') {
          setActiveDrawer('none');
        } else if (st.phase === 'playing') {
          st.phase = 'paused';
          document.body.dataset.state = 'paused';
          syncUi();
        } else if (st.phase === 'paused') {
          st.phase = 'playing';
          document.body.dataset.state = 'playing';
          syncUi();
        }
        return;
      }

      if (st.phase !== 'playing') return;

      if (e.key === ' ') {
        e.preventDefault();
        if (st.speed === 0) {
          st.speed = lastSpeedRef.current;
        } else {
          lastSpeedRef.current = st.speed;
          st.speed = 0;
        }
        syncUi();
      } else if (e.key === '1') {
        st.speed = 1;
        lastSpeedRef.current = 1;
        syncUi();
      } else if (e.key === '2') {
        st.speed = 4;
        lastSpeedRef.current = 4;
        syncUi();
      } else if (e.key === '3') {
        st.speed = 10;
        lastSpeedRef.current = 10;
        syncUi();
      } else if (e.key.toLowerCase() === 'm') {
        setMuted(tacticalAudio.toggleMute());
      } else if (e.key.toLowerCase() === 'p') {
        st.phase = 'paused';
        document.body.dataset.state = 'paused';
        syncUi();
      } else if (e.key.toLowerCase() === 'r') {
        startNewCampaign();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDrawer, commandMode, startNewCampaign, syncUi]);

  const handleSelectProvince = useCallback(
    (provinceId: string) => {
      const st = stateRef.current;
      st.selectedProvinceId = provinceId;
      st.selectedUnitId = null;
      setSelectedUnitIds([]);
      setCommandMode('default');
      tacticalAudio.playSelect();
      syncUi();
    },
    [syncUi]
  );

  const handleSelectUnit = useCallback(
    (unitId: string, opts?: { additive?: boolean; selectStack?: boolean }) => {
      const st = stateRef.current;
      const unit = st.units.find((u) => u.id === unitId && u.hp > 0);
      if (!unit) return;

      let nextIds: string[];
      if (opts?.additive && unit.owner === st.playerFaction) {
        const cur = selectedIdsRef.current.filter((id) =>
          st.units.some((u) => u.id === id && u.hp > 0 && u.owner === st.playerFaction)
        );
        if (cur.includes(unitId)) {
          nextIds = cur.filter((id) => id !== unitId);
        } else {
          nextIds = [...cur, unitId];
        }
      } else if (opts?.selectStack && unit.owner === st.playerFaction && !unit.toProvinceId) {
        nextIds = st.units
          .filter(
            (u) =>
              u.hp > 0 &&
              u.owner === st.playerFaction &&
              u.provinceId === unit.provinceId &&
              !u.toProvinceId
          )
          .map((u) => u.id);
      } else {
        nextIds = [unitId];
      }

      if (nextIds.length === 0) {
        st.selectedUnitId = null;
        setSelectedUnitIds([]);
      } else {
        st.selectedUnitId = nextIds[0];
        st.selectedProvinceId = unit.provinceId;
        setSelectedUnitIds(nextIds);
      }
      setCommandMode('default');
      tacticalAudio.playSelect();
      syncUi();
    },
    [syncUi]
  );

  const handleSelectStack = useCallback(
    (unitIds: string[]) => {
      const st = stateRef.current;
      const valid = unitIds.filter((id) => st.units.some((u) => u.id === id && u.hp > 0));
      if (valid.length === 0) return;
      st.selectedUnitId = valid[0];
      setSelectedUnitIds(valid);
      setCommandMode('default');
      tacticalAudio.playSelect();
      showToast(`Selected ${valid.length} unit${valid.length === 1 ? '' : 's'}`);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleRemoveFromSelection = useCallback(
    (unitId: string) => {
      const next = selectedIdsRef.current.filter((id) => id !== unitId);
      setSelectedUnitIds(next);
      stateRef.current.selectedUnitId = next[0] ?? null;
      syncUi();
    },
    [syncUi]
  );

  const handleOrderMoveMany = useCallback(
    (unitIds: string[], targetProvinceId: string) => {
      let okCount = 0;
      let lastMsg = '';
      for (const id of unitIds) {
        const res = issueMoveOrder(stateRef.current, id, targetProvinceId);
        if (res.ok) okCount += 1;
        lastMsg = res.message;
      }
      if (okCount > 0) tacticalAudio.playDeploy();
      showToast(
        unitIds.length > 1
          ? `Dispatched ${okCount}/${unitIds.length} units to ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}`
          : lastMsg
      );
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleOrderMove = useCallback(
    (unitId: string, targetProvinceId: string) => {
      const ids = selectedIdsRef.current.includes(unitId) ? selectedIdsRef.current : [unitId];
      handleOrderMoveMany(ids, targetProvinceId);
    },
    [handleOrderMoveMany]
  );

  const handleAppendWaypoint = useCallback(
    (unitId: string, targetProvinceId: string) => {
      const ids = selectedIdsRef.current.includes(unitId) ? selectedIdsRef.current : [unitId];
      let okCount = 0;
      let lastMsg = '';
      for (const id of ids) {
        const res = appendWaypointOrder(
          stateRef.current,
          id,
          targetProvinceId,
          stateRef.current.playerFaction
        );
        if (res.ok) okCount += 1;
        lastMsg = res.message;
      }
      if (okCount > 0) tacticalAudio.playDeploy();
      showToast(
        ids.length > 1
          ? `Waypoint queued for ${okCount}/${ids.length} units`
          : lastMsg
      );
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleStopUnits = useCallback(
    (unitIds: string[]) => {
      let okCount = 0;
      let lastMsg = '';
      for (const id of unitIds) {
        const res = stopUnitOrder(stateRef.current, id, stateRef.current.playerFaction);
        if (res.ok) okCount += 1;
        lastMsg = res.message;
      }
      if (okCount > 0) tacticalAudio.playSelect();
      showToast(unitIds.length > 1 ? `Halted ${okCount} units` : lastMsg);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleOrderAttackMany = useCallback(
    (unitIds: string[], targetProvinceId: string) => {
      let okCount = 0;
      let lastMsg = '';
      for (const id of unitIds) {
        const res = issueAttackOrder(
          stateRef.current,
          stateRef.current.playerFaction,
          id,
          targetProvinceId
        );
        if (res.ok) okCount += 1;
        lastMsg = res.message;
      }
      if (okCount > 0) tacticalAudio.playAlert();
      showToast(
        unitIds.length > 1
          ? `${okCount}/${unitIds.length} units ordered to attack ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}`
          : lastMsg
      );
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleOrderAttack = useCallback(
    (unitId: string, targetProvinceId: string) => {
      const ids = selectedIdsRef.current.includes(unitId) ? selectedIdsRef.current : [unitId];
      handleOrderAttackMany(ids, targetProvinceId);
    },
    [handleOrderAttackMany]
  );

  const handleSplitArmy = useCallback(
    (unitId: string) => {
      const res = splitArmy(stateRef.current, stateRef.current.playerFaction, unitId);
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleSetLoadoutMany = useCallback(
    (unitIds: string[], loadout: LoadoutId) => {
      let okCount = 0;
      let lastMsg = '';
      for (const id of unitIds) {
        const res = setArmyLoadout(
          stateRef.current,
          stateRef.current.playerFaction,
          id,
          loadout
        );
        if (res.ok) okCount += 1;
        lastMsg = res.message;
      }
      if (okCount > 0) tacticalAudio.playSelect();
      showToast(unitIds.length > 1 ? `Updated loadout for ${okCount} units` : lastMsg);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleToggleBoostMany = useCallback(
    (unitIds: string[]) => {
      let okCount = 0;
      let lastMsg = '';
      for (const id of unitIds) {
        const res = toggleArmyBoost(stateRef.current, stateRef.current.playerFaction, id);
        if (res.ok) okCount += 1;
        lastMsg = res.message;
      }
      if (okCount > 0) tacticalAudio.playSelect();
      showToast(unitIds.length > 1 ? `Toggled Boost on ${okCount} units` : lastMsg);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleOrderStackMove = useCallback(
    (sourceProvinceId: string, targetProvinceId: string) => {
      const res = issueStackMoveOrder(
        stateRef.current,
        sourceProvinceId,
        stateRef.current.playerFaction,
        targetProvinceId
      );
      if (res.ok) tacticalAudio.playDeploy();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleRecruit = useCallback(
    (provinceId: string, unitType: UnitType) => {
      const res = startRecruiting(
        stateRef.current,
        stateRef.current.playerFaction,
        provinceId,
        unitType
      );
      if (res.ok) tacticalAudio.playDeploy();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleBuild = useCallback(
    (provinceId: string, buildingType: BuildingType) => {
      const res = startBuilding(
        stateRef.current,
        stateRef.current.playerFaction,
        provinceId,
        buildingType
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleSetRallyPoint = useCallback(
    (provinceId: string, rallyProvinceId: string | null) => {
      const res = setProvinceRallyPoint(
        stateRef.current,
        stateRef.current.playerFaction,
        provinceId,
        rallyProvinceId
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleBuyMarket = useCallback(
    (resource: TradeableResourceKey, amount?: number) => {
      const res = buyMarketResource(
        stateRef.current,
        stateRef.current.playerFaction,
        resource,
        amount
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleSellMarket = useCallback(
    (resource: TradeableResourceKey, amount?: number) => {
      const res = sellMarketResource(
        stateRef.current,
        stateRef.current.playerFaction,
        resource,
        amount
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleStartResearch = useCallback(
    (techId: string) => {
      const res = startResearch(stateRef.current, stateRef.current.playerFaction, techId);
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleSetDiplomacy = useCallback(
    (target: FactionId, status: DiplomaticStatus) => {
      const res = setDiplomacy(stateRef.current, stateRef.current.playerFaction, target, status);
      if (status === 'war') tacticalAudio.playAlert();
      else tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleSendTribute = useCallback(
    (target: FactionId) => {
      const res = sendTribute(stateRef.current, stateRef.current.playerFaction, target);
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleLaunchMissile = useCallback(
    (fromProvId: string, targetProvId: string, kind: MissileKind) => {
      const res = launchMissile(
        stateRef.current,
        stateRef.current.playerFaction,
        fromProvId,
        targetProvId,
        kind
      );
      if (res.ok) tacticalAudio.playCombat(true);
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleRecruitOfficer = useCallback(
    (officerId: string, provinceId: string) => {
      const res = recruitOfficer(
        stateRef.current,
        stateRef.current.playerFaction,
        officerId,
        provinceId
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleAssignOfficer = useCallback(
    (officerId: string, provinceId: string) => {
      const res = assignOfficer(
        stateRef.current,
        stateRef.current.playerFaction,
        officerId,
        provinceId
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleDeploySpy = useCallback(
    (provinceId: string, spyType: SpyMissionType) => {
      const res = deploySpyMission(
        stateRef.current,
        stateRef.current.playerFaction,
        provinceId,
        spyType
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleRecallSpy = useCallback(
    (spyId: string) => {
      const res = recallSpyMission(
        stateRef.current,
        stateRef.current.playerFaction,
        spyId
      );
      if (res.ok) tacticalAudio.playSelect();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleFocusProvince = useCallback(
    (provinceId?: string) => {
      if (!provinceId) return;
      const def = PROVINCE_MAP[provinceId];
      if (!def) return;
      stateRef.current.selectedProvinceId = provinceId;
      stateRef.current.selectedUnitId = null;
      setFocusTarget((prev) => ({ lat: def.lat, lng: def.lng, seq: (prev?.seq ?? 0) + 1 }));
      syncUi();
    },
    [syncUi]
  );

  const handleSpectateFaction = useCallback(
    (factionId: FactionId) => {
      const st = stateRef.current;
      if (st.gameMode !== 'spectator') return;
      if (!st.nations[factionId]) return;
      st.playerFaction = factionId;
      const capitalDef =
        PROVINCE_DEFS.find(
          (p) => !p.isSea && p.isCapital && st.provinces[p.id]?.owner === factionId
        ) ??
        PROVINCE_DEFS.find((p) => !p.isSea && st.provinces[p.id]?.owner === factionId) ??
        PROVINCE_DEFS.find((p) => !p.isSea && p.initialOwner === factionId);
      if (capitalDef) {
        st.selectedProvinceId = capitalDef.id;
        st.selectedUnitId = null;
        setFocusTarget((prev) => ({
          lat: capitalDef.lat,
          lng: capitalDef.lng,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
      tacticalAudio.playSelect();
      showToast(`Spectating ${getFactionDef(factionId).name}`);
      saveCampaign(st);
      syncUi();
    },
    [showToast, syncUi]
  );

  const gameState = stateRef.current;
  const activeSelectedIds =
    selectedUnitIds.length > 0
      ? selectedUnitIds
      : gameState.selectedUnitId
        ? [gameState.selectedUnitId]
        : [];
  const selectedUnits = activeSelectedIds
    .map((id) => gameState.units.find((u) => u.id === id && u.hp > 0))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#aad3df]">
      {gameState.phase === 'title' ? (
        <TitleScreen
          selectedFaction={selectedFaction}
          selectedArenaId={selectedArena}
          gameMode={gameMode}
          seedInput={seedInput}
          botAssignments={botAssignments}
          doctrineAssignments={doctrineAssignments}
          commanderName={commanderName}
          hasSavedCampaign={hasSavedGame}
          onSelectFaction={setSelectedFaction}
          onSelectArena={setSelectedArena}
          onSetGameMode={setGameMode}
          onSetSeed={setSeedInput}
          onSetBotAssignment={(fid, botId) =>
            setBotAssignments((prev) => ({ ...prev, [fid]: botId }))
          }
          onSetDoctrineAssignment={(fid, doc) =>
            setDoctrineAssignments((prev) => ({ ...prev, [fid]: doc }))
          }
          onChangeCommander={setCommanderName}
          onStartCampaign={(spd) => startNewCampaign(spd)}
          onResumeCampaign={resumeSavedCampaign}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <div className="relative h-full w-full">
          {/* Road Map / Military Tactical Theater Canvas */}
          <TheaterCanvas
            stateRef={stateRef}
            artStyle={artStyle}
            commandMode={commandMode}
            selectedUnitIds={activeSelectedIds}
            onSelectProvince={handleSelectProvince}
            onSelectUnit={handleSelectUnit}
            onOrderUnitMove={handleOrderMove}
            onOrderUnitAttack={handleOrderAttack}
            onAppendWaypoint={handleAppendWaypoint}
            onClearCommandMode={() => setCommandMode('default')}
            focusTarget={focusTarget}
            hasRightPanel={Boolean(gameState.selectedProvinceId)}
          />

          {/* Top Floating Pill HUD & Country Panel */}
          <HudOverlay
            gameState={gameState}
            activeDrawer={activeDrawer}
            muted={muted}
            onToggleMute={() => setMuted(tacticalAudio.toggleMute())}
            onOpenSettings={() => setSettingsOpen(true)}
            onSetSpeed={(spd) => {
              stateRef.current.speed = spd;
              if (spd !== 0) lastSpeedRef.current = spd;
              syncUi();
            }}
            onSelectSpectatorFaction={handleSpectateFaction}
            onOpenDrawer={setActiveDrawer}
            onPauseGame={() => {
              stateRef.current.phase =
                stateRef.current.phase === 'paused' ? 'playing' : 'paused';
              document.body.dataset.state = stateRef.current.phase;
              syncUi();
            }}
            onRestartGame={() => {
              stateRef.current.phase = 'title';
              document.body.dataset.state = 'title';
              setActiveDrawer('none');
              syncUi();
            }}
            onFocusProvince={handleFocusProvince}
            onBuyMarket={handleBuyMarket}
            onSellMarket={handleSellMarket}
          />

          {/* Right Province Panel */}
          <ProvincePanel
            gameState={gameState}
            provinceId={gameState.selectedProvinceId}
            selectedUnitIds={activeSelectedIds}
            artStyle={artStyle}
            onClose={() => {
              stateRef.current.selectedProvinceId = null;
              syncUi();
            }}
            onRecruit={handleRecruit}
            onBuild={handleBuild}
            onSelectUnit={handleSelectUnit}
            onSelectStack={handleSelectStack}
            onStackMove={handleOrderStackMove}
            onSetRallyPoint={handleSetRallyPoint}
            onLaunchMissile={handleLaunchMissile}
          />

          {/* Left Command Drawers (News, Diplomacy, Coalition, Espionage, Alerts, Officers, Intel AI) */}
          <CommandDrawers
            gameState={gameState}
            activeDrawer={activeDrawer}
            intelCorpus={INTEL_CORPUS}
            onClose={() => setActiveDrawer('none')}
            onFocusProvince={handleFocusProvince}
            onSetDiplomacy={handleSetDiplomacy}
            onSendTribute={handleSendTribute}
            onRecruitOfficer={handleRecruitOfficer}
            onAssignOfficer={handleAssignOfficer}
            onDeploySpy={handleDeploySpy}
            onRecallSpy={handleRecallSpy}
          />

          {/* Bottom Tactical Army Command Bar (supports multi-unit Combined Task Forces) */}
          {selectedUnits.length > 0 &&
            (activeDrawer === 'none' ||
              activeDrawer === 'admin' ||
              activeDrawer === 'research') && (
              <ArmyBar
                gameState={gameState}
                units={selectedUnits}
                artStyle={artStyle}
                hasRightPanel={Boolean(gameState.selectedProvinceId)}
                commandMode={commandMode}
                onChangeCommandMode={setCommandMode}
                onClose={() => {
                  stateRef.current.selectedUnitId = null;
                  setSelectedUnitIds([]);
                  setCommandMode('default');
                  syncUi();
                }}
                onRemoveFromSelection={handleRemoveFromSelection}
                onIsolateUnit={(uid) => handleSelectUnit(uid)}
                onSelectStack={handleSelectStack}
                onIssueMove={handleOrderMoveMany}
                onIssueAttack={handleOrderAttackMany}
                onStopUnits={handleStopUnits}
                onSplitArmy={handleSplitArmy}
                onSetLoadout={handleSetLoadoutMany}
                onToggleBoost={handleToggleBoostMany}
                onFocusProvince={handleFocusProvince}
              />
            )}

          {/* Administration Modal (City List & Build Queue) */}
          {activeDrawer === 'admin' && (
            <AdminModal
              gameState={gameState}
              onClose={() => setActiveDrawer('none')}
              onFocusProvince={handleFocusProvince}
              onStartBuilding={handleBuild}
              onStartRecruiting={handleRecruit}
              onSetRallyPoint={handleSetRallyPoint}
            />
          )}

          {/* 11-Tab Research Tree Modal */}
          {activeDrawer === 'research' && (
            <ResearchModal
              gameState={gameState}
              onClose={() => setActiveDrawer('none')}
              onStartResearch={handleStartResearch}
            />
          )}

          {/* Feedback Toast */}
          {toast && (
            <div
              role="status"
              className="pointer-events-none fixed left-1/2 top-24 z-40 -translate-x-1/2 rounded-full border border-slate-200 bg-white/95 px-4 py-1.5 text-xs font-semibold text-slate-900 shadow-lg"
            >
              {toast}
            </div>
          )}

          {/* Pause & Victory/Defeat Modals */}
          <GameModals
            gameState={gameState}
            onResume={() => {
              stateRef.current.phase = 'playing';
              document.body.dataset.state = 'playing';
              syncUi();
            }}
            onRestart={() => {
              stateRef.current.phase = 'title';
              document.body.dataset.state = 'title';
              setActiveDrawer('none');
              syncUi();
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>
      )}

      {settingsOpen && (
        <SettingsModal
          artStyle={artStyle}
          muted={muted}
          onChangeArtStyle={handleChangeArtStyle}
          onToggleMute={() => setMuted(tacticalAudio.toggleMute())}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
