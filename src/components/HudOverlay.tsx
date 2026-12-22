import {
  Award,
  BrainCircuit,
  FastForward,
  FlaskConical,
  Globe,
  Handshake,
  Map as MapIcon,
  Menu,
  Newspaper,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getBotCampaignPlan } from '../game/ai';
import { PLAYABLE_FACTIONS, PROVINCE_MAP, getFactionDef } from '../game/mapData';
import {
  formatDuration,
  getCoalitionVictoryPoints,
  getNationIncomePerHour,
  getVictoryPoints,
} from '../game/rules';
import { FactionId, GameSpeed, GameState } from '../game/types';

export type ActiveDrawer = 'none' | 'news' | 'research' | 'diplomacy' | 'officers' | 'intel';
export type MapMode = 'canvas' | 'satellite';

interface HudOverlayProps {
  gameState: GameState;
  muted: boolean;
  mapMode: MapMode;
  activeDrawer: ActiveDrawer;
  onSetSpeed: (speed: GameSpeed) => void;
  onToggleMute: () => void;
  onOpenPause: () => void;
  onRestart: () => void;
  onToggleMapMode: (mode: MapMode) => void;
  onToggleDrawer: (drawer: ActiveDrawer) => void;
  onJumpToEvent: (provinceId?: string) => void;
  onSpectateFaction?: (factionId: FactionId) => void;
}

export function HudOverlay({
  gameState,
  muted,
  mapMode,
  activeDrawer,
  onSetSpeed,
  onToggleMute,
  onOpenPause,
  onRestart,
  onToggleMapMode,
  onToggleDrawer,
  onJumpToEvent,
  onSpectateFaction,
}: HudOverlayProps) {
  const nation = gameState.nations[gameState.playerFaction];
  const fDef = getFactionDef(gameState.playerFaction);
  const vp = getVictoryPoints(gameState, gameState.playerFaction);
  const coalitionVp = getCoalitionVictoryPoints(gameState, gameState.playerFaction);
  const income = getNationIncomePerHour(gameState, gameState.playerFaction);
  const vpPct = Math.min(100, Math.round((vp / Math.max(1, gameState.vpTarget)) * 100));
  const latestEvent = gameState.events[0];
  const researchRemaining = nation.tech.activeId ? formatDuration(nation.tech.remainingSec) : null;
  const activePlan =
    gameState.gameMode === 'spectator'
      ? getBotCampaignPlan(gameState, gameState.playerFaction)
      : null;
  const planTargetName = activePlan?.targetProvinceId
    ? (PROVINCE_MAP[activePlan.targetProvinceId]?.name ?? activePlan.targetProvinceId)
    : activePlan?.stagingProvinceId
      ? (PROVINCE_MAP[activePlan.stagingProvinceId]?.name ?? activePlan.stagingProvinceId)
      : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Top Perimeter Command Bar */}
      <div className="flex flex-wrap items-start justify-between gap-2 p-2.5">
        {/* Left: Nation, Day/Clock & Resources */}
        <div
          className="pointer-events-auto flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-lg border border-sky-200/25 px-3 py-1.5 shadow-lg"
          style={{ backgroundColor: 'rgba(11, 24, 36, 0.9)' }}
        >
          <div className="flex items-center gap-2 pr-2 border-r border-slate-600/50">
            <span
              className="inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-white/50"
              style={{ backgroundColor: fDef.color }}
            />
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 font-display text-sm font-bold tracking-wide text-white whitespace-nowrap">
                {gameState.gameMode === 'spectator' && onSpectateFaction ? (
                  <label className="flex items-center gap-1.5">
                    <span className="sr-only">Spectate country</span>
                    <select
                      aria-label="Spectate country"
                      value={gameState.playerFaction}
                      onChange={(e) => {
                        onSpectateFaction(e.target.value as FactionId);
                        e.currentTarget.blur();
                      }}
                      className="max-w-[195px] truncate rounded border border-amber-300/40 bg-slate-900/95 px-1.5 py-0.5 font-display text-xs font-bold tracking-wide text-amber-200 outline-none hover:border-amber-300 focus:border-sky-400 cursor-pointer"
                    >
                      {PLAYABLE_FACTIONS.map((fid) => {
                        const def = getFactionDef(fid);
                        const bot = gameState.nations[fid]?.botId;
                        return (
                          <option key={fid} value={fid} className="bg-slate-900 text-white">
                            {def.shortName} · {def.name}
                            {bot ? ` (${bot.replace(/_/g, ' ').toUpperCase()})` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                ) : (
                  <span>{gameState.gameMode === 'spectator' ? 'SPECTATOR' : fDef.shortName}</span>
                )}
                <span>· Day {gameState.day}</span>
              </div>
              <div className="flex items-center gap-1.5 font-mono-nums text-[10px] text-sky-300">
                <span>{String(gameState.hour).padStart(2, '0')}:00 HRS</span>
                {gameState.gameMode === 'spectator' && (
                  <span className="font-sans text-[9px] font-semibold uppercase tracking-wider text-amber-300">
                    Spectator
                  </span>
                )}
                {activePlan && (
                  <span
                    title={activePlan.strategyNote}
                    className={`truncate max-w-[140px] font-sans text-[9px] font-bold uppercase tracking-wider ${
                      activePlan.stance === 'defend'
                        ? 'text-red-300'
                        : activePlan.stance === 'flank' || activePlan.stance === 'siege'
                          ? 'text-amber-200'
                          : activePlan.stance === 'conquer' || activePlan.stance === 'blitz'
                            ? 'text-emerald-300'
                            : 'text-slate-300'
                    }`}
                  >
                    · {activePlan.stance}
                    {planTargetName ? ` ${planTargetName}` : ''}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs tabular-nums">
            <div className="min-w-[68px] leading-tight">
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-[10px] font-medium text-slate-400">VP</span>
                <span className="font-mono-nums font-bold text-amber-300">
                  {vp}/{gameState.vpTarget}
                </span>
              </div>
              <div className="mt-0.5 h-1 w-full overflow-hidden rounded bg-slate-800">
                <div className="h-full bg-amber-400" style={{ width: `${vpPct}%` }} />
              </div>
              {coalitionVp > vp && (
                <div className="font-mono-nums text-[9px] text-emerald-300">
                  Coal. {coalitionVp}
                </div>
              )}
            </div>
            <div className="leading-tight">
              <span className="block text-[10px] font-medium text-slate-400">Funds</span>
              <div className="flex items-baseline gap-1 font-mono-nums">
                <span className="font-semibold text-emerald-300">
                  {Math.floor(nation.resources.funds)}
                </span>
                <span className="text-[9px] text-emerald-400/80">+{Math.round(income.funds)}</span>
              </div>
            </div>
            <div className="leading-tight">
              <span className="block text-[10px] font-medium text-slate-400">Supplies</span>
              <div className="flex items-baseline gap-1 font-mono-nums">
                <span className="font-semibold text-slate-100">
                  {Math.floor(nation.resources.supplies)}
                </span>
                <span className="text-[9px] text-slate-400">+{Math.round(income.supplies)}</span>
              </div>
            </div>
            <div className="leading-tight">
              <span className="block text-[10px] font-medium text-slate-400">Fuel</span>
              <div className="flex items-baseline gap-1 font-mono-nums">
                <span className="font-semibold text-sky-300">
                  {Math.floor(nation.resources.fuel)}
                </span>
                <span className="text-[9px] text-sky-400/80">+{Math.round(income.fuel)}</span>
              </div>
            </div>
            <div className="hidden sm:block leading-tight">
              <span className="block text-[10px] font-medium text-slate-400">Manpower</span>
              <div className="flex items-baseline gap-1 font-mono-nums">
                <span className="font-semibold text-slate-100">
                  {Math.floor(nation.resources.manpower)}
                </span>
                <span className="text-[9px] text-slate-400">+{Math.round(income.manpower)}</span>
              </div>
            </div>
            <div className="hidden sm:block leading-tight">
              <span className="block text-[10px] font-medium text-slate-400">Rare</span>
              <div className="flex items-baseline gap-1 font-mono-nums">
                <span className="font-semibold text-amber-200">
                  {Math.floor(nation.resources.rare)}
                </span>
                <span className="text-[9px] text-amber-300/80">+{Math.round(income.rare)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Speed, Map Switcher, Drawers & Utilities */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {/* Speed Controls */}
          <div
            className="flex items-center gap-0.5 rounded-lg border border-sky-200/25 p-0.5 shadow-lg"
            style={{ backgroundColor: 'rgba(11, 24, 36, 0.9)' }}
            role="group"
            aria-label="Simulation speed"
          >
            {([0, 1, 4, 10] as const).map((spd) => {
              const active = gameState.speed === spd;
              return (
                <button
                  key={spd}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSetSpeed(spd);
                  }}
                  aria-label={spd === 0 ? 'Pause simulation' : `Speed ${spd}x`}
                  className={`flex h-7 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-700/60 hover:text-white'
                  }`}
                >
                  {spd === 0 ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : spd === 10 ? (
                    <FastForward className="h-3 w-3" />
                  ) : null}
                  <span>{spd === 0 ? 'Hold' : `${spd}x`}</span>
                </button>
              );
            })}
          </div>

          {/* Map Layer Switch */}
          <div
            className="flex items-center gap-0.5 rounded-lg border border-sky-200/25 p-0.5 shadow-lg"
            style={{ backgroundColor: 'rgba(11, 24, 36, 0.9)' }}
            role="group"
            aria-label="Map layer"
          >
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMapMode('canvas');
              }}
              className={`flex h-7 items-center gap-1 rounded px-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                mapMode === 'canvas'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-700/60 hover:text-white'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Tactical</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMapMode('satellite');
              }}
              className={`flex h-7 items-center gap-1 rounded px-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                mapMode === 'satellite'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-700/60 hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Google Maps</span>
            </button>
          </div>

          {/* Utility Icon Buttons */}
          <div
            className="flex items-center gap-1 rounded-lg border border-sky-200/25 p-0.5 shadow-lg"
            style={{ backgroundColor: 'rgba(11, 24, 36, 0.9)' }}
          >
            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-700/60 hover:text-white cursor-pointer"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Open pause menu"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenPause();
              }}
              className="flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-700/60 hover:text-white cursor-pointer"
            >
              <Menu className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Restart campaign"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-700/60 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Right: Command Drawers + Latest Dispatch Line */}
      <div className="flex items-end justify-end gap-2 p-2.5">
        {latestEvent && (
          <button
            type="button"
            onClick={() => onJumpToEvent(latestEvent.provinceId)}
            className="pointer-events-auto hidden max-w-[340px] truncate rounded-md border border-slate-600/50 px-3 py-1.5 text-left text-xs text-slate-200 hover:border-sky-400/60 hover:text-white cursor-pointer lg:block"
            style={{ backgroundColor: 'rgba(11, 24, 36, 0.88)' }}
          >
            <span className="font-mono-nums mr-1.5 text-[10px] text-sky-300">
              D{latestEvent.day} {String(latestEvent.hour).padStart(2, '0')}h
            </span>
            {latestEvent.text}
          </button>
        )}

        <div
          className="pointer-events-auto flex items-center gap-1 rounded-lg border border-sky-200/25 p-1 shadow-lg"
          style={{ backgroundColor: 'rgba(11, 24, 36, 0.92)' }}
        >
          <button
            type="button"
            onClick={() => onToggleDrawer('news')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'news'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-200 hover:bg-slate-700/70'
            }`}
          >
            <Newspaper className="h-3.5 w-3.5" />
            <span>News</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleDrawer('research')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'research'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-200 hover:bg-slate-700/70'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>{researchRemaining !== null ? `Research · ${researchRemaining}` : 'Research'}</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleDrawer('diplomacy')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'diplomacy'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-200 hover:bg-slate-700/70'
            }`}
          >
            <Handshake className="h-3.5 w-3.5" />
            <span>Diplomacy</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleDrawer('officers')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'officers'
                ? 'bg-amber-400 text-slate-950'
                : 'text-slate-200 hover:bg-slate-700/70'
            }`}
          >
            <Award className="h-3.5 w-3.5" />
            <span>Officers</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleDrawer('intel')}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeDrawer === 'intel'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-200 hover:bg-slate-700/70'
            }`}
          >
            <BrainCircuit className="h-3.5 w-3.5" />
            <span>Intel & AI</span>
          </button>
        </div>
      </div>
    </div>
  );
}
