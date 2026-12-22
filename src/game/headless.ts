import { DEFAULT_BOT_ASSIGNMENTS, getCountryBot, resetBotMemories } from './ai';
import { createInitialGameState, stepSimulation } from './engine';
import { PLAYABLE_FACTIONS, SECONDS_PER_GAME_HOUR } from './mapData';
import { getSpectatorStandings, getVictoryPoints } from './rules';
import { BotStrategyId, FactionId, GameState, SpectatorResultRow } from './types';

export interface HeadlessMatchOptions {
  botAssignments?: Partial<Record<FactionId, BotStrategyId>>;
  seed?: number;
  maxDays?: number;
  swapPositions?: number;
  vpTarget?: number;
  subStepsPerHour?: number;
}

export interface HeadlessMatchResult {
  seed: number;
  swapPositions: number;
  daysElapsed: number;
  winnerFactionId: FactionId;
  winnerBotId: BotStrategyId;
  standings: SpectatorResultRow[];
  botErrors: number;
  stalled: boolean;
}

export interface BotTournamentStats {
  botId: BotStrategyId;
  matchesPlayed: number;
  wins: number;
  winRate: number;
  avgVp: number;
  errors: number;
  stalls: number;
}

/**
 * Rotates all country province ownership & stationed unit ownership across PLAYABLE_FACTIONS
 * so bots are fairly evaluated across swapped starting geographies.
 */
export function rotateStartingPositions(state: GameState, offset: number): void {
  const n = PLAYABLE_FACTIONS.length;
  const shift = ((offset % n) + n) % n;
  if (shift === 0) return;

  const mapOwner = (owner: FactionId): FactionId => {
    const idx = PLAYABLE_FACTIONS.indexOf(owner);
    if (idx === -1) return owner;
    return PLAYABLE_FACTIONS[(idx + shift) % n];
  };

  for (const prov of Object.values(state.provinces)) {
    if (prov.owner !== 'neutral') {
      prov.owner = mapOwner(prov.owner);
    }
  }
  for (const unit of state.units) {
    if (unit.owner !== 'neutral') {
      unit.owner = mapOwner(unit.owner);
    }
  }
}

export function runHeadlessMatch(options: HeadlessMatchOptions = {}): HeadlessMatchResult {
  const seed = options.seed ?? 20260401;
  const maxDays = options.maxDays ?? 14;
  const swapPositions = options.swapPositions ?? 0;
  const subStepsPerHour = Math.max(1, options.subStepsPerHour ?? 4);

  const assignments: Partial<Record<FactionId, BotStrategyId>> = {
    ...DEFAULT_BOT_ASSIGNMENTS,
    ...options.botAssignments,
  };

  const state = createInitialGameState('india', 'Headless', 10, {
    gameMode: 'spectator',
    seed,
    botAssignments: assignments,
  });

  if (options.vpTarget && options.vpTarget > 0) {
    state.vpTarget = options.vpTarget;
  }

  rotateStartingPositions(state, swapPositions);
  state.phase = 'playing';

  // Measure bot errors cleanly via console.error interception scoped to this synchronous match
  let botErrors = 0;
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const first = String(args[0] ?? '');
    if (first.includes('[Bot Error Isolation]')) {
      botErrors += 1;
    } else {
      origConsoleError(...args);
    }
  };

  const totalHoursToRun = maxDays * 24;
  const simStepSec = SECONDS_PER_GAME_HOUR / subStepsPerHour;
  const rawDtPerStep = simStepSec / Math.max(1, state.speed);

  let stepsTaken = 0;
  const maxSteps = totalHoursToRun * subStepsPerHour + subStepsPerHour;
  let lastProgressHour = 0;
  let prevTotalDestroyed = 0;

  try {
    while (state.phase === 'playing' && state.day <= maxDays && stepsTaken < maxSteps) {
      stepSimulation(state, rawDtPerStep, { stepCapSec: rawDtPerStep + 1 });
      stepsTaken += 1;

      const curHour = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);
      if (curHour > lastProgressHour) {
        lastProgressHour = curHour;
        const totalDestroyed = Object.values(state.nations).reduce((s, nat) => s + nat.unitsDestroyed, 0);
        if (totalDestroyed > prevTotalDestroyed) {
          prevTotalDestroyed = totalDestroyed;
        }
      }
    }
  } finally {
    console.error = origConsoleError;
    resetBotMemories(state);
  }

  const standings = getSpectatorStandings(state);
  const top = standings[0];
  const winnerFactionId = state.endSnapshot?.winnerFactionId ?? top?.factionId ?? 'india';
  const winnerBotId =
    state.endSnapshot?.winnerBotId ??
    state.nations[winnerFactionId]?.botId ??
    getCountryBot(assignments[winnerFactionId]).id;

  const stalled = !Number.isFinite(state.simTimeSec) || stepsTaken === 0;

  return {
    seed,
    swapPositions,
    daysElapsed: state.day,
    winnerFactionId,
    winnerBotId,
    standings,
    botErrors,
    stalled,
  };
}

export function runBotTournament(options: {
  bots: BotStrategyId[];
  matchesPerBot: number;
  baseSeed?: number;
  maxDays?: number;
  vpTarget?: number;
}): {
  totalMatches: number;
  totalErrors: number;
  totalStalls: number;
  results: BotTournamentStats[];
} {
  const { bots, matchesPerBot, baseSeed = 1000, maxDays = 8, vpTarget = 140 } = options;
  const statsMap = new Map<BotStrategyId, { matches: number; wins: number; vpSum: number; errors: number; stalls: number }>();
  for (const b of bots) {
    statsMap.set(b, { matches: 0, wins: 0, vpSum: 0, errors: 0, stalls: 0 });
  }

  let totalMatches = 0;
  let totalErrors = 0;
  let totalStalls = 0;

  const totalSlots = PLAYABLE_FACTIONS.length;
  for (let bIdx = 0; bIdx < bots.length; bIdx++) {
    const focusBot = bots[bIdx];
    for (let m = 0; m < matchesPerBot; m++) {
      const botAssignments: Partial<Record<FactionId, BotStrategyId>> = {};
      for (let fIdx = 0; fIdx < totalSlots; fIdx++) {
        const fid = PLAYABLE_FACTIONS[fIdx];
        // Focus bot takes one slot (rotated every match across all countries), rivals cycle remaining bots
        if (fIdx === m % totalSlots) {
          botAssignments[fid] = focusBot;
        } else {
          const rivalBot = bots[(bIdx + fIdx + m) % bots.length];
          botAssignments[fid] = rivalBot;
        }
      }

      const res = runHeadlessMatch({
        botAssignments,
        seed: baseSeed + bIdx * 1000 + m,
        swapPositions: m % totalSlots,
        maxDays,
        vpTarget,
        subStepsPerHour: 2,
      });

      totalMatches += 1;
      totalErrors += res.botErrors;
      if (res.stalled) totalStalls += 1;

      const row = statsMap.get(focusBot)!;
      row.matches += 1;
      const focusFaction = PLAYABLE_FACTIONS[m % totalSlots];
      const standing = res.standings.find((s) => s.factionId === focusFaction);
      row.vpSum += standing?.vp ?? getVictoryPoints({} as GameState, focusFaction);
      if (res.winnerFactionId === focusFaction || res.winnerBotId === focusBot) {
        row.wins += 1;
      }
      row.errors += res.botErrors;
      if (res.stalled) row.stalls += 1;
    }
  }

  const results: BotTournamentStats[] = bots.map((botId) => {
    const s = statsMap.get(botId)!;
    return {
      botId,
      matchesPlayed: s.matches,
      wins: s.wins,
      winRate: s.matches > 0 ? Math.round((s.wins / s.matches) * 1000) / 10 : 0,
      avgVp: s.matches > 0 ? Math.round((s.vpSum / s.matches) * 10) / 10 : 0,
      errors: s.errors,
      stalls: s.stalls,
    };
  });

  return { totalMatches, totalErrors, totalStalls, results };
}
