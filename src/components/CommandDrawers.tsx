import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Brain,
  FlaskConical,
  Globe,
  Handshake,
  Loader2,
  Newspaper,
  Radio,
  Search,
  Send,
  Square,
  X,
  Zap,
} from 'lucide-react';
import {
  BOT_STRATEGY_LIST,
  computeVisibleProvinces,
  getBotCampaignPlan,
  getBotStrategy,
} from '../game/ai';
import {
  INTEL_CORPUS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  TECH_NODES,
  getFactionDef,
} from '../game/mapData';
import {
  OFFICER_DEFS,
  OFFICER_MAX_LEVEL,
  getOfficerBonusValue,
  getOfficerXpForNextLevel,
} from '../game/officers';
import { formatDuration, getGlobalRankings, getVictoryPoints } from '../game/rules';
import { startGenieWorld, GenieWorldHandle } from '../game/genieClient';
import { BotStrategyId, DiplomaticStatus, FactionId, GameState } from '../game/types';
import { ActiveDrawer } from './HudOverlay';

interface CommandDrawersProps {
  activeDrawer: ActiveDrawer;
  gameState: GameState;
  onClose: () => void;
  onStartResearch: (techId: string) => void;
  onSetDiplomacy: (target: FactionId, status: DiplomaticStatus) => void;
  onSendTribute: (target: FactionId) => void;
  onRecruitOfficer: (officerId: string, provinceId: string) => void;
  onAssignOfficer: (officerId: string, provinceId: string) => void;
  onFocusProvince: (provinceId: string) => void;
  onSpectateFaction?: (factionId: FactionId) => void;
  onChangeBotAssignment?: (factionId: FactionId, botId: BotStrategyId) => void;
}

type IntelTab = 'tactical' | 'strategy' | 'search' | 'research' | 'recon';

export function CommandDrawers({
  activeDrawer,
  gameState,
  onClose,
  onStartResearch,
  onSetDiplomacy,
  onSendTribute,
  onRecruitOfficer,
  onAssignOfficer,
  onFocusProvince,
  onSpectateFaction,
  onChangeBotAssignment,
}: CommandDrawersProps) {
  const [intelTab, setIntelTab] = useState<IntelTab>('tactical');
  const [officerTargetProv, setOfficerTargetProv] = useState<string>('');

  // Tactical (gemini-3.5-flash-lite)
  const [tacticalPrompt, setTacticalPrompt] = useState('What should I prioritize next turn?');
  const [tacticalOut, setTacticalOut] = useState('');
  const [tacticalErr, setTacticalErr] = useState('');
  const [tacticalBusy, setTacticalBusy] = useState(false);

  // Strategy (gemini-4-carbon, thinking_level: high)
  const [strategyPrompt, setStrategyPrompt] = useState('Design a two-front campaign plan to win VP control.');
  const [strategyOut, setStrategyOut] = useState('');
  const [strategyThoughts, setStrategyThoughts] = useState('');
  const [strategyErr, setStrategyErr] = useState('');
  const [strategyBusy, setStrategyBusy] = useState(false);

  // Semantic Search (gemini-embedding-2)
  const [searchQuery, setSearchQuery] = useState('how to counter enemy missile cruisers');
  const [searchResults, setSearchResults] = useState<Array<{ id: string; score: number }>>([]);
  const [searchErr, setSearchErr] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);

  // Deep Research (deep-research-preview-04-2026)
  const [researchTopic, setResearchTopic] = useState('North Atlantic naval chokepoints and submarine warfare');
  const [researchStatus, setResearchStatus] = useState('');
  const [researchOut, setResearchOut] = useState('');
  const [researchCitations, setResearchCitations] = useState<Array<{ url: string; title?: string }>>([]);
  const [researchErr, setResearchErr] = useState('');
  const [researchBusy, setResearchBusy] = useState(false);
  const pollRef = useRef<number | null>(null);

  // Live Field Recon (models/genie-4 WebRTC)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const genieRef = useRef<GenieWorldHandle | null>(null);
  const [genieStatus, setGenieStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [genieErr, setGenieErr] = useState('');

  // Clean up Genie 4 & research polling on unmount / close
  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
      if (genieRef.current) {
        genieRef.current.stop().catch(() => {});
        genieRef.current = null;
      }
    };
  }, []);

  if (activeDrawer === 'none') return null;

  const nation = gameState.nations[gameState.playerFaction];

  const buildTheaterSnapshot = () => {
    const visibleIds =
      gameState.gameMode === 'spectator'
        ? null
        : computeVisibleProvinces(gameState, gameState.playerFaction);
    const myProvs = Object.values(gameState.provinces)
      .filter((p) => p.owner === gameState.playerFaction)
      .map((p) => PROVINCE_MAP[p.id]?.name);
    const myUnits = gameState.units.filter((u) => u.owner === gameState.playerFaction);
    const visibleEnemyUnits = gameState.units.filter(
      (u) =>
        u.owner !== gameState.playerFaction &&
        u.owner !== NEUTRAL_FACTION_ID &&
        (visibleIds === null || visibleIds.has(u.provinceId))
    );
    return {
      day: gameState.day,
      faction: getFactionDef(gameState.playerFaction).name,
      vp: getVictoryPoints(gameState, gameState.playerFaction),
      vpTarget: gameState.vpTarget,
      resources: {
        funds: Math.round(nation.resources.funds),
        supplies: Math.round(nation.resources.supplies),
        fuel: Math.round(nation.resources.fuel),
        rare: Math.round(nation.resources.rare),
      },
      provincesOwned: myProvs,
      friendlyUnits: myUnits.length,
      visibleRivalUnits: visibleEnemyUnits.length,
      wars: Object.entries(nation.diplomacy)
        .filter(([, st]) => st === 'war')
        .map(([fid]) => getFactionDef(fid).name),
      unlockedTechs: nation.tech.unlocked,
    };
  };

  const runTactical = async () => {
    if (!tacticalPrompt.trim()) return;
    setTacticalBusy(true);
    setTacticalErr('');
    setTacticalOut('');
    try {
      const res = await fetch('/api/ai/tactical', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: tacticalPrompt, context: buildTheaterSnapshot() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      setTacticalOut(data.text || 'No response returned.');
    } catch (err) {
      setTacticalErr(err instanceof Error ? err.message : String(err));
    } finally {
      setTacticalBusy(false);
    }
  };

  const runStrategy = async () => {
    if (!strategyPrompt.trim()) return;
    setStrategyBusy(true);
    setStrategyErr('');
    setStrategyOut('');
    setStrategyThoughts('');
    try {
      const res = await fetch('/api/ai/strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: strategyPrompt, context: buildTheaterSnapshot() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      setStrategyOut(data.text || 'No analysis returned.');
      setStrategyThoughts(data.thoughtSummary || '');
    } catch (err) {
      setStrategyErr(err instanceof Error ? err.message : String(err));
    } finally {
      setStrategyBusy(false);
    }
  };

  const runSemanticSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearchBusy(true);
    setSearchErr('');
    setSearchResults([]);
    try {
      const res = await fetch('/api/ai/embed-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchQuery,
          documents: INTEL_CORPUS.map((d) => ({ id: d.id, title: d.title, text: d.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      setSearchResults(data.results || []);
    } catch (err) {
      setSearchErr(err instanceof Error ? err.message : String(err));
    } finally {
      setSearchBusy(false);
    }
  };

  const runDeepResearch = async () => {
    if (!researchTopic.trim()) return;
    if (pollRef.current) window.clearInterval(pollRef.current);
    setResearchBusy(true);
    setResearchErr('');
    setResearchOut('');
    setResearchCitations([]);
    setResearchStatus('Launching autonomous research agent...');
    try {
      const res = await fetch('/api/ai/research/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: researchTopic }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start deep research');
      const id = data.interactionId;
      setResearchStatus(`Researching (${id.slice(0, 8)})...`);
      pollRef.current = window.setInterval(async () => {
        try {
          const poll = await fetch(`/api/ai/research/${encodeURIComponent(id)}`);
          const pData = await poll.json();
          if (!poll.ok) throw new Error(pData.error || 'Polling error');
          if (pData.thoughtSummary) setResearchStatus(pData.thoughtSummary.slice(0, 140));
          if (pData.status === 'completed') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            setResearchOut(pData.text || 'Completed.');
            setResearchCitations(pData.citations || []);
            setResearchStatus('Completed');
            setResearchBusy(false);
          } else if (pData.status === 'failed') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            setResearchErr(pData.error || 'Research task failed.');
            setResearchBusy(false);
          }
        } catch (err) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setResearchErr(err instanceof Error ? err.message : String(err));
          setResearchBusy(false);
        }
      }, 6000);
    } catch (err) {
      setResearchErr(err instanceof Error ? err.message : String(err));
      setResearchBusy(false);
    }
  };

  const startRecon = async () => {
    setGenieStatus('connecting');
    setGenieErr('');
    try {
      const res = await fetch('/api/ai/genie-session', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not launch Genie 4 session.');
      if (!videoRef.current) throw new Error('Video surface unavailable.');
      const prov = gameState.selectedProvinceId ? PROVINCE_MAP[gameState.selectedProvinceId] : null;
      const worldPrompt = `First-person aerial reconnaissance drone flying steadily forward over ${prov?.name ?? 'New Delhi and the Northern Theater'} modern combined-arms theater with armored columns, rugged mountains, distant smoke plumes, overcast daylight, wind rushing and distant propeller propulsion, no music, no camera cuts.`;
      const handle = await startGenieWorld(
        videoRef.current,
        data.interactionId,
        data.authToken,
        worldPrompt,
        (msg) => {
          setGenieErr(msg);
          setGenieStatus('error');
        },
        () => setGenieStatus('idle')
      );
      genieRef.current = handle;
      setGenieStatus('live');
    } catch (err) {
      setGenieErr(err instanceof Error ? err.message : String(err));
      setGenieStatus('error');
    }
  };

  const stopRecon = async () => {
    if (genieRef.current) {
      await genieRef.current.stop();
      genieRef.current = null;
    }
    setGenieStatus('idle');
  };

  return (
    <aside
      aria-label={
        activeDrawer === 'news'
          ? 'Global News and Rankings'
          : activeDrawer === 'research'
            ? 'Research Tree'
            : activeDrawer === 'diplomacy'
              ? 'Diplomacy'
              : activeDrawer === 'officers'
                ? 'Special Officers'
                : 'Intelligence and AI Command'
      }
      className="pointer-events-auto fixed right-2.5 top-16 bottom-14 z-30 flex w-[calc(100vw-20px)] max-w-[400px] flex-col overflow-hidden rounded-lg border border-sky-200/30 shadow-2xl"
      style={{ backgroundColor: 'rgba(11, 24, 36, 0.96)' }}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-700/80 px-4 py-3">
        <div className="flex items-center gap-2">
          {activeDrawer === 'news' && <Newspaper className="h-4 w-4 text-amber-300" />}
          {activeDrawer === 'research' && <FlaskConical className="h-4 w-4 text-sky-400" />}
          {activeDrawer === 'diplomacy' && <Handshake className="h-4 w-4 text-amber-400" />}
          {activeDrawer === 'officers' && <Award className="h-4 w-4 text-amber-300" />}
          {activeDrawer === 'intel' && <Brain className="h-4 w-4 text-emerald-400" />}
          <h2 className="font-display text-lg font-bold tracking-wide text-white">
            {activeDrawer === 'news'
              ? 'Theater Wire & Rankings'
              : activeDrawer === 'research'
                ? 'Military Research'
                : activeDrawer === 'diplomacy'
                  ? 'Foreign Diplomacy'
                  : activeDrawer === 'officers'
                    ? 'Special Officer Corps'
                    : 'Intel & Command AI'}
          </h2>
        </div>
        <button
          type="button"
          aria-label="Close drawer"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-700/60 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto theater-scroll p-4 text-xs">
        {/* GLOBAL NEWS & RANKINGS DRAWER */}
        {activeDrawer === 'news' && (
          <div className="space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-sm font-bold tracking-wide text-white">
                  Global Power Standings
                </h3>
                <span className="font-mono-nums text-[10px] text-slate-400">
                  Target {gameState.vpTarget} VP
                </span>
              </div>
              <div className="overflow-hidden rounded-md border border-slate-700/80 bg-slate-900/55">
                <table className="w-full text-left text-[11px] tabular-nums">
                  <thead className="border-b border-slate-700/80 text-[10px] text-slate-400">
                    <tr>
                      <th className="px-2.5 py-1.5 font-medium">Nation</th>
                      <th className="px-2 py-1.5 font-medium text-right">VP</th>
                      <th className="px-2 py-1.5 font-medium text-right">City</th>
                      <th className="px-2 py-1.5 font-medium text-right">Unit</th>
                      <th className="px-2 py-1.5 font-medium text-right">K/L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {getGlobalRankings(gameState).map((row, idx) => {
                      const fDef = getFactionDef(row.factionId);
                      const isPlayer = row.factionId === gameState.playerFaction;
                      return (
                        <tr
                          key={row.factionId}
                          className={isPlayer ? 'bg-sky-950/35' : ''}
                        >
                          <td className="px-2.5 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-nums text-[10px] text-slate-500">
                                {idx + 1}
                              </span>
                              <span
                                className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border border-white/40"
                                style={{ backgroundColor: fDef.color }}
                              />
                              {gameState.gameMode === 'spectator' && onSpectateFaction ? (
                                <button
                                  type="button"
                                  onClick={() => onSpectateFaction(row.factionId)}
                                  title={`Spectate ${fDef.name}`}
                                  className={`font-semibold truncate max-w-[92px] text-left cursor-pointer hover:text-amber-300 ${
                                    isPlayer ? 'text-amber-200 underline decoration-amber-400/60' : 'text-white'
                                  }`}
                                >
                                  {fDef.shortName}
                                </button>
                              ) : (
                                <span className="font-semibold text-white truncate max-w-[118px]">
                                  {fDef.shortName}
                                </span>
                              )}
                              {gameState.gameMode === 'spectator' && row.botId ? (
                                onChangeBotAssignment ? (
                                  <select
                                    aria-label={`AI bot for ${fDef.name}`}
                                    value={row.botId}
                                    onChange={(e) => {
                                      onChangeBotAssignment(row.factionId, e.target.value as BotStrategyId);
                                      e.currentTarget.blur();
                                    }}
                                    className="rounded border border-slate-600/80 bg-slate-900 px-1 py-0.5 font-mono-nums text-[9px] uppercase text-sky-300 outline-none focus:border-amber-400 cursor-pointer"
                                  >
                                    <optgroup label="MAHARGHYA">
                                      {BOT_STRATEGY_LIST.filter((b) => b.sourceLabel.includes('MAHARGHYA')).map((b) => (
                                        <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                                          {b.name.replace(/\s*\(MAHARGHYA\)/, '').toUpperCase()}
                                        </option>
                                      ))}
                                    </optgroup>
                                    <optgroup label="KULDEEP">
                                      {BOT_STRATEGY_LIST.filter((b) => b.sourceLabel.includes('KULDEEP')).map((b) => (
                                        <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                                          {b.name.replace(/\s*\(KULDEEP\)/, '').toUpperCase()}
                                        </option>
                                      ))}
                                    </optgroup>
                                    <optgroup label="Built-in">
                                      {BOT_STRATEGY_LIST.filter(
                                        (b) => !b.sourceLabel.includes('MAHARGHYA') && !b.sourceLabel.includes('KULDEEP')
                                      ).map((b) => (
                                        <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                                          {b.id.toUpperCase()}
                                        </option>
                                      ))}
                                    </optgroup>
                                  </select>
                                ) : (
                                  <span className="font-mono-nums text-[9px] uppercase text-sky-300">
                                    {row.botId}
                                  </span>
                                )
                              ) : !isPlayer ? (
                                <span
                                  className={`text-[9px] uppercase ${
                                    row.statusVsPlayer === 'war'
                                      ? 'text-red-400'
                                      : row.statusVsPlayer === 'coalition'
                                        ? 'text-emerald-400'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {row.statusVsPlayer}
                                </span>
                              ) : null}
                            </div>
                            {gameState.gameMode === 'spectator' && (() => {
                              const plan = getBotCampaignPlan(gameState, row.factionId);
                              if (!plan) return null;
                              const jumpId = plan.targetProvinceId ?? plan.stagingProvinceId;
                              const destName = jumpId ? (PROVINCE_MAP[jumpId]?.name ?? jumpId) : null;
                              const stanceCls =
                                plan.stance === 'defend'
                                  ? 'text-red-300'
                                  : plan.stance === 'flank' || plan.stance === 'siege'
                                    ? 'text-amber-300'
                                    : plan.stance === 'conquer' || plan.stance === 'blitz'
                                      ? 'text-emerald-300'
                                      : 'text-slate-400';
                              return (
                                <button
                                  type="button"
                                  disabled={!jumpId}
                                  onClick={() => {
                                    if (jumpId) onFocusProvince(jumpId);
                                  }}
                                  title={plan.strategyNote}
                                  className={`mt-0.5 block pl-4 text-left font-mono-nums text-[9px] uppercase tracking-wide ${stanceCls} ${
                                    jumpId ? 'hover:underline cursor-pointer' : 'cursor-default'
                                  }`}
                                >
                                  {plan.stance}
                                  {destName ? ` · ${destName}` : ''}
                                  {plan.pivotCount > 0 ? ` (P${plan.pivotCount})` : ''}
                                </button>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono-nums font-bold text-amber-300">
                            {row.vp}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono-nums text-slate-200">
                            {row.provinces}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono-nums text-slate-200">
                            {row.units}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono-nums text-slate-400">
                            {row.destroyed}/{row.lost}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-display text-sm font-bold tracking-wide text-white">
                Theater Dispatches
              </h3>
              <div className="space-y-1.5">
                {gameState.events.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No dispatches logged yet.</p>
                ) : (
                  gameState.events.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      disabled={!ev.provinceId}
                      onClick={() => {
                        if (ev.provinceId) onFocusProvince(ev.provinceId);
                      }}
                      className={`w-full rounded border px-2.5 py-2 text-left text-[11px] leading-snug transition-colors ${
                        ev.tone === 'alert' || ev.tone === 'combat'
                          ? 'border-red-500/35 bg-red-950/20 text-slate-100'
                          : ev.tone === 'capture'
                            ? 'border-amber-400/35 bg-amber-950/20 text-slate-100'
                            : ev.tone === 'diplomacy'
                              ? 'border-sky-400/35 bg-sky-950/20 text-slate-100'
                              : ev.tone === 'tech'
                                ? 'border-emerald-400/35 bg-emerald-950/20 text-slate-100'
                                : 'border-slate-700/70 bg-slate-900/55 text-slate-200'
                      } ${ev.provinceId ? 'hover:border-sky-300 cursor-pointer' : 'cursor-default'}`}
                    >
                      <span className="font-mono-nums mr-1.5 text-[10px] text-sky-300">
                        D{ev.day} {String(ev.hour).padStart(2, '0')}h
                      </span>
                      <span>{ev.text}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* RESEARCH DRAWER */}
        {activeDrawer === 'research' && (
          <div className="space-y-3">
            {nation.tech.activeId && (
              <div className="rounded-md border border-sky-400/40 bg-sky-950/40 p-3">
                <div className="flex items-center justify-between font-semibold text-sky-200">
                  <span>{TECH_NODES.find((t) => t.id === nation.tech.activeId)?.name}</span>
                  <span className="font-mono-nums">{formatDuration(nation.tech.remainingSec)}</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                  <div
                    className="h-full bg-sky-400"
                    style={{
                      width: `${Math.min(100, Math.round((1 - nation.tech.remainingSec / Math.max(1, nation.tech.totalSec)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {TECH_NODES.map((node) => {
              const unlocked = nation.tech.unlocked.includes(node.id);
              const isActive = nation.tech.activeId === node.id;
              const prereqMet = !node.requires || nation.tech.unlocked.includes(node.requires);
              const affordable =
                nation.resources.funds >= node.costFunds && nation.resources.rare >= node.costRare;
              const canStart = !unlocked && !nation.tech.activeId && prereqMet && affordable;

              return (
                <div
                  key={node.id}
                  className={`rounded-md border p-3 ${
                    unlocked
                      ? 'border-emerald-500/40 bg-emerald-950/25'
                      : isActive
                        ? 'border-sky-400/60 bg-sky-950/25'
                        : 'border-slate-700/70 bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">{node.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {node.branch.toUpperCase()} · Tier {node.tier}
                      </div>
                    </div>
                    <span className="font-mono-nums text-[11px] text-emerald-300">
                      {unlocked ? 'Done' : `$${node.costFunds} · ${node.costRare}R`}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-300">{node.description}</p>
                  {!unlocked && !isActive && (
                    <button
                      type="button"
                      disabled={!canStart}
                      onClick={() => onStartResearch(node.id)}
                      className={`mt-2 w-full rounded px-3 py-1.5 text-[11px] font-semibold ${
                        canStart
                          ? 'bg-sky-500 text-slate-950 hover:bg-sky-400 cursor-pointer'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {!prereqMet
                        ? `Requires ${TECH_NODES.find((t) => t.id === node.requires)?.name}`
                        : nation.tech.activeId
                          ? 'Research Slot Busy'
                          : affordable
                            ? `Start Research (${formatDuration(node.researchSec)})`
                            : 'Insufficient Funds or Rare'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* DIPLOMACY DRAWER */}
        {activeDrawer === 'diplomacy' && (
          <div className="space-y-3">
            {PLAYABLE_FACTIONS.filter((fid) => fid !== gameState.playerFaction).map((fid) => {
              const fDef = getFactionDef(fid);
              const status = nation.diplomacy[fid];
              const rel = nation.relations[fid];
              const vp = getVictoryPoints(gameState, fid);

              return (
                <div
                  key={fid}
                  className="rounded-md border border-slate-700/80 bg-slate-900/55 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-3 w-3 rounded-sm border border-white/50"
                        style={{ backgroundColor: fDef.color }}
                      />
                      <div>
                        <div className="font-semibold text-white">{fDef.name}</div>
                        <div className="font-mono-nums text-[10px] text-slate-400">
                          {vp} VP · Relations {rel > 0 ? `+${rel}` : rel}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        status === 'war'
                          ? 'text-red-400'
                          : status === 'coalition'
                            ? 'text-emerald-400'
                            : 'text-sky-300'
                      }`}
                    >
                      {status}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {status !== 'war' && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'war')}
                        className="rounded bg-red-600/85 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500 cursor-pointer"
                      >
                        Declare War
                      </button>
                    )}
                    {status === 'war' && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'peace')}
                        className="rounded border border-slate-500 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:border-sky-400 cursor-pointer"
                      >
                        Ceasefire ($100)
                      </button>
                    )}
                    {status === 'peace' && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'pact')}
                        className="rounded border border-sky-400/50 bg-sky-950/60 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-900/60 cursor-pointer"
                      >
                        Sign Pact
                      </button>
                    )}
                    {(status === 'peace' || status === 'pact') && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'coalition')}
                        className="rounded border border-emerald-400/50 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/60 cursor-pointer"
                      >
                        Coalition
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSendTribute(fid)}
                      className="rounded border border-amber-400/40 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:border-amber-300 cursor-pointer"
                    >
                      Aid ($120)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* SPECIAL OFFICERS DRAWER */}
        {activeDrawer === 'officers' && (() => {
          const ownedProvs = PROVINCE_DEFS.filter(
            (p) => !p.isSea && gameState.provinces[p.id]?.owner === gameState.playerFaction
          );
          const fallbackProv =
            (gameState.selectedProvinceId &&
              ownedProvs.some((p) => p.id === gameState.selectedProvinceId) &&
              gameState.selectedProvinceId) ||
            ownedProvs[0]?.id ||
            '';
          const effectiveProv = ownedProvs.some((p) => p.id === officerTargetProv)
            ? officerTargetProv
            : fallbackProv;

          return (
            <div className="space-y-3">
              <div className="rounded-md border border-slate-700/80 bg-slate-900/60 p-2.5">
                <label
                  htmlFor="officer-sector"
                  className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  Target Assignment Sector
                </label>
                <select
                  id="officer-sector"
                  value={effectiveProv}
                  onChange={(e) => setOfficerTargetProv(e.target.value)}
                  className="w-full rounded border border-slate-600 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-400"
                >
                  {ownedProvs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-slate-400">
                  Each fictional officer grants one sector bonus and levels up (1–{OFFICER_MAX_LEVEL}) through combat and service.
                </p>
              </div>

              {OFFICER_DEFS.map((oDef) => {
                const hired = (gameState.officers ?? []).find((o) => o.id === oDef.id);
                const ownedByMe = hired && hired.owner === gameState.playerFaction;
                const affordable =
                  nation.resources.funds >= oDef.costFunds && nation.resources.rare >= oDef.costRare;
                const nextXp = hired ? getOfficerXpForNextLevel(hired.level) : 100;
                const xpPct =
                  hired && hired.level < OFFICER_MAX_LEVEL
                    ? Math.min(100, Math.round((hired.xp / Math.max(1, nextXp)) * 100))
                    : 100;

                return (
                  <div
                    key={oDef.id}
                    className={`rounded-md border p-3 space-y-1.5 ${
                      ownedByMe
                        ? 'border-amber-400/45 bg-amber-950/20'
                        : 'border-slate-700/75 bg-slate-900/55'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white">
                          {oDef.callsign}{' '}
                          <span className="font-normal text-slate-400">· {oDef.name}</span>
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-sky-300">
                          {oDef.bonusKind} bonus · +{Math.round(oDef.bonusPerLevel * 100)}% / lvl
                        </div>
                      </div>
                      {ownedByMe ? (
                        <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono-nums text-[10px] font-bold text-amber-300">
                          Lv.{hired.level}
                        </span>
                      ) : (
                        <span className="font-mono-nums text-[10px] text-emerald-300">
                          ${oDef.costFunds} · {oDef.costRare}R
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300">{oDef.description}</p>

                    {ownedByMe ? (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            Stationed: {PROVINCE_MAP[hired.provinceId]?.name ?? hired.provinceId}
                          </span>
                          <span className="font-mono-nums text-emerald-300">
                            +{Math.round(getOfficerBonusValue(hired) * 100)}% active
                          </span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded bg-slate-800">
                          <div className="h-full bg-amber-400" style={{ width: `${xpPct}%` }} />
                        </div>
                        <button
                          type="button"
                          disabled={!effectiveProv || hired.provinceId === effectiveProv}
                          onClick={() => onAssignOfficer(oDef.id, effectiveProv)}
                          className="w-full rounded border border-amber-400/45 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-950/50 disabled:opacity-45 cursor-pointer"
                        >
                          {hired.provinceId === effectiveProv
                            ? 'Stationed Here'
                            : `Relocate to ${PROVINCE_MAP[effectiveProv]?.name ?? 'Sector'}`}
                        </button>
                      </div>
                    ) : hired ? (
                      <div className="pt-1 text-[10px] text-slate-400">
                        Serving with {getFactionDef(hired.owner).name}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          gameState.gameMode === 'spectator' || !effectiveProv || !affordable
                        }
                        onClick={() => onRecruitOfficer(oDef.id, effectiveProv)}
                        className={`mt-1 w-full rounded px-3 py-1.5 text-[11px] font-semibold ${
                          gameState.gameMode !== 'spectator' && effectiveProv && affordable
                            ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {gameState.gameMode === 'spectator'
                          ? 'Spectator Mode (Read-Only)'
                          : affordable
                            ? `Commission to ${PROVINCE_MAP[effectiveProv]?.name ?? 'Sector'}`
                            : 'Insufficient Funds or Rare'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* INTEL & AI COMMAND CENTER */}
        {activeDrawer === 'intel' && (
          <div className="space-y-3">
            {/* Sub-tabs */}
            <div className="grid grid-cols-5 gap-1 rounded-md bg-slate-900/90 p-1">
              {(
                [
                  { id: 'tactical', label: 'Fast', icon: Zap },
                  { id: 'strategy', label: 'Deep', icon: Brain },
                  { id: 'search', label: 'Match', icon: Search },
                  { id: 'research', label: 'Brief', icon: Globe },
                  { id: 'recon', label: 'Recon', icon: Radio },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setIntelTab(id)}
                  className={`flex flex-col items-center gap-0.5 rounded py-1.5 text-[10px] font-semibold cursor-pointer ${
                    intelTab === id
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {intelTab === 'tactical' && (
              <div className="space-y-2.5">
                {gameState.gameMode === 'spectator' && (() => {
                  const leaderBotId = nation.botId ?? 'standard';
                  const leaderBot = getBotStrategy(leaderBotId);
                  const leaderDef = getFactionDef(gameState.playerFaction);
                  const plan = getBotCampaignPlan(gameState, gameState.playerFaction);
                  const targetName = plan?.targetProvinceId
                    ? (PROVINCE_MAP[plan.targetProvinceId]?.name ?? plan.targetProvinceId)
                    : null;
                  const stagingName = plan?.stagingProvinceId
                    ? (PROVINCE_MAP[plan.stagingProvinceId]?.name ?? plan.stagingProvinceId)
                    : null;
                  const stanceColor =
                    plan?.stance === 'defend'
                      ? 'bg-red-500/20 text-red-300 border-red-400/40'
                      : plan?.stance === 'flank' || plan?.stance === 'siege'
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                        : plan?.stance === 'conquer' || plan?.stance === 'blitz'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                          : 'bg-slate-700/50 text-slate-200 border-slate-500/40';
                  return (
                    <div
                      aria-label="Active bot leader strategy"
                      className="rounded-md border border-sky-400/35 bg-slate-900/80 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                            Active Bot Leader
                          </div>
                          <div className="truncate font-display text-sm font-bold tracking-wide text-white">
                            {leaderBot.name.replace(/\s*\((MAHARGHYA|KULDEEP)\)/, '')} · {leaderDef.name}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono-nums text-[9px] font-bold uppercase tracking-wider ${stanceColor}`}
                        >
                          {plan ? plan.stance : 'init'}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-200">
                        {plan
                          ? plan.strategyNote
                          : 'Awaiting first strategic assessment — advance simulation speed to observe campaign planning.'}
                      </p>
                      {plan && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {plan.targetProvinceId && (
                            <button
                              type="button"
                              onClick={() => onFocusProvince(plan.targetProvinceId!)}
                              className="rounded border border-emerald-400/40 bg-emerald-950/40 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:border-emerald-300 cursor-pointer"
                            >
                              Target: {targetName}
                            </button>
                          )}
                          {plan.stagingProvinceId && plan.stagingProvinceId !== plan.targetProvinceId && (
                            <button
                              type="button"
                              onClick={() => onFocusProvince(plan.stagingProvinceId!)}
                              className="rounded border border-sky-400/40 bg-sky-950/40 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:border-sky-300 cursor-pointer"
                            >
                              Stage: {stagingName}
                            </button>
                          )}
                          {plan.pivotCount > 0 && (
                            <span className="font-mono-nums text-[10px] text-amber-300">
                              {plan.pivotCount} pivot{plan.pivotCount === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                <p className="text-[11px] text-slate-300">
                  Low-latency tactical orders powered by <span className="font-mono text-sky-300">gemini-3.5-flash-lite</span>.
                </p>
                <textarea
                  rows={2}
                  value={tacticalPrompt}
                  onChange={(e) => setTacticalPrompt(e.target.value)}
                  className="w-full rounded border border-slate-600/70 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  disabled={tacticalBusy}
                  onClick={runTactical}
                  className="flex w-full items-center justify-center gap-1.5 rounded bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                >
                  {tacticalBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Ask Operations Officer
                </button>
                {tacticalErr && (
                  <div className="rounded border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200">
                    {tacticalErr}
                  </div>
                )}
                {tacticalOut && (
                  <div className="whitespace-pre-wrap rounded border border-slate-700 bg-slate-900/70 p-3 text-[11px] leading-relaxed text-slate-100">
                    {tacticalOut}
                  </div>
                )}
              </div>
            )}

            {intelTab === 'strategy' && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-slate-300">
                  High-thinking multi-front war plan via <span className="font-mono text-sky-300">gemini-4-carbon</span> (requires paid key).
                </p>
                <textarea
                  rows={2}
                  value={strategyPrompt}
                  onChange={(e) => setStrategyPrompt(e.target.value)}
                  className="w-full rounded border border-slate-600/70 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  disabled={strategyBusy}
                  onClick={runStrategy}
                  className="flex w-full items-center justify-center gap-1.5 rounded bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                >
                  {strategyBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Brain className="h-3.5 w-3.5" />}
                  Generate War Room Plan
                </button>
                {strategyErr && (
                  <div className="rounded border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200">
                    {strategyErr}
                  </div>
                )}
                {strategyThoughts && (
                  <details className="rounded border border-slate-700/80 bg-slate-900/50 p-2 text-[11px] text-slate-400">
                    <summary className="cursor-pointer font-semibold text-slate-300">Reasoning Summary</summary>
                    <p className="mt-1.5 whitespace-pre-wrap">{strategyThoughts}</p>
                  </details>
                )}
                {strategyOut && (
                  <div className="whitespace-pre-wrap rounded border border-slate-700 bg-slate-900/70 p-3 text-[11px] leading-relaxed text-slate-100">
                    {strategyOut}
                  </div>
                )}
              </div>
            )}

            {intelTab === 'search' && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-slate-300">
                  Semantic similarity matching across units, provinces, techs, and doctrines via{' '}
                  <span className="font-mono text-sky-300">gemini-embedding-2</span>.
                </p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') runSemanticSearch();
                    }}
                    placeholder="Search tactics, units, cities..."
                    className="flex-1 rounded border border-slate-600/70 bg-slate-900 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    disabled={searchBusy}
                    onClick={runSemanticSearch}
                    className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                  >
                    {searchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Match'}
                  </button>
                </div>
                {searchErr && (
                  <div className="rounded border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200">
                    {searchErr}
                  </div>
                )}
                <div className="space-y-1.5">
                  {searchResults.map((r) => {
                    const entry = INTEL_CORPUS.find((d) => d.id === r.id);
                    if (!entry) return null;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          if (entry.kind === 'province') onFocusProvince(entry.refId);
                        }}
                        className="w-full rounded border border-slate-700/80 bg-slate-900/70 p-2.5 text-left hover:border-sky-400/60 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{entry.title}</span>
                          <span className="font-mono-nums text-[10px] text-emerald-300">
                            {(r.score * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="text-[10px] text-sky-300">{entry.subtitle}</div>
                        <div className="mt-1 text-[11px] text-slate-300">{entry.text}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {intelTab === 'research' && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-slate-300">
                  Autonomous web intelligence dossier via{' '}
                  <span className="font-mono text-sky-300">deep-research-preview-04-2026</span> (requires paid key).
                </p>
                <input
                  type="text"
                  value={researchTopic}
                  onChange={(e) => setResearchTopic(e.target.value)}
                  className="w-full rounded border border-slate-600/70 bg-slate-900 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  disabled={researchBusy}
                  onClick={runDeepResearch}
                  className="flex w-full items-center justify-center gap-1.5 rounded bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                >
                  {researchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                  Start Deep Research
                </button>
                {researchStatus && <div className="text-[11px] text-sky-300">{researchStatus}</div>}
                {researchErr && (
                  <div className="rounded border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200">
                    {researchErr}
                  </div>
                )}
                {researchOut && (
                  <div className="space-y-2 rounded border border-slate-700 bg-slate-900/70 p-3 text-[11px] leading-relaxed text-slate-100">
                    <div className="whitespace-pre-wrap">{researchOut}</div>
                    {researchCitations.length > 0 && (
                      <div className="border-t border-slate-700 pt-2">
                        <div className="mb-1 font-semibold text-sky-300">Sources</div>
                        <ul className="space-y-1">
                          {researchCitations.map((c, idx) => (
                            <li key={idx}>
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sky-400 underline hover:text-sky-300"
                              >
                                {c.title || c.url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {intelTab === 'recon' && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-slate-300">
                  Real-time interactive aerial recon feed powered by <span className="font-mono text-sky-300">models/genie-4</span> (requires paid key).
                </p>
                <div className="relative aspect-video w-full overflow-hidden rounded border border-slate-700 bg-slate-950">
                  <video ref={videoRef} autoPlay playsInline className="h-full w-full object-cover" />
                  {genieStatus !== 'live' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 text-[11px] text-slate-300">
                      {genieStatus === 'connecting' ? 'Establishing WebRTC recon feed...' : 'Recon stream offline'}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  {genieStatus !== 'live' ? (
                    <button
                      type="button"
                      disabled={genieStatus === 'connecting'}
                      onClick={startRecon}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Launch Recon Feed
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecon}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      End Recon Feed
                    </button>
                  )}
                </div>
                {genieErr && (
                  <div className="rounded border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200">
                    {genieErr}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
