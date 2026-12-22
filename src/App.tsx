import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_BOT_ASSIGNMENTS, getBotStrategy } from './game/ai';
import { tacticalAudio } from './game/audio';
import {
  assignOfficer,
  clearCampaignSave,
  createInitialGameState,
  issueMoveOrder,
  issueStackMoveOrder,
  launchMissile,
  loadCampaign,
  recruitOfficer,
  saveCampaign,
  sendTribute,
  setDiplomacy,
  startBuilding,
  startRecruiting,
  startResearch,
  stepSimulation,
} from './game/engine';
import {
  ARENA_LIST,
  DEFAULT_ARENA_ID,
  DEFAULT_PLAYER_FACTION,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  getFactionDef,
} from './game/mapData';
import {
  ArenaId,
  BotStrategyId,
  BuildingType,
  DiplomaticStatus,
  FactionId,
  GameMode,
  GameSpeed,
  GameState,
  MissileKind,
  UnitType,
} from './game/types';
import { CommandDrawers } from './components/CommandDrawers';
import { GameModals } from './components/GameModals';
import { GoogleTheaterMap } from './components/GoogleTheaterMap';
import { ActiveDrawer, HudOverlay, MapMode } from './components/HudOverlay';
import { ProvincePanel } from './components/ProvincePanel';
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
  const [botAssignments, setBotAssignments] = useState<Record<FactionId, BotStrategyId>>(() => {
    const map: Record<FactionId, BotStrategyId> = {};
    for (const fid of PLAYABLE_FACTIONS) {
      map[fid] = DEFAULT_BOT_ASSIGNMENTS[fid] ?? 'standard';
    }
    return map;
  });
  const lastSpeedRef = useRef<1 | 4 | 10>(1);
  const [hasSavedGame, setHasSavedGame] = useState(() => loadCampaign() !== null);
  const [muted, setMuted] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>('canvas');
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [toast, setToast] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; seq: number } | null>(
    null
  );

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

  // Listen for Demo Key quota-exceeded event (Google Maps Case A)
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Mirror game phase onto document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = stateRef.current.phase;
  });

  // Main simulation loop decoupled from React reconciliation (updates UI snapshot at ~4Hz)
  useEffect(() => {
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
      if (uiAccum >= 0.25 && st.phase === 'playing') {
        uiAccum = 0;
        syncUi();
      }

      saveAccum += dt;
      if (saveAccum >= 6.0 && st.phase === 'playing') {
        saveAccum = 0;
        saveCampaign(st);
        setHasSavedGame(true);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [syncUi]);

  const startNewCampaign = useCallback((overrideFaction?: FactionId, overrideMode?: GameMode) => {
    const factionToStart = overrideFaction ?? selectedFaction;
    const modeToStart = overrideMode ?? gameMode;
    const arenaDef = ARENA_LIST.find((a) => a.id === selectedArena) ?? ARENA_LIST[0];
    const startSpeed: GameSpeed = arenaDef.speed;
    lastSpeedRef.current = arenaDef.speed;
    const fresh = createInitialGameState(factionToStart, commanderName, startSpeed, {
      gameMode: modeToStart,
      botAssignments,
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
  }, [botAssignments, commanderName, gameMode, selectedArena, selectedFaction, syncUi]);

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
        if (activeDrawer !== 'none') {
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
  }, [activeDrawer, startNewCampaign, syncUi]);

  const handleSelectProvince = useCallback(
    (provinceId: string) => {
      const st = stateRef.current;
      st.selectedProvinceId = provinceId;
      st.selectedUnitId = null;
      tacticalAudio.playSelect();
      syncUi();
    },
    [syncUi]
  );

  const handleSelectUnit = useCallback(
    (unitId: string) => {
      const st = stateRef.current;
      const unit = st.units.find((u) => u.id === unitId);
      if (!unit) return;
      st.selectedUnitId = unitId;
      st.selectedProvinceId = unit.provinceId;
      tacticalAudio.playSelect();
      syncUi();
    },
    [syncUi]
  );

  const handleOrderMove = useCallback(
    (unitId: string, targetProvinceId: string) => {
      const res = issueMoveOrder(stateRef.current, unitId, targetProvinceId);
      if (res.ok) tacticalAudio.playDeploy();
      showToast(res.message);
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
      const res = startRecruiting(stateRef.current, stateRef.current.playerFaction, provinceId, unitType);
      if (res.ok) tacticalAudio.playDeploy();
      showToast(res.message);
      syncUi();
    },
    [showToast, syncUi]
  );

  const handleBuild = useCallback(
    (provinceId: string, buildingType: BuildingType) => {
      const res = startBuilding(stateRef.current, stateRef.current.playerFaction, provinceId, buildingType);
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

  const handleChangeBotAssignment = useCallback(
    (factionId: FactionId, botId: BotStrategyId) => {
      const st = stateRef.current;
      const nation = st.nations[factionId];
      if (!nation) return;
      nation.botId = botId;
      setBotAssignments((prev) => ({ ...prev, [factionId]: botId }));
      tacticalAudio.playSelect();
      showToast(`${getFactionDef(factionId).name} AI → ${getBotStrategy(botId).name}`);
      saveCampaign(st);
      syncUi();
    },
    [showToast, syncUi]
  );

  const gameState = stateRef.current;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1824]">
      {/* Demo Key Quota Banner (Case A — persists at root level) */}
      {quotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900 shadow-sm md:text-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {gameState.phase === 'title' ? (
        <TitleScreen
          commanderName={commanderName}
          selectedFaction={selectedFaction}
          selectedArena={selectedArena}
          gameMode={gameMode}
          botAssignments={botAssignments}
          hasSavedGame={hasSavedGame}
          onNameChange={setCommanderName}
          onFactionChange={setSelectedFaction}
          onArenaChange={setSelectedArena}
          onGameModeChange={setGameMode}
          onBotAssignmentChange={(fid, botId) =>
            setBotAssignments((prev) => ({ ...prev, [fid]: botId }))
          }
          onStartNew={() => startNewCampaign()}
          onResumeSaved={resumeSavedCampaign}
        />
      ) : (
        <div className="relative h-full w-full">
          {/* Active Theater Layer */}
          {mapMode === 'canvas' ? (
            <TheaterCanvas
              stateRef={stateRef}
              onSelectProvince={handleSelectProvince}
              onSelectUnit={handleSelectUnit}
              onOrderUnitMove={handleOrderMove}
              focusTarget={focusTarget}
            />
          ) : (
            <GoogleTheaterMap
              gameState={gameState}
              onSelectProvince={handleSelectProvince}
              onSelectUnit={handleSelectUnit}
            />
          )}

          {/* Low-occlusion HUD */}
          <HudOverlay
            gameState={gameState}
            muted={muted}
            mapMode={mapMode}
            activeDrawer={activeDrawer}
            onSetSpeed={(spd) => {
              stateRef.current.speed = spd;
              if (spd !== 0) lastSpeedRef.current = spd;
              syncUi();
            }}
            onToggleMute={() => setMuted(tacticalAudio.toggleMute())}
            onOpenPause={() => {
              stateRef.current.phase = 'paused';
              document.body.dataset.state = 'paused';
              syncUi();
            }}
            onRestart={() => startNewCampaign(stateRef.current.playerFaction, stateRef.current.gameMode)}
            onToggleMapMode={setMapMode}
            onToggleDrawer={(d) => setActiveDrawer((cur) => (cur === d ? 'none' : d))}
            onJumpToEvent={handleFocusProvince}
            onSpectateFaction={handleSpectateFaction}
          />

          {/* Selected Province / Unit Contextual Panel */}
          <ProvincePanel
            gameState={gameState}
            onRecruit={handleRecruit}
            onBuild={handleBuild}
            onSelectUnit={handleSelectUnit}
            onOrderMove={handleOrderMove}
            onOrderStackMove={handleOrderStackMove}
            onLaunchMissile={handleLaunchMissile}
            onClose={() => {
              stateRef.current.selectedProvinceId = null;
              stateRef.current.selectedUnitId = null;
              syncUi();
            }}
          />

          {/* Research, Diplomacy, Officers & AI Command Drawers */}
          <CommandDrawers
            activeDrawer={activeDrawer}
            gameState={gameState}
            onClose={() => setActiveDrawer('none')}
            onStartResearch={handleStartResearch}
            onSetDiplomacy={handleSetDiplomacy}
            onSendTribute={handleSendTribute}
            onRecruitOfficer={handleRecruitOfficer}
            onAssignOfficer={handleAssignOfficer}
            onFocusProvince={handleFocusProvince}
            onSpectateFaction={handleSpectateFaction}
            onChangeBotAssignment={handleChangeBotAssignment}
          />

          {/* Action Feedback Toast */}
          {toast && (
            <div
              role="status"
              className="pointer-events-none fixed left-1/2 top-16 z-40 -translate-x-1/2 rounded-md border border-sky-300/45 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg"
              style={{ backgroundColor: 'rgba(11, 24, 36, 0.94)' }}
            >
              {toast}
            </div>
          )}

          {/* Pause & End-of-Campaign Modals */}
          <GameModals
            phase={gameState.phase}
            endSnapshot={gameState.endSnapshot}
            onResume={() => {
              stateRef.current.phase = 'playing';
              document.body.dataset.state = 'playing';
              syncUi();
            }}
            onRestart={() => startNewCampaign(stateRef.current.playerFaction, stateRef.current.gameMode)}
            onReturnTitle={() => {
              stateRef.current.phase = 'title';
              document.body.dataset.state = 'title';
              setActiveDrawer('none');
              syncUi();
            }}
          />
        </div>
      )}
    </div>
  );
}
