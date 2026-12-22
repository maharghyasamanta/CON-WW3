import { useState } from 'react';
import { Eye, Play, RotateCcw, Swords } from 'lucide-react';
import { BOT_STRATEGY_LIST } from '../game/ai';
import { ARENA_LIST, PLAYABLE_FACTIONS, getFactionDef } from '../game/mapData';
import { ArenaId, BotStrategyId, FactionId, GameMode } from '../game/types';

const TITLE_KEY_ART = '/src/assets/images/title_key_art_1797933769461.jpg';

interface TitleScreenProps {
  commanderName: string;
  selectedFaction: FactionId;
  selectedArena: ArenaId;
  gameMode: GameMode;
  botAssignments: Record<FactionId, BotStrategyId>;
  hasSavedGame: boolean;
  onNameChange: (name: string) => void;
  onFactionChange: (faction: FactionId) => void;
  onArenaChange: (arena: ArenaId) => void;
  onGameModeChange: (mode: GameMode) => void;
  onBotAssignmentChange: (factionId: FactionId, botId: BotStrategyId) => void;
  onStartNew: () => void;
  onResumeSaved: () => void;
}

export function TitleScreen({
  commanderName,
  selectedFaction,
  selectedArena,
  gameMode,
  botAssignments,
  hasSavedGame,
  onNameChange,
  onFactionChange,
  onArenaChange,
  onGameModeChange,
  onBotAssignmentChange,
  onStartNew,
  onResumeSaved,
}: TitleScreenProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden theater-scroll bg-[#12304a]">
      {/* Full-bleed painterly key art matching Conflict of Nations WW3 */}
      {!imgError && (
        <img
          src={TITLE_KEY_ART}
          alt="Modern global naval, air, and armored warfare theater"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(12, 30, 48, 0.32) 0%, rgba(7, 18, 30, 0.68) 100%)',
        }}
      />

      {/* Ambient animated radar sweep overlay (pure SVG/CSS) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-25">
        <svg className="h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
          <g stroke="#7dd3fc" strokeWidth="1" fill="none">
            <circle cx="720" cy="410" r="240" strokeDasharray="6 8" opacity="0.55" />
            <circle cx="720" cy="410" r="390" strokeDasharray="2 10" opacity="0.35" />
            <line x1="720" y1="0" x2="720" y2="900" opacity="0.18" />
            <line x1="0" y1="410" x2="1440" y2="410" opacity="0.18" />
          </g>
        </svg>
      </div>

      {/* Center Command Emblem & Launch Panel */}
      <main className="relative z-10 flex min-h-full w-full flex-col items-center justify-center px-4 pb-10 pt-[88px]">
        <div
          className="relative flex w-full max-w-[540px] flex-col items-center rounded-xl border border-sky-200/35 px-6 pb-5 pt-[84px] shadow-2xl"
          style={{
            background: 'linear-gradient(180deg, rgba(22, 46, 66, 0.94) 0%, rgba(13, 28, 42, 0.97) 100%)',
            boxShadow: '0 24px 64px rgba(0,0,0,0.65), 0 0 0 1px rgba(125,211,252,0.18)',
          }}
        >
          {/* Iconic Circular Radar / Crest Lockup overlapping top edge */}
          <div className="absolute -top-[70px] left-1/2 -translate-x-1/2">
            <svg
              width="148"
              height="148"
              viewBox="0 0 210 210"
              role="img"
              aria-label="Iron Meridian World War 3"
              className="drop-shadow-[0_10px_28px_rgba(0,0,0,0.75)]"
            >
              <defs>
                <radialGradient id="crestBg" cx="50%" cy="42%" r="54%">
                  <stop offset="0%" stopColor="#2c698d" />
                  <stop offset="68%" stopColor="#123047" />
                  <stop offset="100%" stopColor="#091a28" />
                </radialGradient>
              </defs>
              <circle cx="105" cy="105" r="98" fill="url(#crestBg)" stroke="#a8d5e8" strokeWidth="3" />
              <circle cx="105" cy="105" r="88" fill="none" stroke="#7dd3fc" strokeWidth="1" strokeDasharray="3 5" opacity="0.6" />
              <circle cx="105" cy="105" r="68" fill="none" stroke="#7dd3fc" strokeWidth="0.9" opacity="0.35" />
              <circle cx="105" cy="105" r="46" fill="none" stroke="#7dd3fc" strokeWidth="0.9" opacity="0.3" />
              <line x1="105" y1="12" x2="105" y2="198" stroke="#7dd3fc" strokeWidth="0.8" opacity="0.28" />
              <line x1="12" y1="105" x2="198" y2="105" stroke="#7dd3fc" strokeWidth="0.8" opacity="0.28" />
              <line x1="36" y1="36" x2="174" y2="174" stroke="#7dd3fc" strokeWidth="0.7" opacity="0.18" />
              <line x1="174" y1="36" x2="36" y2="174" stroke="#7dd3fc" strokeWidth="0.7" opacity="0.18" />
              <text
                x="105"
                y="62"
                textAnchor="middle"
                fill="#bae6fd"
                fontFamily="Barlow Condensed, sans-serif"
                fontSize="16"
                fontWeight="700"
                letterSpacing="4.5"
              >
                IRON MERIDIAN
              </text>
              <text
                x="105"
                y="95"
                textAnchor="middle"
                fill="#f8fafc"
                fontFamily="Barlow Condensed, sans-serif"
                fontSize="32"
                fontWeight="700"
                letterSpacing="2.5"
              >
                WORLD WAR
              </text>
              {/* Bold distressed III emblem */}
              <g fill="#f8fafc" stroke="#0c1f30" strokeWidth="2.5">
                <rect x="64" y="106" width="21" height="58" rx="2" />
                <rect x="94.5" y="106" width="21" height="58" rx="2" />
                <rect x="125" y="106" width="21" height="58" rx="2" />
                <rect x="57" y="104" width="96" height="9" rx="1.5" />
                <rect x="57" y="157" width="96" height="9" rx="1.5" />
              </g>
            </svg>
          </div>

          <div className="w-full space-y-3">
            {/* Game Mode Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-md border border-slate-500/40 bg-slate-900/60 p-1" role="radiogroup" aria-label="Game Mode">
              <button
                type="button"
                role="radio"
                aria-checked={gameMode === 'campaign'}
                onClick={() => onGameModeChange('campaign')}
                className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  gameMode === 'campaign'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Swords className="h-3.5 w-3.5" />
                Player vs AI
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={gameMode === 'spectator'}
                onClick={() => onGameModeChange('spectator')}
                className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  gameMode === 'spectator'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Bot vs Bot Spectator
              </button>
            </div>

            {/* Commander Name Input (campaign mode only) */}
            {gameMode === 'campaign' && (
              <div>
                <label
                  htmlFor="commander-name"
                  className="mb-1 block text-center font-display text-sm font-semibold tracking-wider text-sky-200"
                >
                  Choose a Commander Name
                </label>
                <input
                  id="commander-name"
                  type="text"
                  maxLength={24}
                  value={commanderName}
                  onChange={(e) => onNameChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onStartNew();
                  }}
                  placeholder="Commander"
                  className="w-full rounded-md border border-slate-300/60 bg-slate-100 px-3.5 py-2 text-center text-sm font-semibold text-slate-900 placeholder-slate-500 outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                />
              </div>
            )}

            {/* Arena Type Selector */}
            <div>
              <div className="mb-1 text-center font-display text-xs font-semibold tracking-wider text-slate-300">
                Select Arena Type
              </div>
              <div
                className="grid grid-cols-3 gap-1.5"
                role="radiogroup"
                aria-label="Select Arena Type"
              >
                {ARENA_LIST.map((arena) => {
                  const active = arena.id === selectedArena;
                  return (
                    <button
                      key={arena.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onArenaChange(arena.id)}
                      className={`rounded-md border px-2 py-1.5 text-center transition-colors cursor-pointer ${
                        active
                          ? 'border-sky-300 bg-sky-500/25 text-white'
                          : 'border-slate-500/40 bg-slate-900/50 text-slate-300 hover:border-slate-400/70 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-semibold leading-tight whitespace-nowrap">
                        {arena.name}
                      </div>
                      <div className="mt-0.5 font-mono-nums text-[10px] text-sky-300/90">
                        {arena.paceLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-center text-[11px] leading-snug text-slate-300/85">
                Theater: South &amp; East Asia (India-POV · 10 Nations · 41 Provinces ·{' '}
                {gameMode === 'spectator' ? 'Bot vs Bot' : 'Player vs AI'})
              </p>
            </div>

            {/* Faction Selector (campaign) OR Per-Country Bot Picker (spectator) */}
            {gameMode === 'campaign' ? (
              <div>
                <div className="mb-1.5 flex items-center justify-center gap-2 font-display text-xs font-semibold tracking-wider text-slate-300">
                  <span>Select Nation Command</span>
                  <span className="font-mono-nums text-[10px] font-normal text-sky-300">
                    ({PLAYABLE_FACTIONS.length} nations)
                  </span>
                </div>
                <div
                  className="grid grid-cols-2 gap-1.5 p-0.5 sm:grid-cols-3"
                  role="radiogroup"
                  aria-label="Select Nation Command"
                >
                  {PLAYABLE_FACTIONS.map((fid, idx) => {
                    const def = getFactionDef(fid);
                    const active = fid === selectedFaction;
                    const isLastOrphan =
                      idx === PLAYABLE_FACTIONS.length - 1 && PLAYABLE_FACTIONS.length % 3 === 1;
                    return (
                      <button
                        key={fid}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => onFactionChange(fid)}
                        className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                          isLastOrphan ? 'sm:col-start-2' : ''
                        } ${
                          active
                            ? 'border-sky-300 bg-sky-500/25 text-white shadow-[0_0_0_1px_rgba(125,211,252,0.35)]'
                            : 'border-slate-500/40 bg-slate-900/55 text-slate-300 hover:border-slate-300/70 hover:text-white'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border border-white/40"
                            style={{ backgroundColor: def.color }}
                          />
                          <span className="truncate">{def.name}</span>
                        </span>
                        <span className="font-mono-nums text-[9px] text-slate-400">
                          {def.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-center text-xs leading-snug text-slate-300/90">
                  <span className="font-semibold text-sky-200">
                    {getFactionDef(selectedFaction).name}:
                  </span>{' '}
                  {getFactionDef(selectedFaction).description}
                </p>
              </div>
            ) : (
              <div>
                <div className="mb-1 text-center font-display text-xs font-semibold tracking-wider text-amber-200">
                  Assign AI Bot per Country
                </div>
                <div
                  className="max-h-[192px] space-y-1 overflow-y-auto theater-scroll rounded-md border border-slate-600/50 bg-slate-950/45 p-2"
                  aria-label="Bot picker per country"
                >
                  {PLAYABLE_FACTIONS.map((fid) => {
                    const def = getFactionDef(fid);
                    return (
                      <div key={fid} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border border-white/40"
                            style={{ backgroundColor: def.color }}
                          />
                          <span className="truncate font-semibold text-slate-100">{def.name}</span>
                        </div>
                        <select
                          aria-label={`Bot for ${def.name}`}
                          value={botAssignments[fid] ?? 'standard'}
                          onChange={(e) =>
                            onBotAssignmentChange(fid, e.target.value as BotStrategyId)
                          }
                          className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-sky-200 outline-none focus:border-amber-400 cursor-pointer"
                        >
                          <optgroup label="MAHARGHYA Bots (8)">
                            {BOT_STRATEGY_LIST.filter((b) => b.sourceLabel.includes('MAHARGHYA')).map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="KULDEEP Bots (7)">
                            {BOT_STRATEGY_LIST.filter((b) => b.sourceLabel.includes('KULDEEP')).map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Built-in">
                            {BOT_STRATEGY_LIST.filter(
                              (b) => !b.sourceLabel.includes('MAHARGHYA') && !b.sourceLabel.includes('KULDEEP')
                            ).map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Primary CTA */}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                data-start="true"
                onClick={onStartNew}
                className={`flex w-full items-center justify-center gap-2 rounded-md px-5 py-2.5 font-display text-lg font-bold tracking-wider text-slate-950 transition-colors focus-visible:outline-none focus-visible:ring-2 cursor-pointer ${
                  gameMode === 'spectator'
                    ? 'bg-amber-400 hover:bg-amber-300 focus-visible:ring-amber-200'
                    : 'bg-sky-500 hover:bg-sky-400 focus-visible:ring-sky-200'
                }`}
              >
                {gameMode === 'spectator' ? (
                  <>
                    <Eye className="h-4 w-4" />
                    Launch Spectator
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    Play Now
                  </>
                )}
              </button>

              {hasSavedGame && (
                <button
                  type="button"
                  onClick={onResumeSaved}
                  className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-400/45 bg-slate-800/80 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700/80 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Resume Saved Campaign
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="mt-4 text-center text-xs font-medium tracking-wide text-slate-200/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
          Click Province or Unit to Command · WASD / Drag Pan · Scroll Zoom · Space Pause · Enter Start
        </div>
      </main>
    </div>
  );
}
