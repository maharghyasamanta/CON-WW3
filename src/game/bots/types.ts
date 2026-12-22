import {
  AiLifecycleStage,
  BotStrategyId,
  BuildingType,
  DiplomaticStatus,
  FactionId,
  LoadoutId,
  MarketState,
  MilitaryDoctrine,
  MissileKind,
  ProvinceTerrain,
  Resources,
  SpyMission,
  SpyMissionType,
  StrategicFocusId,
  TechState,
  TradeableResourceKey,
  UnitType,
} from '../types';

export type { BotStrategyId };

export interface AiAction {
  kind:
    | 'recruit'
    | 'build'
    | 'move'
    | 'research'
    | 'missile'
    | 'officer'
    | 'assign_officer'
    | 'diplomacy'
    | 'tribute'
    | 'market_buy'
    | 'market_sell'
    | 'loadout'
    | 'spy_deploy';
  factionId: FactionId;
  provinceId?: string;
  unitType?: UnitType;
  buildingType?: BuildingType;
  unitId?: string;
  targetProvinceId?: string;
  techId?: string;
  missileKind?: MissileKind;
  officerId?: string;
  targetFactionId?: FactionId;
  diplomacyStatus?: DiplomaticStatus;
  marketResource?: TradeableResourceKey;
  marketAmount?: number;
  loadout?: LoadoutId;
  spyType?: SpyMissionType;
}

export interface PerceivedUnit {
  id: string;
  name: string;
  type: UnitType;
  owner: FactionId;
  provinceId: string;
  hp: number;
  maxHp: number;
  size: number;
  loadout: LoadoutId;
  toProvinceId: string | null;
  vetRank: number;
  aaCooldownSec?: number;
}

export interface PerceivedProvince {
  id: string;
  isSea: boolean;
  isCoastal: boolean;
  isCapital: boolean;
  terrain: ProvinceTerrain;
  riverCrossings: string[];
  vpValue: number;
  neighbors: string[];
  seaNeighbors: string[];
  isVisible: boolean;
  /** Exact if visible, last-known from bot memory if fogged, or null if never seen. */
  owner: FactionId | null;
  /** Exact only for own or currently visible provinces; null when fogged. */
  buildings: Record<BuildingType, number> | null;
  /** Exact only for own or currently visible provinces; null when fogged. */
  moralePct: number | null;
  /** Exact only for own provinces. */
  productionQueueLen: number | null;
  /** AA reload cooldown seconds if visible. */
  aaCooldownSec: number;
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

export type BotStance = 'conquer' | 'flank' | 'siege' | 'buildup' | 'defend' | 'blitz';

export interface BotCampaignPlan {
  stance: BotStance;
  targetFactionId: FactionId | null;
  targetProvinceId: string | null;
  stagingProvinceId: string | null;
  strategyNote: string;
  stalledHours: number;
  pivotCount: number;
  lastOwnedCount: number;
  updatedHour: number;
}

export interface BotMemory {
  lastSeenOwners: Record<string, FactionId>;
  enemySightings: Record<string, LastSeenEnemy>;
  lastOwnUnitCount: number;
  recentLosses: number;
  combatPressure: number;
  armyLatch: boolean;
  planStep: number;
  activePlan: BotCampaignPlan;
}

/**
 * Strictly Fog-of-War filtered view of the theater exposed to a bot.
 * Contains ZERO references to GameState, hidden units, rival resources, or BotMemory.
 */
export interface CountryView {
  factionId: FactionId;
  day: number;
  hour: number;
  hourIndex: number;
  doctrine: 'expansionist' | 'naval' | 'fortified';
  militaryDoctrine: MilitaryDoctrine;
  strategicFocus?: StrategicFocusId;
  aiStage: AiLifecycleStage;
  vpTarget: number;
  resources: Resources;
  market: MarketState;
  tech: TechState;
  diplomacy: Record<FactionId, DiplomaticStatus>;
  relations: Record<FactionId, number>;
  ownOfficerIds: string[];
  ownOfficers: Array<{ id: string; provinceId: string; level: number }>;
  ownSpies: SpyMission[];
  visibleProvinceIds: Set<string>;
  provinces: Record<string, PerceivedProvince>;
  ownUnits: PerceivedUnit[];
  visibleEnemyUnits: PerceivedUnit[];
  visibleAllyUnits: PerceivedUnit[];
}

/** Legacy alias pairing CountryView + BotMemory for strategy helper functions */
export interface CountryPerception extends CountryView {
  memory: BotMemory;
}

export interface CountryBot {
  id: BotStrategyId;
  name: string;
  sourceLabel: string;
  summary: string;
  decide(view: CountryView, memory: BotMemory, rng: () => number): AiAction[];
}

export interface BotStrategy {
  id: BotStrategyId;
  name: string;
  sourceLabel: string;
  summary: string;
  useCampaignPlanner?: boolean;
  pickResearch(perception: CountryPerception, rng: () => number): string | null;
  pickBuild(perception: CountryPerception, rng: () => number): { provinceId: string; buildingType: BuildingType } | null;
  pickRecruit(perception: CountryPerception, rng: () => number): { provinceId: string; unitType: UnitType } | null;
  pickMoves(perception: CountryPerception, rng: () => number): Array<{ unitId: string; targetProvinceId: string }>;
  pickMissile?(
    perception: CountryPerception,
    rng: () => number
  ): { fromProvinceId: string; targetProvinceId: string; kind: MissileKind } | null;
  pickOfficer?(
    perception: CountryPerception,
    rng: () => number
  ): { officerId: string; provinceId: string } | null;
  pickAssignOfficer?(
    perception: CountryPerception,
    rng: () => number
  ): { officerId: string; provinceId: string } | null;
  pickDiplomacy?(
    perception: CountryPerception,
    rng: () => number
  ): { targetFactionId: FactionId; status: DiplomaticStatus } | null;
  pickTribute?(
    perception: CountryPerception,
    rng: () => number
  ): { targetFactionId: FactionId } | null;
  pickMarketTrade?(
    perception: CountryPerception,
    rng: () => number
  ): { kind: 'market_buy' | 'market_sell'; resource: TradeableResourceKey; amount: number } | null;
  pickLoadout?(
    perception: CountryPerception,
    rng: () => number
  ): { unitId: string; loadout: LoadoutId } | null;
  pickSpy?(
    perception: CountryPerception,
    rng: () => number
  ): { provinceId: string; spyType: SpyMissionType } | null;
}
