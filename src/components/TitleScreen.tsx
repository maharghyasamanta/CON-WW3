import React, { useMemo, useState } from 'react';
import { Bot, Compass, Eye, Play, RotateCcw, Settings, Swords } from 'lucide-react';
import { BOT_STRATEGY_LIST } from '../game/ai';
import {
  ARENA_LIST,
  COUNTRY_LIST,
  DEFAULT_ARENA_ID,
  DOCTRINE_CONFIG,
  DOCTRINE_LIST,
  TECH_MAP,
  getFactionDef,
} from '../game/mapData';
import { ArenaId, BotStrategyId, FactionId, GameSpeed, MilitaryDoctrine } from '../game/types';
import { NationFlag } from './NationFlag';

interface TitleScreenProps {
  selectedFaction: FactionId;
  selectedArenaId: ArenaId;
  gameMode: 'campaign' | 'spectator';
  seedInput: number;
  botAssignments: Partial<Record<FactionId, BotStrategyId>>;
  doctrineAssignments: Partial<Record<FactionId, MilitaryDoctrine>>;
  commanderName: string;
  hasSavedCampaign: boolean;
  onSelectFaction: (faction: FactionId) => void;
  onSelectArena: (arenaId: ArenaId) => void;
  onSetGameMode: (mode: 'campaign' | 'spectator') => void;
  onSetSeed: (seed: number) => void;
  onSetBotAssignment: (faction: FactionId, botId: BotStrategyId) => void;
  onSetDoctrineAssignment: (faction: FactionId, doctrine: MilitaryDoctrine) => void;
  onChangeCommander: (name: string) => void;
  onStartCampaign: (speed: GameSpeed) => void;
  onResumeCampaign: () => void;
  onOpenSettings: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  selectedFaction,
  selectedArenaId,
  gameMode,
  seedInput,
  botAssignments,
  doctrineAssignments,
  commanderName,
  hasSavedCampaign,
  onSelectFaction,
  onSelectArena,
  onSetGameMode,
  onSetSeed,
  onSetBotAssignment,
  onSetDoctrineAssignment,
  onChangeCommander,
  onStartCampaign,
  onResumeCampaign,
  onOpenSettings,
}) => {
  const chosenDef = getFactionDef(selectedFaction);
  const chosenDoctrine: MilitaryDoctrine =
    doctrineAssignments[selectedFaction] ?? chosenDef.militaryDoctrine ?? 'european';
  const chosenDoctrineDef = DOCTRINE_CONFIG[chosenDoctrine];
  const chosenArena = ARENA_LIST.find((a) => a.id === selectedArenaId) ?? ARENA_LIST[0];
  const [regionFilter, setRegionFilter] = useState<string>('all');

  const filteredCountries = useMemo(() => {
    if (regionFilter === 'all') return COUNTRY_LIST;
    const regions: Record<string, string[]> = {
      south_asia: ['india', 'pakistan', 'bangladesh', 'nepal', 'bhutan', 'sri_lanka', 'maldives', 'afghanistan'],
      central_north: ['russia', 'kazakhstan', 'mongolia', 'uzbekistan', 'turkmenistan', 'kyrgyzstan', 'tajikistan'],
      gulf: ['iran', 'oman', 'uae'],
      east_asia: ['china', 'north_korea', 'south_korea', 'japan', 'taiwan'],
      se_asia: ['myanmar', 'laos', 'vietnam', 'thailand', 'cambodia', 'malaysia', 'brunei', 'philippines', 'indonesia'],
    };
    const allowed = new Set(regions[regionFilter] ?? []);
    return COUNTRY_LIST.filter((c) => allowed.has(c.id));
  }, [regionFilter]);

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-y-auto bg-[#aad3df] p-5">
      {/* Subtle Road-View Map Grid Backdrop */}
      <div
        className="pointer-events-none absolute inset-0 opacity-45"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 25%, #f1f3f4 0%, #e8eaed 36%, transparent 65%), radial-gradient(circle at 80% 70%, #cfe6cb 0%, transparent 50%)',
        }}
      />

      <div className="relative z-10 w-full max-w-5xl rounded-3xl border border-slate-200 bg-white/95 p-7 text-slate-900 shadow-2xl backdrop-blur-md">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md">
              <Compass className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                IRON MERIDIAN: WW3
              </h1>
              <p className="text-xs font-medium text-slate-500">
                Pan-Asia Theater · {COUNTRY_LIST.length} Nations · Grand Strategy Simulation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => onSetGameMode('campaign')}
                className={`whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                  gameMode === 'campaign'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Swords className="h-3.5 w-3.5" />
                Player vs AI
              </button>
              <button
                type="button"
                onClick={() => onSetGameMode('spectator')}
                className={`whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                  gameMode === 'spectator'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Bot vs Bot Spectator
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Theater Settings"
              title="Theater Settings (Map Art Design)"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 transition cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Columns */}
        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          {/* Left 7 Cols: Country Grid or Spectator Bot Picker */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {gameMode === 'campaign'
                  ? `Select Nation Command (${COUNTRY_LIST.length} Powers)`
                  : `Assign Bot Leaders (${COUNTRY_LIST.length} Nations · 16 Strategies)`}
              </h2>
              <span className="font-mono-nums text-[11px] text-slate-500">
                India POV Borders · Natural Earth
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {[
                { id: 'all', label: 'All (32)' },
                { id: 'south_asia', label: 'South Asia' },
                { id: 'central_north', label: 'Central & North' },
                { id: 'gulf', label: 'Gulf' },
                { id: 'east_asia', label: 'East Asia' },
                { id: 'se_asia', label: 'SE Asia' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRegionFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 text-[10.5px] font-semibold transition cursor-pointer ${
                    regionFilter === tab.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {gameMode === 'campaign' ? (
              <div className="grid max-h-[340px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {filteredCountries.map((f) => {
                  const active = selectedFaction === f.id;
                  const doc: MilitaryDoctrine =
                    doctrineAssignments[f.id] ?? f.militaryDoctrine ?? 'european';
                  return (
                    <div
                      key={f.id}
                      className={`flex items-center justify-between gap-2 rounded-2xl border p-2.5 transition ${
                        active
                          ? 'border-blue-600 bg-blue-50/75 ring-2 ring-blue-600/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectFaction(f.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                      >
                        <NationFlag factionId={f.id} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-slate-900">
                            {f.name}
                          </div>
                          <div className="text-[11px] text-slate-500 capitalize">
                            {f.initialForceTier ?? 'regional'} · {f.doctrine ?? 'balanced'}
                          </div>
                        </div>
                      </button>

                      <select
                        aria-label={`Doctrine for ${f.name}`}
                        value={doc}
                        onChange={(e) =>
                          onSetDoctrineAssignment(f.id, e.target.value as MilitaryDoctrine)
                        }
                        className="shrink-0 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[10.5px] font-semibold text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
                      >
                        {DOCTRINE_LIST.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.shortLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid max-h-[340px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {filteredCountries.map((f) => {
                  const assigned = botAssignments[f.id] ?? 'standard';
                  const doc: MilitaryDoctrine =
                    doctrineAssignments[f.id] ?? f.militaryDoctrine ?? 'european';
                  return (
                    <div
                      key={f.id}
                      className={`flex flex-col gap-1.5 rounded-xl border p-2.5 ${
                        selectedFaction === f.id
                          ? 'border-blue-500 bg-blue-50/60'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectFaction(f.id)}
                        className="flex w-full items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        <NationFlag factionId={f.id} size="sm" />
                        <span className="truncate text-xs font-bold text-slate-900">
                          {f.name}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 w-full">
                        <select
                          aria-label={`Doctrine for ${f.name}`}
                          value={doc}
                          onChange={(e) =>
                            onSetDoctrineAssignment(f.id, e.target.value as MilitaryDoctrine)
                          }
                          className="shrink-0 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
                        >
                          {DOCTRINE_LIST.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.shortLabel}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Bot for ${f.name}`}
                          value={assigned}
                          onChange={(e) =>
                            onSetBotAssignment(f.id, e.target.value as BotStrategyId)
                          }
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[10.5px] font-medium text-slate-800 outline-none focus:border-blue-500 cursor-pointer"
                        >
                          {BOT_STRATEGY_LIST.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 5 Cols: Nation Dossier, Doctrine, Arena Pace, Seed, Launch */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-5">
            <div className="space-y-4">
              {/* Selected Country Preview */}
              <div className="flex items-start gap-3">
                <NationFlag factionId={chosenDef.id} size="lg" />
                <div>
                  <div className="text-base font-bold text-slate-900">
                    {chosenDef.name}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    {chosenDef.description}
                  </p>
                </div>
              </div>

              {/* Active Military Doctrine Summary */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Military Doctrine
                  </span>
                  <div className="flex gap-1">
                    {DOCTRINE_LIST.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => onSetDoctrineAssignment(chosenDef.id, d.id)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                          chosenDoctrine === d.id
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {d.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] leading-snug text-slate-600">
                  {chosenDoctrineDef.tagline}
                </p>
                <div className="flex flex-wrap gap-1">
                  {chosenDoctrineDef.earlyTechIds.slice(0, 4).map((tid) => (
                    <span
                      key={tid}
                      className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
                    >
                      {TECH_MAP[tid]?.name ?? tid}
                    </span>
                  ))}
                </div>
              </div>

              {/* Commander + Seed */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="cmd-name"
                    className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                  >
                    Commander
                  </label>
                  <input
                    id="cmd-name"
                    type="text"
                    value={commanderName}
                    onChange={(e) => onChangeCommander(e.target.value)}
                    placeholder="Commander"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="seed-num"
                    className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                  >
                    Match Seed
                  </label>
                  <input
                    id="seed-num"
                    type="number"
                    value={seedInput}
                    onChange={(e) => onSetSeed(Number(e.target.value) || 20260401)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono-nums text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Speed / Arena Selection */}
              <div>
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Simulation Pace (1x = 1 Game Day / Real Hour)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ARENA_LIST.map((arena) => {
                    const active = (selectedArenaId ?? DEFAULT_ARENA_ID) === arena.id;
                    return (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => onSelectArena(arena.id)}
                        className={`rounded-xl border px-2 py-2 text-center transition cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <div className="text-xs font-bold">{arena.name}</div>
                        <div
                          className={`font-mono-nums text-[10px] ${
                            active ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          {arena.paceLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Primary Actions */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                data-start="true"
                onClick={() => onStartCampaign(chosenArena.speed)}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-blue-700 transition cursor-pointer"
              >
                {gameMode === 'spectator' ? (
                  <>
                    <Bot className="h-4 w-4" />
                    Launch Bot vs Bot Match ({chosenArena.speed}x)
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Deploy {chosenDef.shortName} Campaign ({chosenArena.speed}x)
                  </>
                )}
              </button>

              {hasSavedCampaign && (
                <button
                  type="button"
                  onClick={onResumeCampaign}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Resume Saved Campaign
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
