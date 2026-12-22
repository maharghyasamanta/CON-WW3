import { NEUTRAL_FACTION_ID } from './mapData';
import { FactionId, GameState } from './types';
import {
  ALL_STRATEGIC_FOCUSES,
  STRATEGIC_FOCUS_DEFS,
  buildView,
  computeVisibleProvinces,
  createEmptyBotMemory,
  determineAiStage,
  selectStrategicFocus,
} from './bots/aiCore';
import {
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  COUNTRY_BOTS,
  DEFAULT_BOT_ASSIGNMENTS,
  getBotStrategy,
  getCountryBot,
} from './bots/registry';
import {
  AiAction,
  BotCampaignPlan,
  BotMemory,
  BotStrategyId,
  CountryBot,
  CountryPerception,
  CountryView,
} from './bots/types';

export {
  ALL_STRATEGIC_FOCUSES,
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  COUNTRY_BOTS,
  DEFAULT_BOT_ASSIGNMENTS,
  STRATEGIC_FOCUS_DEFS,
  buildView,
  computeVisibleProvinces,
  createEmptyBotMemory,
  determineAiStage,
  getBotStrategy,
  getCountryBot,
  selectStrategicFocus,
};
export type {
  AiAction,
  BotCampaignPlan,
  BotMemory,
  BotStrategyId,
  CountryBot,
  CountryPerception,
  CountryView,
};

// Keep backwards alias for any caller referencing buildCountryPerception
export function buildCountryPerception(
  state: GameState,
  factionId: FactionId,
  memory: BotMemory = createEmptyBotMemory()
): CountryPerception {
  return { ...buildView(state, factionId, memory), memory };
}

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
 * Runs the assigned CountryBot.decide(view, memory, rng) strictly through a
 * fog-safe CountryView snapshot — never passing GameState to any bot.
 */
export function computeAiActions(
  state: GameState,
  factionId: FactionId,
  rng: () => number = Math.random,
  overrideBot?: BotStrategyId | CountryBot,
  overrideMemory?: BotMemory
): AiAction[] {
  const nation = state.nations[factionId];
  if (
    !nation ||
    factionId === NEUTRAL_FACTION_ID ||
    (factionId === state.playerFaction && state.gameMode !== 'spectator')
  ) {
    return [];
  }

  const bot: CountryBot =
    typeof overrideBot === 'object' && overrideBot !== null
      ? overrideBot
      : getCountryBot(
          (typeof overrideBot === 'string' ? overrideBot : nation.botId) ??
            DEFAULT_BOT_ASSIGNMENTS[factionId] ??
            'standard'
        );

  const memory = overrideMemory ?? getOrCreateBotMemory(state, factionId);
  const view = buildView(state, factionId, memory);
  nation.strategicFocus = view.strategicFocus ?? selectStrategicFocus(view, bot.id);
  nation.aiStage = view.aiStage;

  return bot.decide(view, memory, rng);
}
