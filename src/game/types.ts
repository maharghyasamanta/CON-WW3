export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type GameMode = 'campaign' | 'spectator';

export type FactionId = string;

export type BotStrategyId =
  | 'maharghya'
  | 'legend_3'
  | 'legend'
  | 'legend_2'
  | 'conquest_heuristic'
  | 'starter_python_plus'
  | 'starter_python'
  | 'starter_cpp'
  | 'kuldeep'
  | 'apex_bot'
  | 'omni_bot'
  | 'killer_bot'
  | 'killer_bot_2'
  | 'uno_v3'
  | 'uno_v4'
  | 'standard';

export type UnitType =
  | 'infantry'
  | 'tank'
  | 'artillery'
  | 'sam'
  | 'fighter'
  | 'bomber'
  | 'cruiser'
  | 'submarine';

export type Domain = 'land' | 'sea' | 'air';

export type BuildingType = 'industry' | 'airbase' | 'navalbase' | 'fort' | 'antiair' | 'silo';

export type MissileKind = 'conventional' | 'nuclear';

export type DiplomaticStatus = 'war' | 'peace' | 'pact' | 'coalition';

export type TechBranch = 'armor' | 'air' | 'naval' | 'defense';

export type AiDoctrine = 'expansionist' | 'naval' | 'fortified';

export type GameSpeed = 0 | 1 | 4 | 10;

export type ArenaId = 'standard_1x' | 'flashpoint_4x' | 'blitz_10x';

export interface ArenaDef {
  id: ArenaId;
  name: string;
  speed: 1 | 4 | 10;
  paceLabel: string;
  description: string;
}

export type OfficerBonusKind = 'attack' | 'defense' | 'naval' | 'air' | 'economy' | 'range';

export interface OfficerDef {
  id: string;
  name: string;
  callsign: string;
  bonusKind: OfficerBonusKind;
  bonusPerLevel: number; // e.g., 0.12 = +12% per level
  costFunds: number;
  costRare: number;
  description: string;
}

export interface OfficerInstance {
  id: string; // matches OfficerDef.id
  owner: FactionId;
  provinceId: string;
  level: number; // 1..5
  xp: number;
}

export interface Resources {
  funds: number;
  supplies: number;
  fuel: number;
  manpower: number;
  rare: number;
}

export interface FlagStyle {
  layout: 'horizontal' | 'vertical' | 'solid';
  bands: string[];
  emblem?: 'dot' | 'crescent' | 'diamond' | 'bar-left' | 'none';
  emblemColor?: string;
}

export interface FactionDef {
  id: FactionId;
  name: string;
  shortName: string;
  iso3?: string;
  color: string;
  territoryFill: string;
  borderColor: string;
  accentColor: string;
  flagCode: string;
  flagStyle?: FlagStyle;
  capitalId: string;
  doctrine?: AiDoctrine;
  defaultRival?: FactionId;
  initialForceTier?: 'major' | 'regional' | 'island';
  description: string;
}

export interface ProvinceDef {
  id: string;
  name: string;
  countryLabel: string;
  lat: number;
  lng: number;
  isSea: boolean;
  isCapital?: boolean;
  isCoastal?: boolean;
  vpValue: number;
  initialOwner: FactionId;
  baseIncome: Partial<Resources>;
  neighbors: string[];
  seaNeighbors?: string[];
  polygon: Array<[number, number]>; // [lat, lng] primary outer ring
  polygons?: Array<Array<[number, number]>>; // [lat, lng] full MultiPolygon outer rings
}

export interface ProvinceState {
  id: string;
  owner: FactionId;
  hp: number; // province morale 0..100 (scales income & stability)
  maxHp: number;
  buildings: Record<BuildingType, number>; // level 0..3
  captureProgress: number; // 0..100
  capturingBy: FactionId | null;
  underAttackTimer: number;
  productionQueue: ProductionItem[];
}

export interface ProductionItem {
  id: string;
  kind: 'unit' | 'building';
  unitType?: UnitType;
  buildingType?: BuildingType;
  remainingSec: number;
  totalSec: number;
}

export interface UnitDef {
  type: UnitType;
  name: string;
  shortName: string;
  domain: Domain;
  cost: Partial<Resources>;
  buildSec: number;
  maxHp: number;
  attack: number;
  defense: number;
  speed: number; // normalized map distance / sec
  range?: number; // 0/undefined = melee same province, 1 = bombard adjacent provinces
  antiAirPower?: number; // interception rating vs aircraft & missiles
  role: string;
  bonusVs: Partial<Record<UnitType, number>>; // multiplier bonus
  requiresBuilding?: { type: BuildingType; level: number };
  requiresTech?: string;
}

export interface UnitEntity {
  id: string;
  type: UnitType;
  owner: FactionId;
  provinceId: string;
  // Smooth world coords (lat/lng)
  lat: number;
  lng: number;
  heading: number; // radians
  hp: number;
  maxHp: number;
  path: string[]; // queue of destination province IDs
  moveProgress: number; // 0..1 along current edge
  fromProvinceId: string | null;
  toProvinceId: string | null;
  attackCooldown: number;
  hitFlash: number;
  vetRank: number; // 0..3
  kills: number;
  targetUnitId: string | null;
  smokeTimer: number;
}

export interface TechNode {
  id: string;
  name: string;
  branch: TechBranch;
  tier: 1 | 2;
  description: string;
  costFunds: number;
  costRare: number;
  researchSec: number;
  requires?: string;
  effects: {
    attackMult?: Record<string, number>;
    hpMult?: Record<string, number>;
    incomeMult?: number;
    speedMult?: number;
    fortBonus?: number;
    unlocksNuclear?: boolean;
  };
}

export interface TechState {
  unlocked: string[];
  activeId: string | null;
  remainingSec: number;
  totalSec: number;
}

export interface NationState {
  id: FactionId;
  resources: Resources;
  tech: TechState;
  relations: Record<FactionId, number>; // -100 to 100
  diplomacy: Record<FactionId, DiplomaticStatus>;
  aiTimer: number;
  botId?: BotStrategyId;
  missilesLaunched?: number;
  nukesLaunched?: number;
  unitsDestroyed: number;
  unitsLost: number;
  provincesCaptured: number;
}

export interface VisualEffect {
  id: string;
  kind: 'explosion' | 'smoke' | 'muzzle' | 'sonar' | 'capture' | 'shell' | 'missile' | 'nuke' | 'intercept';
  lat: number;
  lng: number;
  targetLat?: number;
  targetLng?: number;
  age: number;
  life: number;
  radius: number;
  color: string;
}

export interface GameEvent {
  id: string;
  day: number;
  hour: number;
  text: string;
  tone: 'info' | 'combat' | 'capture' | 'diplomacy' | 'tech' | 'alert';
  provinceId?: string;
}

export interface SpectatorResultRow {
  factionId: FactionId;
  factionName: string;
  botId: BotStrategyId;
  vp: number;
  provinces: number;
  units: number;
  destroyed: number;
  lost: number;
  techs: number;
  nukes: number;
}

export interface CampaignStats {
  outcome: 'victory' | 'defeat' | 'spectator_end';
  daysElapsed: number;
  victoryPoints: number;
  vpTarget: number;
  provincesHeld: number;
  unitsDestroyed: number;
  techsUnlocked: number;
  commanderName: string;
  factionName: string;
  winnerFactionId?: FactionId;
  winnerBotId?: BotStrategyId;
  spectatorStandings?: SpectatorResultRow[];
}

export interface GameState {
  saveVersion?: number;
  phase: GamePhase;
  gameMode: GameMode;
  commanderName: string;
  playerFaction: FactionId;
  simTimeSec: number; // total elapsed game seconds
  day: number;
  hour: number;
  speed: GameSpeed; // 0 = paused sim
  vpTarget: number;
  nations: Record<FactionId, NationState>;
  provinces: Record<string, ProvinceState>;
  units: UnitEntity[];
  officers: OfficerInstance[];
  effects: VisualEffect[];
  events: GameEvent[];
  selectedProvinceId: string | null;
  selectedUnitId: string | null;
  trauma: number; // camera shake trauma 0..1
  endSnapshot: CampaignStats | null;
  nextEntitySeq: number;
}

export interface GlobalRankingEntry {
  factionId: FactionId;
  vp: number;
  coalitionVp: number;
  provinces: number;
  units: number;
  destroyed: number;
  lost: number;
  techs: number;
  botId?: BotStrategyId;
  statusVsPlayer: DiplomaticStatus;
}

export interface IntelCorpusEntry {
  id: string;
  kind: 'unit' | 'province' | 'tech' | 'doctrine';
  title: string;
  subtitle: string;
  text: string;
  refId: string;
}
