import React, { useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Cpu,
  EyeOff,
  Globe,
  Handshake,
  Loader2,
  Medal,
  Newspaper,
  Radio,
  Search,
  Send,
  Shield,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { STRATEGIC_FOCUS_DEFS, getBotCampaignPlan, getBotStrategy } from '../game/ai';
import { MAX_SPIES_PER_NATION } from '../game/engine';
import {
  DOCTRINE_CONFIG,
  INSURGENCY_MORALE_THRESHOLD,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SPY_MISSION_DEFS,
  UNIT_DEFS,
  getFactionDef,
} from '../game/mapData';
import {
  OFFICER_DEFS,
  OFFICER_MAX_LEVEL,
  getOfficerBonusValue,
  getOfficerXpForNextLevel,
} from '../game/officers';
import {
  areCoalitionAllies,
  getCoalitionVictoryPoints,
  getGlobalRankings,
  getTeamUpRemainingSec,
  getVictoryPoints,
  isTeamUpActive,
} from '../game/rules';
import {
  DiplomaticStatus,
  FactionId,
  GameState,
  IntelCorpusEntry,
  SpyMissionType,
} from '../game/types';
import {
  deepStrategyAdvice,
  fastTacticalAdvice,
  fetchLiveGlobalBriefing,
  requestGenieSession,
  semanticIntelSearch,
} from '../services/geminiClient';
import { ActiveDrawer } from './HudOverlay';
import { NationFlag } from './NationFlag';

interface CommandDrawersProps {
  gameState: GameState;
  activeDrawer: ActiveDrawer;
  intelCorpus: IntelCorpusEntry[];
  onClose: () => void;
  onFocusProvince: (provinceId: string) => void;
  onSetDiplomacy: (target: FactionId, status: DiplomaticStatus) => void;
  onSendTribute: (target: FactionId) => void;
  onRecruitOfficer: (officerId: string, provinceId: string) => void;
  onAssignOfficer: (officerId: string, provinceId: string) => void;
  onDeploySpy: (provinceId: string, spyType: SpyMissionType) => void;
  onRecallSpy: (spyId: string) => void;
}

type IntelTab = 'tactical' | 'strategy' | 'search' | 'research' | 'recon';

export const CommandDrawers: React.FC<CommandDrawersProps> = ({
  gameState,
  activeDrawer,
  intelCorpus,
  onClose,
  onFocusProvince,
  onSetDiplomacy,
  onSendTribute,
  onRecruitOfficer,
  onAssignOfficer,
  onDeploySpy,
  onRecallSpy,
}) => {
  const [intelTab, setIntelTab] = useState<IntelTab>('tactical');
  const [tacticalPrompt, setTacticalPrompt] = useState(
    'Suggest immediate priority moves for our next offensive.'
  );
  const [tacticalOut, setTacticalOut] = useState('');
  const [tacticalBusy, setTacticalBusy] = useState(false);
  const [tacticalErr, setTacticalErr] = useState('');

  const [strategyOut, setStrategyOut] = useState('');
  const [strategyBusy, setStrategyBusy] = useState(false);
  const [strategyErr, setStrategyErr] = useState('');

  const [searchQuery, setSearchQuery] = useState('anti-armor helicopter tank counter');
  const [searchResults, setSearchResults] = useState<
    Array<{ entry: IntelCorpusEntry; score: number }>
  >([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchErr, setSearchErr] = useState('');

  const [researchQuery, setResearchQuery] = useState(
    'Modern South Asia missile defense doctrine and carrier deterrence'
  );
  const [researchOut, setResearchOut] = useState('');
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchErr, setResearchErr] = useState('');

  const [geniePrompt, setGeniePrompt] = useState(
    'Himalayan high-altitude forward airbase at dawn under radar alert'
  );
  const [genieInfo, setGenieInfo] = useState<{
    sessionId?: string;
    embedUrl?: string;
    message?: string;
    status?: string;
  } | null>(null);
  const [genieBusy, setGenieBusy] = useState(false);

  const [officerTargetProv, setOfficerTargetProv] = useState<string>('');
  const [spyType, setSpyType] = useState<SpyMissionType>('intelligence');
  const [spyProvinceId, setSpyProvinceId] = useState<string>('');

  if (
    activeDrawer === 'none' ||
    activeDrawer === 'admin' ||
    activeDrawer === 'research'
  ) {
    return null;
  }

  const nation = gameState.nations[gameState.playerFaction];
  const playerDef = getFactionDef(gameState.playerFaction);
  const rankings = getGlobalRankings(gameState);

  const buildTheaterSnapshot = () => {
    const ownedProvs = Object.values(gameState.provinces)
      .filter((p) => p.owner === gameState.playerFaction && !PROVINCE_MAP[p.id]?.isSea)
      .map((p) => {
        const def = PROVINCE_MAP[p.id];
        return `${def.name} (VP ${def.vpValue}, Morale ${Math.round(p.hp)}%)`;
      });
    const playerUnits = gameState.units
      .filter((u) => u.owner === gameState.playerFaction && u.hp > 0)
      .map(
        (u) =>
          `${u.name} (${UNIT_DEFS[u.type].name}) at ${PROVINCE_MAP[u.provinceId]?.name ?? u.provinceId}`
      );
    const hostileUnits = gameState.units
      .filter(
        (u) =>
          u.owner !== gameState.playerFaction &&
          nation.diplomacy[u.owner] === 'war' &&
          u.hp > 0
      )
      .slice(0, 14)
      .map(
        (u) =>
          `${getFactionDef(u.owner).shortName} ${UNIT_DEFS[u.type].shortName} at ${PROVINCE_MAP[u.provinceId]?.name ?? u.provinceId}`
      );
    return {
      day: gameState.day,
      hour: gameState.hour,
      faction: playerDef.name,
      vp: getVictoryPoints(gameState, gameState.playerFaction),
      vpTarget: gameState.vpTarget,
      resources: nation.resources,
      ownedProvs,
      playerUnits,
      hostileUnits,
      unlockedTechs: nation.tech.unlocked,
    };
  };

  const runTactical = async () => {
    setTacticalBusy(true);
    setTacticalErr('');
    try {
      const res = await fastTacticalAdvice(tacticalPrompt, buildTheaterSnapshot());
      setTacticalOut(res.text);
    } catch (err) {
      setTacticalErr(err instanceof Error ? err.message : 'Unable to reach Gemini tactical server.');
    } finally {
      setTacticalBusy(false);
    }
  };

  const runStrategy = async () => {
    setStrategyBusy(true);
    setStrategyErr('');
    try {
      const res = await deepStrategyAdvice(buildTheaterSnapshot());
      setStrategyOut(res.text);
    } catch (err) {
      setStrategyErr(err instanceof Error ? err.message : 'Deep Research agent error.');
    } finally {
      setStrategyBusy(false);
    }
  };

  const runSearch = async () => {
    setSearchBusy(true);
    setSearchErr('');
    try {
      const subset = intelCorpus.slice(0, 24);
      const res = await semanticIntelSearch(searchQuery, subset);
      const scored = res.results
        .map((r) => {
          const entry = subset.find((d) => d.id === r.id);
          return entry ? { entry, score: r.score } : null;
        })
        .filter((x): x is { entry: IntelCorpusEntry; score: number } => Boolean(x));
      setSearchResults(scored);
    } catch (err) {
      setSearchErr(err instanceof Error ? err.message : 'Embedding search failed.');
    } finally {
      setSearchBusy(false);
    }
  };

  const runResearchBrief = async () => {
    setResearchBusy(true);
    setResearchErr('');
    try {
      const res = await fetchLiveGlobalBriefing(researchQuery);
      setResearchOut(res.text);
    } catch (err) {
      setResearchErr(err instanceof Error ? err.message : 'Deep Research briefing failed.');
    } finally {
      setResearchBusy(false);
    }
  };

  const runGenie = async () => {
    setGenieBusy(true);
    try {
      const res = await requestGenieSession();
      setGenieInfo({
        sessionId: res.interactionId,
        status: res.status,
        message: `Field recon channel active (${res.interactionId}) for: "${geniePrompt}"`,
      });
    } catch (err) {
      setGenieInfo({
        status: 'error',
        message: err instanceof Error ? err.message : 'Failed to initialize Genie session.',
      });
    } finally {
      setGenieBusy(false);
    }
  };

  const titleByDrawer: Record<string, string> = {
    news: 'World Herald & Standings',
    diplomacy: 'Foreign Ministry & Treaties',
    coalition: 'Coalition Command',
    espionage: 'Covert Espionage Agency',
    alerts: 'Theater Alerts & Morale Watch',
    officers: 'Special Military Officers',
    intel: 'Strategic AI Command',
  };

  return (
    <aside
      aria-label={titleByDrawer[activeDrawer] ?? 'Command Drawer'}
      className="fixed left-4 top-[174px] bottom-14 z-20 flex w-[380px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 text-slate-900 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/90 px-4 py-3">
        <div className="flex items-center gap-2">
          {activeDrawer === 'news' && <Newspaper className="h-4 w-4 text-blue-600" />}
          {activeDrawer === 'diplomacy' && <Handshake className="h-4 w-4 text-blue-600" />}
          {activeDrawer === 'coalition' && <Shield className="h-4 w-4 text-emerald-600" />}
          {activeDrawer === 'espionage' && <EyeOff className="h-4 w-4 text-slate-700" />}
          {activeDrawer === 'alerts' && <AlertTriangle className="h-4 w-4 text-amber-600" />}
          {activeDrawer === 'officers' && <Medal className="h-4 w-4 text-amber-600" />}
          {activeDrawer === 'intel' && <Cpu className="h-4 w-4 text-blue-600" />}
          <h2 className="text-sm font-bold text-slate-900">
            {titleByDrawer[activeDrawer] ?? 'Command'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 text-xs">
        {/* NEWS & STANDINGS */}
        {activeDrawer === 'news' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Global VP Standings (Solo Target {gameState.vpTarget} VP)
              </div>
              {rankings.map((row, idx) => {
                const fDef = getFactionDef(row.factionId);
                const bot = row.botId ? getBotStrategy(row.botId) : null;
                return (
                  <div
                    key={row.factionId}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                      row.factionId === gameState.playerFaction
                        ? 'border-blue-400 bg-blue-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-nums text-[11px] font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <NationFlag factionId={row.factionId} size="xs" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900">
                          {fDef.name}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {row.provinces} provs · {row.units} armies
                          {bot ? ` · ${bot.name}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono-nums">
                      <div className="font-bold text-slate-900">{row.vp} VP</div>
                      <div className="text-[10px] text-slate-500">{row.techs} techs</div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5 border-t border-slate-200 pt-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Recent Dispatches
              </div>
              {gameState.events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => ev.provinceId && onFocusProvince(ev.provinceId)}
                  className="flex w-full items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-left hover:border-blue-300 cursor-pointer"
                >
                  <span className="mt-0.5 shrink-0 font-mono-nums text-[10px] font-bold text-slate-400">
                    D{ev.day} {String(ev.hour).padStart(2, '0')}h
                  </span>
                  <span className="text-slate-700 leading-snug">{ev.text}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* DIPLOMACY */}
        {activeDrawer === 'diplomacy' && (
          <div className="space-y-2.5">
            {isTeamUpActive(gameState) && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
                <Shield className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  <span className="font-bold">Team-Up Truce ({getTeamUpRemainingSec(gameState)}s left):</span>{' '}
                  War is locked. Use this time to send aid, sign pacts, and form coalitions.
                </span>
              </div>
            )}
            {PLAYABLE_FACTIONS.filter((fid) => fid !== gameState.playerFaction).map((fid) => {
              const fDef = getFactionDef(fid);
              const status = nation.diplomacy[fid];
              const rel = nation.relations[fid];
              const vp = getVictoryPoints(gameState, fid);
              const truceLocked = isTeamUpActive(gameState);

              return (
                <div
                  key={fid}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-2xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <NationFlag factionId={fid} size="sm" />
                      <div>
                        <div className="font-bold text-slate-900">{fDef.name}</div>
                        <div className="font-mono-nums text-[10px] text-slate-500">
                          {vp} VP · Relations {rel > 0 ? `+${rel}` : rel}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                        status === 'war'
                          ? 'bg-red-100 text-red-700'
                          : status === 'coalition'
                            ? 'bg-emerald-100 text-emerald-700'
                            : status === 'pact'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {status}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {status !== 'war' && (
                      <button
                        type="button"
                        disabled={truceLocked}
                        title={truceLocked ? `Locked during Team-Up Truce (${getTeamUpRemainingSec(gameState)}s left)` : undefined}
                        onClick={() => onSetDiplomacy(fid, 'war')}
                        className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {truceLocked ? 'War Locked' : 'Declare War'}
                      </button>
                    )}
                    {status === 'war' && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'peace')}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Ceasefire ($220)
                      </button>
                    )}
                    {status === 'peace' && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'pact')}
                        className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                      >
                        Sign Pact
                      </button>
                    )}
                    {(status === 'peace' || status === 'pact') && (
                      <button
                        type="button"
                        onClick={() => onSetDiplomacy(fid, 'coalition')}
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        Coalition
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSendTribute(fid)}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Aid ($260)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* COALITION */}
        {activeDrawer === 'coalition' && (() => {
          const coalitionTarget = Math.round(gameState.vpTarget * 1.45);
          const sharedVp = getCoalitionVictoryPoints(gameState, gameState.playerFaction);
          const members = PLAYABLE_FACTIONS.filter(
            (fid) => fid === gameState.playerFaction || nation.diplomacy[fid] === 'coalition'
          );
          const candidates = PLAYABLE_FACTIONS.filter(
            (fid) => fid !== gameState.playerFaction && nation.diplomacy[fid] !== 'coalition'
          );

          return (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-950">Joint Coalition Victory</span>
                  <span className="font-mono-nums font-bold text-emerald-800">
                    {sharedVp} / {coalitionTarget} VP
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-200">
                  <div
                    className="h-full bg-emerald-600"
                    style={{ width: `${Math.min(100, Math.round((sharedVp / coalitionTarget) * 100))}%` }}
                  />
                </div>
                <p className="text-[11px] text-emerald-900">
                  Coalition mutual defense: partners cannot attack each other, automatically declare war on anyone attacking an ally, send armies to reinforce allies under attack, share radar visibility, and heal at 50% hospital rate in allied cities.
                </p>
                {isTeamUpActive(gameState) && (
                  <p className="rounded-lg bg-emerald-100 px-2 py-1 text-[10.5px] font-semibold text-emerald-900">
                    Team-Up Truce active ({getTeamUpRemainingSec(gameState)}s left) — ideal window to recruit allies before hostilities begin.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <Users className="h-3.5 w-3.5" /> Active Partners ({members.length})
                </div>
                {members.map((fid) => {
                  const reinforcingCount =
                    fid === gameState.playerFaction
                      ? 0
                      : gameState.units.filter((u) => {
                          if (u.owner !== fid || u.hp <= 0) return false;
                          const finalDestId =
                            u.path && u.path.length > 0
                              ? u.path[u.path.length - 1]
                              : u.toProvinceId ?? u.provinceId;
                          return gameState.provinces[finalDestId]?.owner === gameState.playerFaction;
                        }).length;
                  return (
                    <div
                      key={fid}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <NationFlag factionId={fid} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900">
                            {getFactionDef(fid).name}
                          </div>
                          {reinforcingCount > 0 && (
                            <div className="text-[10px] font-semibold text-emerald-700">
                              {reinforcingCount} army unit{reinforcingCount > 1 ? 's' : ''} reinforcing you
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="font-mono-nums font-bold text-emerald-700">
                        {getVictoryPoints(gameState, fid)} VP
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5 border-t border-slate-200 pt-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Invite Nations (+20 Relations Required)
                </div>
                {candidates.map((fid) => {
                  const rel = nation.relations[fid] ?? 0;
                  const eligible = rel >= 20;
                  return (
                    <div
                      key={fid}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <NationFlag factionId={fid} size="xs" />
                        <div>
                          <div className="font-semibold text-slate-800">
                            {getFactionDef(fid).shortName}
                          </div>
                          <div className="font-mono-nums text-[10px] text-slate-500">
                            Rel {rel >= 0 ? `+${rel}` : rel}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {!eligible && (
                          <button
                            type="button"
                            onClick={() => onSendTribute(fid)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Aid ($260)
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!eligible}
                          onClick={() => onSetDiplomacy(fid, 'coalition')}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
                        >
                          Invite
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* ESPIONAGE */}
        {activeDrawer === 'espionage' && (() => {
          const mySpies = (gameState.spies ?? []).filter(
            (s) => s.owner === gameState.playerFaction && s.active
          );
          const totalUpkeep = mySpies.reduce((sum, s) => sum + s.upkeepMoneyPerHour, 0);
          const spyDef = SPY_MISSION_DEFS[spyType];
          const validProvinces = PROVINCE_DEFS.filter((p) => {
            if (p.isSea) return false;
            const st = gameState.provinces[p.id];
            if (!st) return false;
            if (spyType === 'counter_ops') {
              return st.owner === gameState.playerFaction;
            }
            return (
              st.owner !== gameState.playerFaction &&
              st.owner !== 'neutral' &&
              !areCoalitionAllies(gameState, gameState.playerFaction, st.owner)
            );
          });

          const selectedValid =
            gameState.selectedProvinceId &&
            validProvinces.some((p) => p.id === gameState.selectedProvinceId)
              ? gameState.selectedProvinceId
              : '';
          const effectiveTargetProv = validProvinces.some((p) => p.id === spyProvinceId)
            ? spyProvinceId
            : selectedValid || validProvinces[0]?.id || '';

          const canAffordSpy = nation.resources.money >= spyDef.costMoney;
          const underCap = mySpies.length < MAX_SPIES_PER_NATION;
          const alreadyDeployed = mySpies.some(
            (s) => s.provinceId === effectiveTargetProv && s.type === spyType
          );

          return (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Active Cells: {mySpies.length} / {MAX_SPIES_PER_NATION}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Intelligence missions feed strictly through Fog-of-War perception.
                  </div>
                </div>
                <div className="text-right font-mono-nums">
                  <div className="font-bold text-slate-900">-${totalUpkeep}/h</div>
                  <div className="text-[10px] text-slate-500">Upkeep</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(SPY_MISSION_DEFS) as SpyMissionType[]).map((kind) => {
                  const def = SPY_MISSION_DEFS[kind];
                  const active = spyType === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setSpyType(kind)}
                      className={`rounded-xl border p-2 text-left transition cursor-pointer ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 text-blue-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>{def.shortLabel}</span>
                        <span className="font-mono-nums text-[10px] text-emerald-700">
                          ${def.costMoney}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono-nums text-[10px] text-slate-500">
                        Upkeep ${def.upkeepPerHour}/h
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="font-bold text-slate-900">{spyDef.label}</div>
                <p className="text-[11px] text-slate-600">{spyDef.summary}</p>
                <div>
                  <label
                    htmlFor="spy-target-province"
                    className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                  >
                    {spyType === 'counter_ops' ? 'Friendly Sector' : 'Foreign Target Sector'}
                  </label>
                  <select
                    id="spy-target-province"
                    value={effectiveTargetProv}
                    onChange={(e) => setSpyProvinceId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                  >
                    {validProvinces.map((p) => {
                      const ownerId = gameState.provinces[p.id]?.owner ?? 'neutral';
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} ({getFactionDef(ownerId).shortName})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={!effectiveTargetProv || !canAffordSpy || !underCap || alreadyDeployed}
                  onClick={() => effectiveTargetProv && onDeploySpy(effectiveTargetProv, spyType)}
                  className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
                >
                  {!underCap
                    ? `Agent Cap (${MAX_SPIES_PER_NATION}) Reached`
                    : alreadyDeployed
                      ? 'Mission Already Active Here'
                      : !canAffordSpy
                        ? `Insufficient Money ($${spyDef.costMoney})`
                        : `Deploy ${spyDef.shortLabel} ($${spyDef.costMoney})`}
                </button>
              </div>

              <div className="space-y-1.5 border-t border-slate-200 pt-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Deployed Operatives ({mySpies.length})
                </div>
                {mySpies.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-400">
                    No active operatives in the field.
                  </div>
                ) : (
                  mySpies.map((spy) => {
                    const mDef = SPY_MISSION_DEFS[spy.type];
                    const pName = PROVINCE_MAP[spy.provinceId]?.name ?? spy.provinceId;
                    const curOwner = gameState.provinces[spy.provinceId]?.owner ?? spy.targetFactionId;
                    return (
                      <div
                        key={spy.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onFocusProvince(spy.provinceId)}
                            className="flex items-center gap-1.5 text-left font-bold text-slate-900 hover:text-blue-600 cursor-pointer"
                          >
                            <NationFlag factionId={curOwner} size="xs" />
                            <span>
                              {mDef.shortLabel} · {pName}
                            </span>
                          </button>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono-nums text-[10px] text-slate-500">
                              -${spy.upkeepMoneyPerHour}/h
                            </span>
                            <button
                              type="button"
                              onClick={() => onRecallSpy(spy.id)}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              Recall
                            </button>
                          </div>
                        </div>
                        {spy.lastReport && (
                          <div className="text-[10.5px] text-slate-600">{spy.lastReport}</div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })()}

        {/* ALERTS & INSURGENCY MONITOR */}
        {activeDrawer === 'alerts' && (() => {
          const lowMoraleProvs = PROVINCE_DEFS.filter((p) => {
            const st = gameState.provinces[p.id];
            return (
              !p.isSea &&
              st?.owner === gameState.playerFaction &&
              st.hp < INSURGENCY_MORALE_THRESHOLD + 8
            );
          });
          const urgentEvents = gameState.events.filter(
            (e) => e.tone === 'alert' || e.tone === 'combat' || e.tone === 'capture'
          );

          return (
            <div className="space-y-4">
              {lowMoraleProvs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-red-600">
                    Low Morale / Insurgency Watch
                  </div>
                  {lowMoraleProvs.map((p) => {
                    const st = gameState.provinces[p.id];
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onFocusProvince(p.id)}
                        className="flex w-full items-center justify-between rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-left hover:border-red-400 cursor-pointer"
                      >
                        <span className="font-semibold text-red-900">{p.name}</span>
                        <span className="font-mono-nums font-bold text-red-700">
                          {Math.round(st.hp)}% morale
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Combat & Strategic Alerts ({urgentEvents.length})
                </div>
                {urgentEvents.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-400">
                    No active flashpoint alerts.
                  </div>
                ) : (
                  urgentEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => ev.provinceId && onFocusProvince(ev.provinceId)}
                      className="flex w-full items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:border-blue-300 cursor-pointer"
                    >
                      <span
                        className={`mt-1 h-2 w-2 rounded-full shrink-0 ${
                          ev.tone === 'alert'
                            ? 'bg-red-500'
                            : ev.tone === 'combat'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                      <div>
                        <div className="font-mono-nums text-[10px] font-bold text-slate-400">
                          Day {ev.day} · {String(ev.hour).padStart(2, '0')}:00
                        </div>
                        <div className="text-slate-800">{ev.text}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          );
        })()}

        {/* SPECIAL OFFICERS */}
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
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <label
                  htmlFor="officer-sector"
                  className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                >
                  Assignment Sector
                </label>
                <select
                  id="officer-sector"
                  value={effectiveProv}
                  onChange={(e) => setOfficerTargetProv(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500"
                >
                  {ownedProvs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-slate-500">
                  Officers grant a sector bonus and level up (Lv.1–{OFFICER_MAX_LEVEL}) in combat.
                </p>
              </div>

              {OFFICER_DEFS.map((oDef) => {
                const hired = (gameState.officers ?? []).find((o) => o.id === oDef.id);
                const ownedByMe = hired && hired.owner === gameState.playerFaction;
                const affordable =
                  nation.resources.money >= oDef.costMoney && nation.resources.rare >= oDef.costRare;
                const nextXp = hired ? getOfficerXpForNextLevel(hired.level) : 100;
                const xpPct =
                  hired && hired.level < OFFICER_MAX_LEVEL
                    ? Math.min(100, Math.round((hired.xp / Math.max(1, nextXp)) * 100))
                    : 100;

                return (
                  <div
                    key={oDef.id}
                    className={`rounded-xl border p-3 space-y-1.5 ${
                      ownedByMe
                        ? 'border-blue-300 bg-blue-50/50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {oDef.callsign}{' '}
                          <span className="font-normal text-slate-500">· {oDef.name}</span>
                        </div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                          {oDef.bonusKind} +{Math.round(oDef.bonusPerLevel * 100)}% / lvl
                        </div>
                      </div>
                      {ownedByMe ? (
                        <span className="rounded-md bg-blue-600 px-1.5 py-0.5 font-mono-nums text-[10px] font-bold text-white">
                          Lv.{hired.level}
                        </span>
                      ) : (
                        <span className="font-mono-nums text-[10px] font-bold text-emerald-700">
                          ${oDef.costMoney} · {oDef.costRare}R
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600">{oDef.description}</p>

                    {ownedByMe ? (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span>
                            Sector: {PROVINCE_MAP[hired.provinceId]?.name ?? hired.provinceId}
                          </span>
                          <span className="font-mono-nums font-bold text-emerald-700">
                            +{Math.round(getOfficerBonusValue(hired) * 100)}% active
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div className="h-full bg-blue-600" style={{ width: `${xpPct}%` }} />
                        </div>
                        <button
                          type="button"
                          disabled={!effectiveProv || hired.provinceId === effectiveProv}
                          onClick={() => onAssignOfficer(oDef.id, effectiveProv)}
                          className="w-full rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-45 cursor-pointer"
                        >
                          {hired.provinceId === effectiveProv
                            ? 'Stationed Here'
                            : `Relocate to ${PROVINCE_MAP[effectiveProv]?.name ?? 'Sector'}`}
                        </button>
                      </div>
                    ) : hired ? (
                      <div className="pt-1 text-[10px] text-slate-500">
                        Serving with {getFactionDef(hired.owner).name}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!effectiveProv || !affordable}
                        onClick={() => onRecruitOfficer(oDef.id, effectiveProv)}
                        className={`mt-1 w-full rounded-lg px-3 py-1.5 text-[11px] font-semibold ${
                          effectiveProv && affordable
                            ? 'bg-blue-600 text-white hover:bg-blue-700 cursor-pointer'
                            : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        {affordable
                          ? `Commission to ${PROVINCE_MAP[effectiveProv]?.name ?? 'Sector'}`
                          : 'Insufficient Money or Rare'}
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
            <div className="grid grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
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
                  className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                    intelTab === id
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-white'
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
                  const plan = getBotCampaignPlan(gameState, gameState.playerFaction);
                  const doctrineDef = DOCTRINE_CONFIG[nation.militaryDoctrine ?? 'european'];
                  const focusDef = nation.strategicFocus
                    ? STRATEGIC_FOCUS_DEFS[nation.strategicFocus]
                    : null;
                  const targetName = plan?.targetProvinceId
                    ? PROVINCE_MAP[plan.targetProvinceId]?.name ?? plan.targetProvinceId
                    : null;
                  const stagingName = plan?.stagingProvinceId
                    ? PROVINCE_MAP[plan.stagingProvinceId]?.name ?? plan.stagingProvinceId
                    : null;
                  return (
                    <div
                      aria-label="Active bot leader strategy"
                      className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                            AI Bot Active (Manual Orders Override)
                          </div>
                          <div className="truncate text-sm font-bold text-slate-900">
                            {leaderBot.name} · {playerDef.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 border border-slate-200">
                              {doctrineDef.shortLabel}
                            </span>
                            {focusDef && (
                              <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-blue-700 border border-blue-200">
                                {focusDef.label}
                              </span>
                            )}
                            {nation.aiStage && (
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono-nums text-[10px] font-bold uppercase text-emerald-700 border border-emerald-200">
                                {nation.aiStage}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-md bg-white px-2 py-0.5 font-mono-nums text-[10px] font-bold uppercase text-blue-700 border border-blue-200">
                          {plan ? plan.stance : 'init'}
                        </span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-700">
                        {plan
                          ? plan.strategyNote
                          : 'Awaiting first hourly strategic assessment.'}
                      </p>
                      {plan && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {plan.targetProvinceId && (
                            <button
                              type="button"
                              onClick={() => onFocusProvince(plan.targetProvinceId!)}
                              className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                            >
                              Target: {targetName}
                            </button>
                          )}
                          {plan.stagingProvinceId && plan.stagingProvinceId !== plan.targetProvinceId && (
                            <button
                              type="button"
                              onClick={() => onFocusProvince(plan.stagingProvinceId!)}
                              className="rounded-lg border border-blue-300 bg-white px-2 py-1 text-[10px] font-semibold text-blue-800 hover:bg-blue-50 cursor-pointer"
                            >
                              Stage: {stagingName}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <textarea
                  rows={2}
                  value={tacticalPrompt}
                  onChange={(e) => setTacticalPrompt(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  disabled={tacticalBusy}
                  onClick={runTactical}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {tacticalBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Ask Operations Officer
                </button>
                {tacticalErr && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    {tacticalErr}
                  </div>
                )}
                {tacticalOut && (
                  <div className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-800">
                    {tacticalOut}
                  </div>
                )}
              </div>
            )}

            {intelTab === 'strategy' && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-slate-600">
                  Deep campaign theater evaluation covering economy, flanks, and technology paths.
                </p>
                <button
                  type="button"
                  disabled={strategyBusy}
                  onClick={runStrategy}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {strategyBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Brain className="h-3.5 w-3.5" />
                  )}
                  Generate Theater War Plan
                </button>
                {strategyErr && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    {strategyErr}
                  </div>
                )}
                {strategyOut && (
                  <div className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-800">
                    {strategyOut}
                  </div>
                )}
              </div>
            )}

            {intelTab === 'search' && (
              <div className="space-y-2.5">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search unit counters or doctrines..."
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={searchBusy}
                    onClick={runSearch}
                    className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {searchBusy ? '...' : 'Match'}
                  </button>
                </div>
                {searchErr && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    {searchErr}
                  </div>
                )}
                <div className="space-y-1.5">
                  {searchResults.map(({ entry, score }) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{entry.title}</span>
                        <span className="font-mono-nums text-[10px] font-bold text-blue-600">
                          {Math.round(score * 100)}%
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600">{entry.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {intelTab === 'research' && (
              <div className="space-y-2.5">
                <textarea
                  rows={2}
                  value={researchQuery}
                  onChange={(e) => setResearchQuery(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  disabled={researchBusy}
                  onClick={runResearchBrief}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {researchBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Globe className="h-3.5 w-3.5" />
                  )}
                  Run Intelligence Brief
                </button>
                {researchErr && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    {researchErr}
                  </div>
                )}
                {researchOut && (
                  <div className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-800">
                    {researchOut}
                  </div>
                )}
              </div>
            )}

            {intelTab === 'recon' && (
              <div className="space-y-2.5">
                <textarea
                  rows={2}
                  value={geniePrompt}
                  onChange={(e) => setGeniePrompt(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  disabled={genieBusy}
                  onClick={runGenie}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {genieBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Radio className="h-3.5 w-3.5" />
                  )}
                  Launch 3D Field Recon
                </button>
                {genieInfo && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700 space-y-1.5">
                    {genieInfo.message && <p>{genieInfo.message}</p>}
                    {genieInfo.embedUrl && (
                      <iframe
                        src={genieInfo.embedUrl}
                        title="Field Recon Viewport"
                        className="h-44 w-full rounded-lg border border-slate-300"
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
