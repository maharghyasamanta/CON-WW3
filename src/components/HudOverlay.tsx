import React, { useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Building2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FlaskConical,
  Handshake,
  Medal,
  Newspaper,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { STRATEGIC_FOCUS_DEFS } from '../game/ai';
import {
  DOCTRINE_CONFIG,
  MARKET_BASE_PRICES,
  MARKET_LOT_SIZE,
  PLAYABLE_FACTIONS,
  PROVINCE_MAP,
  RESOURCE_KEYS,
  RESOURCE_META,
  TRADEABLE_RESOURCES,
  getFactionDef,
} from '../game/mapData';
import {
  getCoalitionVictoryPoints,
  getMarketBuyCost,
  getMarketSellValue,
  getNationIncomePerHour,
  getTeamUpRemainingSec,
  getVictoryPoints,
  isTeamUpActive,
} from '../game/rules';
import { FactionId, GameSpeed, GameState, TradeableResourceKey } from '../game/types';
import { NationFlag } from './NationFlag';

export type ActiveDrawer =
  | 'none'
  | 'news'
  | 'research'
  | 'admin'
  | 'diplomacy'
  | 'coalition'
  | 'espionage'
  | 'alerts'
  | 'officers'
  | 'intel';

interface HudOverlayProps {
  gameState: GameState;
  activeDrawer: ActiveDrawer;
  muted: boolean;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onSetSpeed: (speed: GameSpeed) => void;
  onSelectSpectatorFaction: (factionId: FactionId) => void;
  onOpenDrawer: (drawer: ActiveDrawer) => void;
  onPauseGame: () => void;
  onRestartGame: () => void;
  onFocusProvince: (provinceId: string) => void;
  onBuyMarket: (resource: TradeableResourceKey, amount?: number) => void;
  onSellMarket: (resource: TradeableResourceKey, amount?: number) => void;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  gameState,
  activeDrawer,
  muted,
  onToggleMute,
  onOpenSettings,
  onSetSpeed,
  onSelectSpectatorFaction,
  onOpenDrawer,
  onPauseGame,
  onRestartGame,
  onFocusProvince,
  onBuyMarket,
  onSellMarket,
}) => {
  const [marketOpen, setMarketOpen] = useState(false);

  const playerDef = getFactionDef(gameState.playerFaction);
  const nation = gameState.nations[gameState.playerFaction];
  const income = getNationIncomePerHour(gameState, gameState.playerFaction);
  const vp = getVictoryPoints(gameState, gameState.playerFaction);
  const coalitionVp = getCoalitionVictoryPoints(gameState, gameState.playerFaction);
  const vpPct = Math.min(100, Math.round((vp / Math.max(1, gameState.vpTarget)) * 100));
  const latestEvent = gameState.events[0];
  const clockLabel = `${String(gameState.hour).padStart(2, '0')}:00 HRS`;

  const warCount = PLAYABLE_FACTIONS.filter(
    (fid) => fid !== gameState.playerFaction && nation.diplomacy[fid] === 'war'
  ).length;
  const coalitionCount = PLAYABLE_FACTIONS.filter(
    (fid) => fid !== gameState.playerFaction && nation.diplomacy[fid] === 'coalition'
  ).length;
  const alertCount = gameState.events.filter(
    (e) => e.tone === 'alert' || e.tone === 'combat' || e.tone === 'capture'
  ).length;
  const researchSlotsActive = nation.tech.activeSlots.length;
  const activeSpyCount = (gameState.spies ?? []).filter(
    (s) => s.owner === gameState.playerFaction && s.active
  ).length;
  const doctrineDef = DOCTRINE_CONFIG[nation.militaryDoctrine ?? 'european'];
  const focusDef = nation.strategicFocus ? STRATEGIC_FOCUS_DEFS[nation.strategicFocus] : null;
  const teamUpActive = isTeamUpActive(gameState);
  const teamUpRemaining = getTeamUpRemainingSec(gameState);
  const teamUpClock = `${Math.floor(teamUpRemaining / 60)}:${String(teamUpRemaining % 60).padStart(2, '0')}`;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3.5">
      {/* TOP BAR: Country Panel (Left) + 7-Resource Market Pill (Center) + Speed/Utility (Right) */}
      <div className="flex items-start justify-between gap-1.5">
        {/* TOP-LEFT COUNTRY PANEL */}
        <div className="pointer-events-auto flex w-[356px] shrink-0 flex-col gap-1.5 rounded-2xl border border-slate-200/95 bg-white/95 p-2 text-slate-900 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <NationFlag factionId={gameState.playerFaction} size="md" />
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold tracking-tight text-slate-900">
                    {playerDef.shortName}
                  </span>
                  <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-700">
                    {doctrineDef.shortLabel}
                  </span>
                  <span className="font-mono-nums text-xs font-semibold text-slate-500">
                    · D{gameState.day} {clockLabel}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span className="font-mono-nums text-[11px] font-bold text-slate-800">
                    VP {vp}/{gameState.vpTarget}
                  </span>
                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${vpPct}%` }}
                    />
                  </div>
                  {coalitionVp > vp && (
                    <span className="font-mono-nums text-[10px] font-semibold text-emerald-700">
                      Coal. {coalitionVp}
                    </span>
                  )}
                  {gameState.gameMode === 'spectator' && focusDef && (
                    <span
                      title={`AI Focus: ${focusDef.label} (${nation.aiStage ?? 'open'})`}
                      className="truncate max-w-[110px] rounded bg-blue-50 px-1 py-0.5 text-[9px] font-semibold text-blue-700"
                    >
                      {focusDef.label}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {gameState.gameMode === 'spectator' && (
              <div
                title="AI vs AI Live Interference: switch any nation to issue manual override commands"
                className="flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-1.5 py-1"
              >
                <Eye className="h-3.5 w-3.5 text-blue-600" />
                <select
                  aria-label="Commanding spectator focus nation"
                  value={gameState.playerFaction}
                  onChange={(e) => onSelectSpectatorFaction(e.target.value)}
                  className="max-w-[84px] bg-transparent text-[11px] font-semibold text-blue-900 outline-none cursor-pointer"
                >
                  {PLAYABLE_FACTIONS.map((fid) => (
                    <option key={fid} value={fid}>
                      {getFactionDef(fid).name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Country Command Buttons (3x3 compact grid) */}
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'admin' ? 'none' : 'admin')}
              className={`whitespace-nowrap flex items-center justify-center gap-1 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'admin'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Building2 className="h-3 w-3 shrink-0" />
              Admin
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'news' ? 'none' : 'news')}
              className={`whitespace-nowrap flex items-center justify-center gap-1 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'news'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Newspaper className="h-3 w-3 shrink-0" />
              News
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'research' ? 'none' : 'research')}
              className={`whitespace-nowrap flex items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'research'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <FlaskConical className="h-3 w-3 shrink-0" />
              <span>Research</span>
              <span
                className={`rounded px-0.5 font-mono-nums text-[9px] font-bold ${
                  activeDrawer === 'research'
                    ? 'bg-blue-500 text-white'
                    : researchSlotsActive > 0
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                {researchSlotsActive}/2
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'diplomacy' ? 'none' : 'diplomacy')}
              className={`whitespace-nowrap flex items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'diplomacy'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Handshake className="h-3 w-3 shrink-0" />
              <span>Diplomacy</span>
              {warCount > 0 && (
                <span className="rounded bg-red-100 px-0.5 font-mono-nums text-[9px] font-bold text-red-700">
                  {warCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'coalition' ? 'none' : 'coalition')}
              className={`whitespace-nowrap flex items-center justify-center gap-1 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'coalition'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Shield className="h-3 w-3 shrink-0" />
              Coalition
              {coalitionCount > 0 && (
                <span className="rounded bg-emerald-100 px-0.5 font-mono-nums text-[9px] font-bold text-emerald-700">
                  {coalitionCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'espionage' ? 'none' : 'espionage')}
              className={`whitespace-nowrap flex items-center justify-center gap-1 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'espionage'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <EyeOff className="h-3 w-3 shrink-0" />
              Espionage
              {activeSpyCount > 0 && (
                <span className="rounded bg-slate-200 px-0.5 font-mono-nums text-[9px] font-bold text-slate-800">
                  {activeSpyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'officers' ? 'none' : 'officers')}
              className={`whitespace-nowrap flex items-center justify-center gap-1 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'officers'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Medal className="h-3 w-3 shrink-0" />
              Officers
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'alerts' ? 'none' : 'alerts')}
              className={`whitespace-nowrap flex items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'alerts'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              Alerts
              {alertCount > 0 && (
                <span className="rounded bg-amber-100 px-0.5 font-mono-nums text-[9px] font-bold text-amber-800">
                  {Math.min(99, alertCount)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenDrawer(activeDrawer === 'intel' ? 'none' : 'intel')}
              className={`whitespace-nowrap flex items-center justify-center gap-1 rounded-lg border px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                activeDrawer === 'intel'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <BrainCircuit className="h-3 w-3 shrink-0" />
              Intel AI
            </button>
          </div>
        </div>

        {/* CENTER PILL: 7 RESOURCES + SHOW MARKET */}
        <div className="pointer-events-auto relative flex flex-col items-center">
          <div className="flex items-center divide-x divide-slate-200 rounded-full border border-slate-200/95 bg-white/95 px-1.5 py-1 shadow-lg">
            {RESOURCE_KEYS.map((key) => {
              const meta = RESOURCE_META[key];
              const stock = Math.floor(nation.resources[key] ?? 0);
              const rate = Math.round(income[key] ?? 0);
              return (
                <div
                  key={key}
                  title={`${meta.label}: ${stock} (+${rate}/h)`}
                  className="flex items-center gap-0.5 px-1 py-0.5 whitespace-nowrap"
                >
                  <span
                    className="inline-block h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                    {meta.short}
                  </span>
                  <span className="font-mono-nums text-[10px] font-bold text-slate-900">
                    {stock}
                  </span>
                  <span className="font-mono-nums text-[8.5px] font-semibold text-emerald-700">
                    +{rate}/h
                  </span>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setMarketOpen((v) => !v)}
            className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-4 py-1 text-[11px] font-bold tracking-wide text-slate-700 shadow-md hover:bg-slate-50 cursor-pointer"
          >
            {marketOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {marketOpen ? 'HIDE MARKET' : 'SHOW MARKET'}
          </button>

          {teamUpActive && (
            <div
              className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50/95 px-3.5 py-1 text-[11px] font-bold tracking-wide text-emerald-800 shadow-md"
              title="No wars, attacks, missile strikes, or captures until timer ends — build forces and form coalitions!"
            >
              <Shield className="h-3.5 w-3.5 text-emerald-600" />
              <span>TEAM-UP TRUCE</span>
              <span className="font-mono-nums rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {teamUpClock}
              </span>
              <span className="hidden sm:inline font-medium text-emerald-700">· No War</span>
            </div>
          )}

          {marketOpen && (
            <div className="mt-2 w-[540px] max-w-[92vw] rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl">
              <div className="mb-2.5 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Commodity Exchange · Lot Size {MARKET_LOT_SIZE}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Available Money: <span className="font-mono-nums font-bold text-slate-900">${Math.floor(nation.resources.money)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMarketOpen(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="space-y-1.5">
                {TRADEABLE_RESOURCES.map((resKey) => {
                  const meta = RESOURCE_META[resKey];
                  const buyCost = getMarketBuyCost(gameState.market, resKey, MARKET_LOT_SIZE);
                  const sellValue = getMarketSellValue(gameState.market, resKey, MARKET_LOT_SIZE);
                  const unitPrice = gameState.market.prices[resKey] ?? MARKET_BASE_PRICES[resKey];
                  const deltaPct = Math.round(
                    ((unitPrice - MARKET_BASE_PRICES[resKey]) / MARKET_BASE_PRICES[resKey]) * 100
                  );
                  const canBuy = nation.resources.money >= buyCost;
                  const canSell = nation.resources[resKey] >= MARKET_LOT_SIZE;
                  return (
                    <div
                      key={resKey}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="font-bold text-slate-800">{meta.label}</span>
                        <span className="font-mono-nums text-[11px] text-slate-500">
                          Stock {Math.floor(nation.resources[resKey])}
                        </span>
                        <span
                          className={`font-mono-nums text-[10px] font-bold ${
                            deltaPct > 0
                              ? 'text-red-600'
                              : deltaPct < 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {unitPrice.toFixed(2)}/u ({deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`})
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={!canBuy}
                          onClick={() => onBuyMarket(resKey, MARKET_LOT_SIZE)}
                          className="whitespace-nowrap rounded-lg bg-blue-600 px-2.5 py-1 font-mono-nums text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
                        >
                          Buy {MARKET_LOT_SIZE} (${buyCost})
                        </button>
                        <button
                          type="button"
                          disabled={!canSell}
                          onClick={() => onSellMarket(resKey, MARKET_LOT_SIZE)}
                          className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono-nums text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                        >
                          Sell {MARKET_LOT_SIZE} (+${sellValue})
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* TOP-RIGHT: TIME SPEEDS & CONTROLS */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-full border border-slate-200/95 bg-white/95 px-1.5 py-1 shadow-lg">
          {([0, 1, 4, 10] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => onSetSpeed(sp)}
              className={`whitespace-nowrap rounded-full px-1.5 py-0.5 font-mono-nums text-[10.5px] font-bold transition cursor-pointer ${
                gameState.speed === sp
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {sp === 0 ? 'Pause' : `${sp}x`}
            </button>
          ))}
          <div className="mx-0.5 h-4 w-px bg-slate-200" />
          <button
            type="button"
            onClick={onOpenSettings}
            title="Theater Settings"
            aria-label="Theater Settings"
            className="flex h-6.5 w-6.5 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute audio' : 'Mute audio'}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-6.5 w-6.5 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onPauseGame}
            title="Campaign menu"
            aria-label="Pause simulation"
            className="flex h-6.5 w-6.5 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            {gameState.phase === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onRestartGame}
            title="Return to setup"
            aria-label="Return to setup"
            className="flex h-6.5 w-6.5 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* BOTTOM DISPATCH TOAST */}
      {latestEvent && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => latestEvent.provinceId && onFocusProvince(latestEvent.provinceId)}
            className="pointer-events-auto flex max-w-2xl items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-4 py-1.5 text-xs text-slate-800 shadow-lg hover:border-blue-400 cursor-pointer"
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                latestEvent.tone === 'alert' || latestEvent.tone === 'combat'
                  ? 'bg-red-500'
                  : latestEvent.tone === 'capture'
                    ? 'bg-emerald-500'
                    : latestEvent.tone === 'tech'
                      ? 'bg-blue-600'
                      : 'bg-slate-400'
              }`}
            />
            <span className="font-mono-nums text-[10px] font-bold text-slate-400">
              D{latestEvent.day} {String(latestEvent.hour).padStart(2, '0')}:00
            </span>
            <span className="truncate font-medium">
              {latestEvent.text}
              {latestEvent.provinceId && PROVINCE_MAP[latestEvent.provinceId] ? ' →' : ''}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
