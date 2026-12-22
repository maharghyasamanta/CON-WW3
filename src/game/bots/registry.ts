import { FactionId } from '../types';
import { kuldeepStrategy } from './kuldeep';
import { maharghyaStrategy } from './maharghya';
import { standardStrategy } from './standard';
import { BotStrategy, BotStrategyId } from './types';

export const BOT_STRATEGIES: Record<BotStrategyId, BotStrategy> = {
  standard: standardStrategy,
  maharghya: maharghyaStrategy,
  kuldeep: kuldeepStrategy,
};

export const BOT_STRATEGY_LIST: BotStrategy[] = [
  maharghyaStrategy,
  kuldeepStrategy,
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
