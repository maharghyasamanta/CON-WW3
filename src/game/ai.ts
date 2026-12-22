import { NEUTRAL_FACTION_ID } from './mapData';
import { FactionId, GameState } from './types';
import {
  buildCountryPerception,
  computeVisibleProvinces,
  createEmptyBotMemory,
  executeStrategy,
} from './bots/aiCore';
import {
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  DEFAULT_BOT_ASSIGNMENTS,
  getBotStrategy,
} from './bots/registry';
import { AiAction, BotCampaignPlan, BotMemory, BotStrategyId, CountryPerception } from './bots/types';

export {
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  DEFAULT_BOT_ASSIGNMENTS,
  buildCountryPerception,
  computeVisibleProvinces,
  createEmptyBotMemory,
  getBotStrategy,
};
export type { AiAction, BotCampaignPlan, BotMemory, BotStrategyId, CountryPerception };

// Per-game-state fog-safe memory cache so bots retain sighting history & armyLatch across game hours
// without polluting legacy localStorage save format prior to Stage 9 migration.
const memoryCache = new WeakMap<GameState, Record<FactionId, BotMemory>>();

export function getOrCreateBotMemory(state: GameState, factionId: FactionId): BotMemory {
  let byFaction = memoryCache.get(state);
  if (!byFaction) {
    byFaction = {};
    memoryCache.set(state, byFaction);
  }
  if (!byFaction[factionId]) {
    byFaction[factionId] = createEmptyBotMemory();
  }
  return byFaction[factionId];
}

export function getBotCampaignPlan(state: GameState, factionId: FactionId): BotCampaignPlan | null {
  const byFaction = memoryCache.get(state);
  return byFaction?.[factionId]?.activePlan ?? null;
}

export function resetBotMemories(state: GameState): void {
  memoryCache.delete(state);
}

/**
 * Runs the assigned strategy module (MAHARGHYA, KULDEEP, or Standard) strictly through a
 * fog-safe CountryPerception snapshot — never reading hidden enemy state.
 */
export function computeAiActions(
  state: GameState,
  factionId: FactionId,
  rng: () => number = Math.random,
  overrideStrategyId?: BotStrategyId,
  overrideMemory?: BotMemory
): AiAction[] {
  const nation = state.nations[factionId];
  if (!nation || factionId === NEUTRAL_FACTION_ID || (factionId === state.playerFaction && state.gameMode !== 'spectator')) {
    return [];
  }

  const strategyId = overrideStrategyId ?? nation.botId ?? DEFAULT_BOT_ASSIGNMENTS[factionId] ?? 'standard';
  const strategy = getBotStrategy(strategyId);
  const memory = overrideMemory ?? getOrCreateBotMemory(state, factionId);
  const perception = buildCountryPerception(state, factionId, memory);

  return executeStrategy(perception, strategy, rng);
}
