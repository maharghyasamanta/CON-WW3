export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type GameMode = 'campaign' | 'spectator';

export type MapArtStyle = 'road' | 'tactical';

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
  | 'mechanized'
  | 'naval_infantry'
  | 'special_forces'
  | 'recon'
  | 'tank_destroyer'
  | 'tank'
  | 'towed_artillery'
  | 'artillery'
  | 'mobile_aa'
  | 'sam'
  | 'radar'
  | 'theater_defense'
  | 'gunship'
  | 'attack_heli'
  | 'fighter'
  | 'strike_fighter'
  | 'uav'
  | 'bomber'
  | 'awacs'
  | 'stealth_fighter'
  | 'corvette'
  | 'frigate'
  | 'destroyer'
  | 'cruiser'
  | 'carrier'
  | 'submarine'
  | 'ssbn';

export type Domain = 'land' | 'sea' | 'air';

export type ResourceKey =
  | 'supplies'
  | 'components'
  | 'fuel'
  | 'electronics'
  | 'rare'
  | 'manpower'
  | 'money';

export type TradeableResourceKey = 'supplies' | 'components' | 'fuel' | 'electronics' | 'rare';

export type BuildingType =
  | 'industry'
  | 'local_industry'
  | 'recruiting'
  | 'army_base'
  | 'airbase'
  | 'navalbase'
  | 'hospital'
  | 'fort'
  | 'antiair'
  | 'silo';

export type MissileKind = 'conventional' | 'ballistic' | 'cruise' | 'chemical' | 'nuclear' | 'icbm';

export type LoadoutId =
  | 'standard'
  | 'medical_care'
  | 'engineering_teams'
  | 'crew_training'
  | 'heavy_loadouts';

export type DiplomaticStatus = 'war' | 'peace' | 'pact' | 'coalition';

export type TechBranch =
  | 'infantry'
  | 'armored'
  | 'support'
  | 'helicopters'
  | 'fighters'
  | 'heavies'
  | 'navy'
  | 'submarines'
  | 'missiles'
  | 'elite'
  | 'loadouts';

export type AiDoctrine = 'expansionist' | 'naval' | 'fortified';

export type MilitaryDoctrine = 'western' | 'european' | 'eastern';

export type ProvinceTerrain = 'plains' | 'urban' | 'forest' | 'mountain' | 'desert';

export type SpyMissionType = 'intelligence' | 'corruption' | 'sabotage' | 'counter_ops';

export type StrategicFocusId =
  | 'tank_spearhead'
  | 'anti_tank_defense'
  | 'rocket_and_sam'
  | 'fighters'
  | 'helicopter_assault'
  | 'mixed_fleet'
  | 'heavy_fleet'
  | 'submarines';

export type AiLifecycleStage =
  | 'open'
  | 'grow_economy'
  | 'mass_core'
  | 'invade'
  | 'replace_losses'
  | 'upgrade';

export interface SpyMission {
  id: string;
  owner: FactionId;
  targetFactionId: FactionId;
  provinceId: string;
  type: SpyMissionType;
  active: boolean;
  startedDay: number;
  upkeepMoneyPerHour: number;
  lastReport?: string;
}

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
  bonusPerLevel: number;
  costMoney: number;
  costRare: number;
  description: string;
}

export interface OfficerInstance {
  id: string;
  owner: FactionId;
  provinceId: string;
  level: number;
  xp: number;
}

export interface Resources {
  supplies: number;
  components: number;
  fuel: number;
  electronics: number;
  rare: number;
  manpower: number;
  money: number;
}

export interface MarketState {
  prices: Record<TradeableResourceKey, number>;
  volumeWindow: Record<TradeableResourceKey, number>;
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
  militaryDoctrine?: MilitaryDoctrine;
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
  terrain?: ProvinceTerrain;
  riverCrossings?: string[];
  vpValue: number;
  population?: number;
  resourceSpecialty?: TradeableResourceKey;
  initialOwner: FactionId;
  baseIncome: Partial<Resources>;
  neighbors: string[];
  seaNeighbors?: string[];
  polygon: Array<[number, number]>;
  polygons?: Array<Array<[number, number]>>;
}

export interface ProvinceState {
  id: string;
  owner: FactionId;
  hp: number; // province morale 0..100 (scales income & insurgency risk < 34%)
  maxHp: number;
  buildings: Record<BuildingType, number>; // level 0..5
  captureProgress: number; // 0..100
  capturingBy: FactionId | null;
  underAttackTimer: number;
  rallyProvinceId: string | null;
  productionQueue: ProductionItem[];
  aaCooldownSec?: number;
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
  speed: number;
  range?: number;
  visionRange?: number; // extra hops beyond adjacent (e.g. Radar / AWACS / UAV)
  antiAirPower?: number;
  stealth?: boolean;
  role: string;
  bonusVs: Partial<Record<UnitType, number>>;
  requiresBuilding?: { type: BuildingType; level: number };
  requiresTech?: string;
}

export interface UnitEntity {
  id: string;
  name: string;
  type: UnitType;
  owner: FactionId;
  provinceId: string;
  lat: number;
  lng: number;
  heading: number;
  hp: number;
  maxHp: number;
  size: number; // regiment/element count inside this named army (1..N)
  loadout: LoadoutId;
  boostActive: boolean;
  path: string[];
  moveProgress: number;
  fromProvinceId: string | null;
  toProvinceId: string | null;
  attackCooldown: number;
  aaCooldownSec?: number;
  hitFlash: number;
  vetRank: number;
  kills: number;
  targetUnitId: string | null;
  smokeTimer: number;
}

export interface TechEffects {
  attackMult?: Record<string, number>;
  hpMult?: Record<string, number>;
  incomeMult?: number;
  speedMult?: number;
  fortBonus?: number;
  visionBonus?: number;
  unlocksUnit?: UnitType;
  unlocksMissile?: MissileKind;
  unlocksLoadout?: LoadoutId;
  unlocksNuclear?: boolean;
  unlocksOfficerId?: string;
  officerLevelBonus?: number;
}

export interface TechNode {
  id: string;
  name: string;
  branch: TechBranch;
  lineId: string; // track / unit family inside branch tab
  lineName: string;
  unlockDay: number; // minimum game day required (1..7)
  tier: number;
  maxLevel?: number;
  levelDaySchedule?: number[];
  levelStepAtk?: number;
  levelStepHp?: number;
  isOfficerTrack?: boolean;
  description: string;
  cost: Partial<Resources>;
  researchSec: number;
  requires: string[]; // prerequisite tech IDs (connected by arrows)
  unlocksLabel: string;
  effects: TechEffects;
}

export interface ActiveTechSlot {
  techId: string;
  targetLevel?: number;
  remainingSec: number;
  totalSec: number;
}

export interface TechState {
  unlocked: string[];
  levels?: Record<string, number>;
  activeSlots: ActiveTechSlot[]; // max 2 concurrent slots
}

export interface NationState {
  id: FactionId;
  resources: Resources;
  tech: TechState;
  relations: Record<FactionId, number>;
  diplomacy: Record<FactionId, DiplomaticStatus>;
  aiTimer: number;
  botId?: BotStrategyId;
  militaryDoctrine?: MilitaryDoctrine;
  strategicFocus?: StrategicFocusId;
  aiStage?: AiLifecycleStage;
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
  rngSeed: number;
  rngState: number;
  simTimeSec: number;
  /** Remaining seconds in the opening 1-minute Team-Up Truce (no war/combat/captures while > 0). */
  peaceTimerSec?: number;
  day: number;
  hour: number;
  speed: GameSpeed;
  vpTarget: number;
  market: MarketState;
  nations: Record<FactionId, NationState>;
  provinces: Record<string, ProvinceState>;
  units: UnitEntity[];
  officers: OfficerInstance[];
  spies?: SpyMission[];
  effects: VisualEffect[];
  events: GameEvent[];
  selectedProvinceId: string | null;
  selectedUnitId: string | null;
  trauma: number;
  endSnapshot: CampaignStats | null;
  nextEntitySeq: number;
  nextArmySeq: number;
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
