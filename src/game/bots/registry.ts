import { FactionId } from '../types';
import { kuldeepStrategy } from './kuldeep';
import { maharghyaStrategy } from './maharghya';
import { ALL_EXTRA_BOT_STRATEGIES } from './profiles';
import { standardStrategy } from './standard';
import { BotStrategy, BotStrategyId } from './types';

const EXTRA_MAP = Object.fromEntries(
  ALL_EXTRA_BOT_STRATEGIES.map((s) => [s.id, s])
) as Record<Exclude<BotStrategyId, 'standard' | 'maharghya' | 'kuldeep'>, BotStrategy>;

export const BOT_STRATEGIES: Record<BotStrategyId, BotStrategy> = {
  maharghya: maharghyaStrategy,
  legend_3: EXTRA_MAP.legend_3,
  legend: EXTRA_MAP.legend,
  legend_2: EXTRA_MAP.legend_2,
  conquest_heuristic: EXTRA_MAP.conquest_heuristic,
  starter_python_plus: EXTRA_MAP.starter_python_plus,
  starter_python: EXTRA_MAP.starter_python,
  starter_cpp: EXTRA_MAP.starter_cpp,
  kuldeep: kuldeepStrategy,
  apex_bot: EXTRA_MAP.apex_bot,
  omni_bot: EXTRA_MAP.omni_bot,
  killer_bot: EXTRA_MAP.killer_bot,
  killer_bot_2: EXTRA_MAP.killer_bot_2,
  uno_v3: EXTRA_MAP.uno_v3,
  uno_v4: EXTRA_MAP.uno_v4,
  standard: standardStrategy,
};

export const BOT_STRATEGY_LIST: BotStrategy[] = [
  // MAHARGHYA suite (8)
  maharghyaStrategy,
  EXTRA_MAP.legend_3,
  EXTRA_MAP.legend,
  EXTRA_MAP.legend_2,
  EXTRA_MAP.conquest_heuristic,
  EXTRA_MAP.starter_python_plus,
  EXTRA_MAP.starter_python,
  EXTRA_MAP.starter_cpp,
  // KULDEEP suite (7)
  kuldeepStrategy,
  EXTRA_MAP.apex_bot,
  EXTRA_MAP.omni_bot,
  EXTRA_MAP.killer_bot,
  EXTRA_MAP.killer_bot_2,
  EXTRA_MAP.uno_v3,
  EXTRA_MAP.uno_v4,
  // Built-in (1)
  standardStrategy,
];

// Default bot assignments for AI countries (Stage 6 adds a full per-country UI bot picker).
export const DEFAULT_BOT_ASSIGNMENTS: Record<FactionId, BotStrategyId> = {
  india: 'maharghya',
  pakistan: 'maharghya',
  china: 'kuldeep',
  bangladesh: 'standard',
  nepal: 'standard',
  bhutan: 'standard',
  sri_lanka: 'kuldeep',
  maldives: 'standard',
  afghanistan: 'maharghya',
  myanmar: 'kuldeep',
};

export function getBotStrategy(id?: BotStrategyId): BotStrategy {
  if (id && BOT_STRATEGIES[id]) return BOT_STRATEGIES[id];
  return standardStrategy;
}
