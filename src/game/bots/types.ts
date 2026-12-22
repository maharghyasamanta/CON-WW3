import { BuildingType, DiplomaticStatus, FactionId, Resources, TechState, UnitType } from '../types';

export type BotStrategyId = 'standard' | 'maharghya' | 'kuldeep';

export interface AiAction {
  kind: 'recruit' | 'build' | 'move' | 'research';
  factionId: FactionId;
  provinceId?: string;
  unitType?: UnitType;
  buildingType?: BuildingType;
  unitId?: string;
  targetProvinceId?: string;
  techId?: string;
}

export interface PerceivedUnit {
  id: string;
  type: UnitType;
  owner: FactionId;
  provinceId: string;
  hp: number;
  maxHp: number;
  toProvinceId: string | null;
  vetRank: number;
}

export interface PerceivedProvince {
  id: string;
  isSea: boolean;
  isCoastal: boolean;
  isCapital: boolean;
  vpValue: number;
  neighbors: string[];
  seaNeighbors: string[];
  isVisible: boolean;
  /** Exact if visible, last-known from bot memory if fogged, or null if never seen. */
  owner: FactionId | null;
  /** Exact only for own or currently visible provinces; null when fogged. */
  buildings: Record<BuildingType, number> | null;
  /** Exact only for own provinces. */
  productionQueueLen: number | null;
  /** True only for own/visible provinces currently under attack. */
  underAttack: boolean;
}

export interface LastSeenEnemy {
  unitId: string;
  type: UnitType;
  owner: FactionId;
  provinceId: string;
  hp: number;
  maxHp: number;
  hourSeen: number;
}

export interface BotMemory {
  lastSeenOwners: Record<string, FactionId>;
  enemySightings: Record<string, LastSeenEnemy>;
  lastOwnUnitCount: number;
  recentLosses: number;
  combatPressure: number;
  armyLatch: boolean;
  planStep: number;
}

export interface CountryPerception {
  factionId: FactionId;
  day: number;
  hour: number;
  hourIndex: number;
  doctrine: 'expansionist' | 'naval' | 'fortified';
  vpTarget: number;
  resources: Resources;
  tech: TechState;
  diplomacy: Record<FactionId, DiplomaticStatus>;
  relations: Record<FactionId, number>;
  visibleProvinceIds: Set<string>;
  provinces: Record<string, PerceivedProvince>;
  ownUnits: PerceivedUnit[];
  /** ONLY hostile or non-friendly units located inside visibleProvinceIds. */
  visibleEnemyUnits: PerceivedUnit[];
  /** Friendly/coalition allied units currently visible. */
  visibleAllyUnits: PerceivedUnit[];
  memory: BotMemory;
}

export interface BotStrategy {
  id: BotStrategyId;
  name: string;
  sourceLabel: string;
  summary: string;
  pickResearch(perception: CountryPerception, rng: () => number): string | null;
  pickBuild(perception: CountryPerception, rng: () => number): { provinceId: string; buildingType: BuildingType } | null;
  pickRecruit(perception: CountryPerception, rng: () => number): { provinceId: string; unitType: UnitType } | null;
  pickMoves(perception: CountryPerception, rng: () => number): Array<{ unitId: string; targetProvinceId: string }>;
}
