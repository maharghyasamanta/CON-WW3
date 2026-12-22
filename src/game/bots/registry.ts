import { FactionId } from '../types';
import { toCountryBot } from './aiCore';
import { kuldeepStrategy } from './kuldeep';
import { maharghyaStrategy } from './maharghya';
import { ALL_EXTRA_BOT_STRATEGIES } from './profiles';
import { standardStrategy } from './standard';
import { BotStrategy, BotStrategyId, CountryBot } from './types';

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
  maharghyaStrategy,
  EXTRA_MAP.legend_3,
  EXTRA_MAP.legend,
  EXTRA_MAP.legend_2,
  EXTRA_MAP.conquest_heuristic,
  EXTRA_MAP.starter_python_plus,
  EXTRA_MAP.starter_python,
  EXTRA_MAP.starter_cpp,
  kuldeepStrategy,
  EXTRA_MAP.apex_bot,
  EXTRA_MAP.omni_bot,
  EXTRA_MAP.killer_bot,
  EXTRA_MAP.killer_bot_2,
  EXTRA_MAP.uno_v3,
  EXTRA_MAP.uno_v4,
  standardStrategy,
];

export const COUNTRY_BOTS: Record<BotStrategyId, CountryBot> = Object.fromEntries(
  BOT_STRATEGY_LIST.map((s) => [s.id, toCountryBot(s)])
) as Record<BotStrategyId, CountryBot>;

export const DEFAULT_BOT_ASSIGNMENTS: Record<FactionId, BotStrategyId> = {
  india: 'maharghya',
  pakistan: 'legend_3',
  china: 'kuldeep',
  bangladesh: 'omni_bot',
  nepal: 'conquest_heuristic',
  bhutan: 'standard',
  sri_lanka: 'uno_v4',
  maldives: 'starter_python_plus',
  afghanistan: 'killer_bot_2',
  myanmar: 'apex_bot',
  russia: 'legend_2',
  kazakhstan: 'legend',
  mongolia: 'standard',
  uzbekistan: 'conquest_heuristic',
  turkmenistan: 'starter_cpp',
  kyrgyzstan: 'starter_python',
  tajikistan: 'starter_python_plus',
  iran: 'killer_bot',
  oman: 'uno_v3',
  uae: 'omni_bot',
  north_korea: 'killer_bot_2',
  south_korea: 'maharghya',
  japan: 'apex_bot',
  taiwan: 'uno_v4',
  laos: 'standard',
  vietnam: 'legend_3',
  thailand: 'legend',
  cambodia: 'conquest_heuristic',
  malaysia: 'uno_v3',
  brunei: 'starter_python_plus',
  philippines: 'omni_bot',
  indonesia: 'legend_2',
};

export function getBotStrategy(id?: BotStrategyId): BotStrategy {
  if (id && BOT_STRATEGIES[id]) return BOT_STRATEGIES[id];
  return standardStrategy;
}

export function getCountryBot(id?: BotStrategyId): CountryBot {
  if (id && COUNTRY_BOTS[id]) return COUNTRY_BOTS[id];
  return COUNTRY_BOTS.standard;
}
