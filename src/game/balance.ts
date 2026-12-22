import {
  ArenaDef,
  ArenaId,
  BuildingType,
  LoadoutId,
  MarketState,
  MilitaryDoctrine,
  MissileKind,
  NationState,
  ProvinceTerrain,
  ResourceKey,
  Resources,
  SpyMissionType,
  TechBranch,
  TechNode,
  TradeableResourceKey,
  UnitDef,
  UnitType,
} from './types';

// ============================================================================
// SINGLE CENTRAL BALANCE CONFIGURATION (Stage 2–6)
// ============================================================================

// At 1x speed: 150 real sec per game hour => 3600 real sec (1 real hour) per 24-hour game day.
export const SECONDS_PER_GAME_HOUR = 150;

// Opening 60 seconds (1 minute at 1x speed): no war declarations, combat, or captures — team-up time.
export const TEAM_UP_DURATION_SEC = 60;

export const DEFAULT_ARENA_ID: ArenaId = 'standard_1x';

export const ARENA_LIST: ArenaDef[] = [
  {
    id: 'standard_1x',
    name: 'Standard 1x',
    speed: 1,
    paceLabel: '1 day / 1h',
    description: 'Real-time South & East Asia campaign. 1 game day equals 1 real hour.',
  },
  {
    id: 'flashpoint_4x',
    name: 'Flashpoint 4x',
    speed: 4,
    paceLabel: '1 day / 15m',
    description: 'Accelerated regional theater. 1 game day equals 15 real minutes.',
  },
  {
    id: 'blitz_10x',
    name: 'Blitz 10x',
    speed: 10,
    paceLabel: '1 day / 6m',
    description: 'High-tempo arena match. 1 game day equals 6 real minutes.',
  },
];

export const MAX_RESEARCH_SLOTS = 2;
export const INSURGENCY_MORALE_THRESHOLD = 34; // Per rules: cities < 34% morale risk insurgency
export const WAR_CRIME_MORALE_PENALTY: Record<MissileKind, number> = {
  conventional: 0,
  ballistic: 0,
  cruise: 0,
  chemical: 8,
  nuclear: 12,
  icbm: 14,
};

export const RESOURCE_KEYS: ResourceKey[] = [
  'supplies',
  'components',
  'fuel',
  'electronics',
  'rare',
  'manpower',
  'money',
];

export const TRADEABLE_RESOURCES: TradeableResourceKey[] = [
  'supplies',
  'components',
  'fuel',
  'electronics',
  'rare',
];

export const RESOURCE_META: Record<
  ResourceKey,
  { label: string; short: string; color: string; bg: string }
> = {
  supplies: { label: 'Supplies', short: 'SUP', color: '#15803d', bg: '#dcfce7' },
  components: { label: 'Components', short: 'CMP', color: '#334155', bg: '#e2e8f0' },
  fuel: { label: 'Fuel', short: 'FUEL', color: '#b91c1c', bg: '#fee2e2' },
  electronics: { label: 'Electronics', short: 'ELEC', color: '#047857', bg: '#d1fae5' },
  rare: { label: 'Rare Materials', short: 'RARE', color: '#b45309', bg: '#fef3c7' },
  manpower: { label: 'Manpower', short: 'MAN', color: '#1d4ed8', bg: '#dbeafe' },
  money: { label: 'Money', short: 'MON', color: '#0f766e', bg: '#ccfbf1' },
};

export const MARKET_BASE_PRICES: Record<TradeableResourceKey, number> = {
  supplies: 2.2,
  components: 3.1,
  fuel: 2.6,
  electronics: 4.0,
  rare: 4.8,
};

export const MARKET_LOT_SIZE = 50;
export const MARKET_SPREAD = 0.12; // 12% bid/ask transaction spread

export function createInitialMarket(): MarketState {
  return {
    prices: { ...MARKET_BASE_PRICES },
    volumeWindow: {
      supplies: 0,
      components: 0,
      fuel: 0,
      electronics: 0,
      rare: 0,
    },
  };
}

export function emptyResources(): Resources {
  return {
    supplies: 0,
    components: 0,
    fuel: 0,
    electronics: 0,
    rare: 0,
    manpower: 0,
    money: 0,
  };
}

export interface BuildingBalanceDef {
  name: string;
  short: string;
  maxLevel: number;
  baseCostMoney: number;
  baseCostSupplies: number;
  baseCostComponents: number;
  buildSec: number;
  summary: string;
}

export const BUILDING_DEFS: Record<BuildingType, BuildingBalanceDef> = {
  industry: {
    name: 'Arms Industry',
    short: 'Industry',
    maxLevel: 5,
    baseCostMoney: 260,
    baseCostSupplies: 140,
    baseCostComponents: 90,
    buildSec: 12,
    summary: '+32% province resource, electronics & component output per level.',
  },
  local_industry: {
    name: 'Local Industry',
    short: 'Local Ind.',
    maxLevel: 3,
    baseCostMoney: 175,
    baseCostSupplies: 95,
    baseCostComponents: 55,
    buildSec: 9,
    summary: '+18% province economic & specialty material extraction per level.',
  },
  recruiting: {
    name: 'Recruiting Office',
    short: 'Recruit Off.',
    maxLevel: 5,
    baseCostMoney: 190,
    baseCostSupplies: 110,
    baseCostComponents: 40,
    buildSec: 10,
    summary: '+25% local manpower generation & mobilizes Infantry / Recon / Loadouts.',
  },
  army_base: {
    name: 'Army Base',
    short: 'Army Base',
    maxLevel: 5,
    baseCostMoney: 250,
    baseCostSupplies: 130,
    baseCostComponents: 110,
    buildSec: 12,
    summary: 'Unlocks mechanized armor, artillery, SAMs & theater defense systems.',
  },
  airbase: {
    name: 'Air Base / Airport',
    short: 'Airfield',
    maxLevel: 5,
    baseCostMoney: 290,
    baseCostSupplies: 140,
    baseCostComponents: 140,
    buildSec: 14,
    summary: 'Deploys air wings & airlifts land troops to/from islands and airfields (+6° range/lvl).',
  },
  navalbase: {
    name: 'Naval Base',
    short: 'Naval Port',
    maxLevel: 5,
    baseCostMoney: 300,
    baseCostSupplies: 150,
    baseCostComponents: 160,
    buildSec: 15,
    summary: 'Constructs corvettes, frigates, destroyers, cruisers, carriers & submarines.',
  },
  hospital: {
    name: 'Military Hospital',
    short: 'Hospital',
    maxLevel: 5,
    baseCostMoney: 220,
    baseCostSupplies: 120,
    baseCostComponents: 75,
    buildSec: 11,
    summary: '+6 HP/day friendly unit recovery per level (up to 36 HP/day) & stabilizes morale.',
  },
  fort: {
    name: 'Underground Bunkers',
    short: 'Bunkers',
    maxLevel: 5,
    baseCostMoney: 220,
    baseCostSupplies: 160,
    baseCostComponents: 80,
    buildSec: 11,
    summary: '+14% defender mitigation & speeds local morale recovery.',
  },
  antiair: {
    name: 'SAM & Radar Complex',
    short: 'AA/Radar',
    maxLevel: 4,
    baseCostMoney: 260,
    baseCostSupplies: 120,
    baseCostComponents: 120,
    buildSec: 13,
    summary: '+18% interception vs aircraft & missiles + +1 hop radar sweep.',
  },
  silo: {
    name: 'Strategic Missile Silo',
    short: 'Silo',
    maxLevel: 3,
    baseCostMoney: 420,
    baseCostSupplies: 180,
    baseCostComponents: 210,
    buildSec: 18,
    summary: 'Lv.1 launches Guided/Cruise/Ballistic; Lv.2+ launches Chemical/Nuclear/ICBM.',
  },
};

export interface TerrainModifierDef {
  label: string;
  landSpeedMult: number;
  airSpeedMult: number;
  defenseBonus: number;
  summary: string;
}

export const TERRAIN_MODIFIERS: Record<ProvinceTerrain, TerrainModifierDef> = {
  plains: {
    label: 'Plains',
    landSpeedMult: 1.0,
    airSpeedMult: 1.0,
    defenseBonus: 0,
    summary: 'Open maneuver corridor (standard speed & defense).',
  },
  urban: {
    label: 'Urban',
    landSpeedMult: 0.92,
    airSpeedMult: 1.0,
    defenseBonus: 0.25,
    summary: 'Dense city blocks (+25% defense, -8% land march speed).',
  },
  forest: {
    label: 'Forest / Jungle',
    landSpeedMult: 0.85,
    airSpeedMult: 1.0,
    defenseBonus: 0.2,
    summary: 'Canopy concealment (+20% defense, -15% land march speed).',
  },
  mountain: {
    label: 'Mountain',
    landSpeedMult: 0.68,
    airSpeedMult: 0.96,
    defenseBonus: 0.35,
    summary: 'Highland passes (+35% defense, -32% land march speed).',
  },
  desert: {
    label: 'Desert',
    landSpeedMult: 0.88,
    airSpeedMult: 1.0,
    defenseBonus: 0,
    summary: 'Arid expanse (-12% land march speed, exposed terrain).',
  },
};

export const RIVER_CROSSING_MODIFIER = {
  speedMult: 0.78,
  attackMult: 0.85,
};

export const AA_RELOAD_SEC = 6;

export const HEALING_RATES_PER_DAY = {
  cityBase: 6, // 0.25 HP/h
  hospitalPerLevel: 6, // +0.25 HP/h per Hospital level (up to 36 HP/day at Lv.5)
  fortBonus: 6, // +0.25 HP/h with Underground Bunkers
  basePortOrAirbase: 12, // 0.50 HP/h at navalbase/airbase
  coalitionAlliedShare: 0.5, // 50% recovery inside Coalition ally territory
};

export interface SpyMissionDef {
  type: SpyMissionType;
  label: string;
  shortLabel: string;
  costMoney: number;
  upkeepPerHour: number;
  summary: string;
}

export const SPY_MISSION_DEFS: Record<SpyMissionType, SpyMissionDef> = {
  intelligence: {
    type: 'intelligence',
    label: 'Intelligence Network',
    shortLabel: 'Intel',
    costMoney: 180,
    upkeepPerHour: 18,
    summary: 'Reveals target province & adjacent neighbors through Fog of War.',
  },
  corruption: {
    type: 'corruption',
    label: 'Economic Corruption',
    shortLabel: 'Corrupt',
    costMoney: 240,
    upkeepPerHour: 24,
    summary: 'Drains enemy Money (-$25/h) & erodes target city morale (-2%/h).',
  },
  sabotage: {
    type: 'sabotage',
    label: 'Industrial Sabotage',
    shortLabel: 'Sabotage',
    costMoney: 280,
    upkeepPerHour: 28,
    summary: 'Delays active mobilization queues and damages local infrastructure.',
  },
  counter_ops: {
    type: 'counter_ops',
    label: 'Counter-Espionage',
    shortLabel: 'Counter-Ops',
    costMoney: 160,
    upkeepPerHour: 14,
    summary: 'Sweeps friendly territory to expose and capture hostile agents.',
  },
};

export interface LoadoutDef {
  id: LoadoutId;
  name: string;
  shortName: string;
  attackMult: number;
  defenseMult: number;
  speedMult: number;
  regenPerHour: number;
  fortBypass: number;
  requiresTech?: string;
  description: string;
}

export const LOADOUT_DEFS: Record<LoadoutId, LoadoutDef> = {
  standard: {
    id: 'standard',
    name: 'Standard Issue',
    shortName: 'Standard',
    attackMult: 1,
    defenseMult: 1,
    speedMult: 1,
    regenPerHour: 0,
    fortBypass: 0,
    description: 'Baseline operational combat kit.',
  },
  medical_care: {
    id: 'medical_care',
    name: 'Medical Care',
    shortName: 'MedEvac',
    attackMult: 1,
    defenseMult: 1.05,
    speedMult: 1,
    regenPerHour: 5.5,
    fortBypass: 0,
    requiresTech: 'loadout_medical',
    description: 'Field trauma teams boost recovery by +5.5 HP/h even near frontlines.',
  },
  engineering_teams: {
    id: 'engineering_teams',
    name: 'Engineering Teams',
    shortName: 'Sappers',
    attackMult: 1.08,
    defenseMult: 1.08,
    speedMult: 1.12,
    regenPerHour: 1.5,
    fortBypass: 0.25,
    requiresTech: 'loadout_engineering',
    description: '+12% route speed and bypasses 25% of enemy bunker mitigation.',
  },
  crew_training: {
    id: 'crew_training',
    name: 'Crew Training',
    shortName: 'Veteran Kit',
    attackMult: 1.16,
    defenseMult: 1.1,
    speedMult: 1.06,
    regenPerHour: 1,
    fortBypass: 0.1,
    requiresTech: 'loadout_crew',
    description: '+16% combat lethality, +10% defense, and sharper targeting.',
  },
  heavy_loadouts: {
    id: 'heavy_loadouts',
    name: 'Heavy Loadouts',
    shortName: 'Heavy Armor',
    attackMult: 1.24,
    defenseMult: 1.22,
    speedMult: 0.92,
    regenPerHour: 0,
    fortBypass: 0.15,
    requiresTech: 'loadout_heavy',
    description: '+24% attack & +22% defense reactive plating (-8% speed).',
  },
};

export interface MissileBalanceDef {
  kind: MissileKind;
  name: string;
  shortName: string;
  rangeHops: number;
  unitDamage: number;
  buildingDamage: number;
  moralePenalty: number;
  targetRelationPenalty: number;
  globalRelationPenalty: number;
  warCrimePenalty: number;
  minSiloLevel: number;
  requiresTech?: string;
  allowSubmarineLaunch?: boolean;
  cost: Partial<Resources>;
}

export const MISSILE_DEFS: Record<MissileKind, MissileBalanceDef> = {
  conventional: {
    kind: 'conventional',
    name: 'Guided Strike Missile',
    shortName: 'Guided',
    rangeHops: 4,
    unitDamage: 55,
    buildingDamage: 1,
    moralePenalty: 14,
    targetRelationPenalty: -35,
    globalRelationPenalty: -4,
    warCrimePenalty: 0,
    minSiloLevel: 1,
    cost: { money: 220, supplies: 80, fuel: 60, electronics: 45 },
  },
  ballistic: {
    kind: 'ballistic',
    name: 'Tactical Ballistic Missile',
    shortName: 'Ballistic',
    rangeHops: 6,
    unitDamage: 88,
    buildingDamage: 1,
    moralePenalty: 20,
    targetRelationPenalty: -45,
    globalRelationPenalty: -6,
    warCrimePenalty: 0,
    minSiloLevel: 1,
    requiresTech: 'msl_ballistic',
    cost: { money: 320, supplies: 110, fuel: 95, electronics: 80, rare: 25 },
  },
  cruise: {
    kind: 'cruise',
    name: 'Terrain Cruise Missile',
    shortName: 'Cruise',
    rangeHops: 7,
    unitDamage: 95,
    buildingDamage: 2,
    moralePenalty: 18,
    targetRelationPenalty: -42,
    globalRelationPenalty: -5,
    warCrimePenalty: 0,
    minSiloLevel: 1,
    requiresTech: 'msl_cruise',
    cost: { money: 360, supplies: 120, fuel: 110, electronics: 100, rare: 35 },
  },
  chemical: {
    kind: 'chemical',
    name: 'Chemical Warhead',
    shortName: 'Chemical',
    rangeHops: 6,
    unitDamage: 120,
    buildingDamage: 0,
    moralePenalty: 38,
    targetRelationPenalty: -75,
    globalRelationPenalty: -18,
    warCrimePenalty: 8,
    minSiloLevel: 2,
    requiresTech: 'msl_chemical',
    cost: { money: 440, supplies: 120, electronics: 90, rare: 70 },
  },
  nuclear: {
    kind: 'nuclear',
    name: 'Nuclear Warhead',
    shortName: 'Nuclear',
    rangeHops: 9,
    unitDamage: 195,
    buildingDamage: 2,
    moralePenalty: 52,
    targetRelationPenalty: -95,
    globalRelationPenalty: -26,
    warCrimePenalty: 12,
    minSiloLevel: 2,
    requiresTech: 'msl_nuclear',
    allowSubmarineLaunch: true,
    cost: { money: 640, supplies: 180, fuel: 160, electronics: 140, rare: 120 },
  },
  icbm: {
    kind: 'icbm',
    name: 'Intercontinental Ballistic Missile',
    shortName: 'ICBM',
    rangeHops: 18,
    unitDamage: 260,
    buildingDamage: 3,
    moralePenalty: 65,
    targetRelationPenalty: -100,
    globalRelationPenalty: -32,
    warCrimePenalty: 14,
    minSiloLevel: 2,
    requiresTech: 'msl_icbm',
    allowSubmarineLaunch: true,
    cost: { money: 920, supplies: 240, fuel: 220, electronics: 210, rare: 180 },
  },
};

export const UNIT_DEFS: Record<UnitType, UnitDef> = {
  infantry: {
    type: 'infantry',
    name: 'Motorized Infantry',
    shortName: 'Infantry',
    domain: 'land',
    cost: { money: 140, supplies: 75, fuel: 20, manpower: 55 },
    buildSec: 6,
    maxHp: 95,
    attack: 17,
    defense: 22,
    speed: 0.24,
    role: 'Captures territory · Urban defense',
    bonusVs: { infantry: 1.0, bomber: 0.45 },
  },
  mechanized: {
    type: 'mechanized',
    name: 'Mechanized Infantry',
    shortName: 'Mech Inf',
    domain: 'land',
    cost: { money: 195, supplies: 95, components: 40, fuel: 45, manpower: 50 },
    buildSec: 8,
    maxHp: 128,
    attack: 24,
    defense: 27,
    speed: 0.27,
    role: 'Armored personnel breakthrough & capture',
    bonusVs: { infantry: 1.3, recon: 1.2 },
    requiresBuilding: { type: 'army_base', level: 1 },
    requiresTech: 'inf_mechanized',
  },
  naval_infantry: {
    type: 'naval_infantry',
    name: 'Naval Infantry',
    shortName: 'Naval Inf',
    domain: 'land',
    cost: { money: 185, supplies: 85, components: 35, fuel: 30, manpower: 50 },
    buildSec: 7,
    maxHp: 115,
    attack: 23,
    defense: 24,
    speed: 0.28,
    role: 'Amphibious river/coastal assault · Ignores crossing penalty',
    bonusVs: { infantry: 1.25, towed_artillery: 1.3 },
    requiresBuilding: { type: 'recruiting', level: 1 },
    requiresTech: 'inf_naval',
  },
  special_forces: {
    type: 'special_forces',
    name: 'Special Forces',
    shortName: 'SpecOps',
    domain: 'land',
    cost: { money: 290, supplies: 110, electronics: 60, rare: 30, manpower: 40 },
    buildSec: 10,
    maxHp: 125,
    attack: 34,
    defense: 26,
    speed: 0.31,
    stealth: true,
    visionRange: 1,
    role: 'Stealth infiltration · Fort assault',
    bonusVs: { artillery: 1.5, towed_artillery: 1.5, radar: 1.6, sam: 1.4, infantry: 1.3 },
    requiresBuilding: { type: 'recruiting', level: 2 },
    requiresTech: 'inf_special_forces',
  },
  recon: {
    type: 'recon',
    name: 'Combat Recon Vehicle',
    shortName: 'Recon',
    domain: 'land',
    cost: { money: 165, supplies: 65, components: 45, fuel: 40, manpower: 30 },
    buildSec: 6,
    maxHp: 105,
    attack: 19,
    defense: 18,
    speed: 0.34,
    visionRange: 1,
    role: 'High-speed vanguard scouting',
    bonusVs: { infantry: 1.25, towed_artillery: 1.25 },
  },
  tank: {
    type: 'tank',
    name: 'Main Battle Tank',
    shortName: 'Armor',
    domain: 'land',
    cost: { money: 270, supplies: 100, components: 95, fuel: 70, electronics: 35, manpower: 35 },
    buildSec: 10,
    maxHp: 175,
    attack: 38,
    defense: 30,
    speed: 0.21,
    role: 'Heavy breakthrough · Crushes infantry',
    bonusVs: { infantry: 1.45, artillery: 1.35, towed_artillery: 1.4, mechanized: 1.25 },
    requiresBuilding: { type: 'army_base', level: 1 },
  },
  tank_destroyer: {
    type: 'tank_destroyer',
    name: 'Tank Destroyer',
    shortName: 'Tank Dest',
    domain: 'land',
    cost: { money: 245, supplies: 85, components: 80, fuel: 55, electronics: 45, manpower: 30 },
    buildSec: 9,
    maxHp: 135,
    attack: 34,
    defense: 25,
    speed: 0.24,
    role: 'Mobile ATGM armor hunter · Ambush specialist',
    bonusVs: { tank: 1.65, recon: 1.35, mechanized: 1.25 },
    requiresBuilding: { type: 'army_base', level: 1 },
    requiresTech: 'arm_td',
  },
  towed_artillery: {
    type: 'towed_artillery',
    name: 'Towed Artillery',
    shortName: 'Towed Arty',
    domain: 'land',
    cost: { money: 175, supplies: 85, components: 55, manpower: 35 },
    buildSec: 7,
    maxHp: 82,
    attack: 27,
    defense: 13,
    speed: 0.14,
    range: 1,
    role: 'Early ranged support battery · High value vs infantry',
    bonusVs: { infantry: 1.3, tank: 1.2 },
    requiresBuilding: { type: 'army_base', level: 1 },
  },
  artillery: {
    type: 'artillery',
    name: 'Mobile Artillery',
    shortName: 'Artillery',
    domain: 'land',
    cost: { money: 230, supplies: 95, components: 75, electronics: 40, manpower: 30 },
    buildSec: 9,
    maxHp: 90,
    attack: 34,
    defense: 14,
    speed: 0.17,
    range: 1,
    role: 'Adjacent province fire support',
    bonusVs: { tank: 1.35, infantry: 1.25 },
    requiresBuilding: { type: 'army_base', level: 1 },
  },
  mobile_aa: {
    type: 'mobile_aa',
    name: 'Mobile Anti-Air',
    shortName: 'Mobile AA',
    domain: 'land',
    cost: { money: 185, supplies: 70, components: 55, electronics: 55, manpower: 25 },
    buildSec: 7,
    maxHp: 95,
    attack: 14,
    defense: 19,
    speed: 0.24,
    antiAirPower: 0.18,
    role: 'Low-altitude SHORAD escort vs helicopters & UAVs',
    bonusVs: { gunship: 1.75, attack_heli: 1.75, uav: 1.6, fighter: 1.35 },
    requiresBuilding: { type: 'army_base', level: 1 },
  },
  sam: {
    type: 'sam',
    name: 'Mobile SAM Launcher',
    shortName: 'SAM',
    domain: 'land',
    cost: { money: 245, supplies: 75, components: 65, electronics: 80, rare: 20, manpower: 25 },
    buildSec: 9,
    maxHp: 100,
    attack: 16,
    defense: 20,
    speed: 0.2,
    antiAirPower: 0.28,
    role: 'Umbrella air & missile interception',
    bonusVs: { fighter: 1.85, strike_fighter: 1.8, bomber: 1.95, gunship: 1.9, attack_heli: 1.9 },
    requiresBuilding: { type: 'army_base', level: 1 },
  },
  radar: {
    type: 'radar',
    name: 'Mobile Radar Truck',
    shortName: 'Radar',
    domain: 'land',
    cost: { money: 210, supplies: 50, components: 50, electronics: 95, rare: 25, manpower: 20 },
    buildSec: 8,
    maxHp: 75,
    attack: 6,
    defense: 14,
    speed: 0.22,
    visionRange: 2,
    antiAirPower: 0.12,
    role: 'Extended 2-hop fog-of-war detection',
    bonusVs: {},
    requiresBuilding: { type: 'army_base', level: 2 },
    requiresTech: 'sup_mobile_radar',
  },
  theater_defense: {
    type: 'theater_defense',
    name: 'Theater Defense System',
    shortName: 'TDS',
    domain: 'land',
    cost: { money: 460, supplies: 110, components: 130, electronics: 160, rare: 85, manpower: 30 },
    buildSec: 15,
    maxHp: 135,
    attack: 22,
    defense: 28,
    speed: 0.16,
    antiAirPower: 0.5,
    visionRange: 1,
    role: 'High-altitude anti-ballistic & nuke umbrella',
    bonusVs: { bomber: 2.2, fighter: 1.8, strike_fighter: 1.8, stealth_fighter: 1.6 },
    requiresBuilding: { type: 'army_base', level: 3 },
    requiresTech: 'sup_theater_defense',
  },
  gunship: {
    type: 'gunship',
    name: 'Helicopter Gunship',
    shortName: 'Gunship',
    domain: 'air',
    cost: { money: 240, supplies: 75, components: 80, fuel: 65, electronics: 55, manpower: 25 },
    buildSec: 8,
    maxHp: 105,
    attack: 30,
    defense: 16,
    speed: 0.34,
    range: 1,
    role: 'Close air support vs ground columns',
    bonusVs: { infantry: 1.5, mechanized: 1.35, towed_artillery: 1.45 },
    requiresBuilding: { type: 'airbase', level: 1 },
  },
  attack_heli: {
    type: 'attack_heli',
    name: 'Attack Helicopter',
    shortName: 'Atk Heli',
    domain: 'air',
    cost: { money: 320, supplies: 90, components: 105, fuel: 80, electronics: 90, rare: 30, manpower: 25 },
    buildSec: 11,
    maxHp: 130,
    attack: 42,
    defense: 20,
    speed: 0.36,
    range: 1,
    role: 'Heavy anti-armor tank hunter',
    bonusVs: { tank: 1.75, tank_destroyer: 1.55, artillery: 1.55, corvette: 1.35 },
    requiresBuilding: { type: 'airbase', level: 2 },
    requiresTech: 'heli_attack',
  },
  fighter: {
    type: 'fighter',
    name: 'Air Superiority Fighter',
    shortName: 'Fighter',
    domain: 'air',
    cost: { money: 310, supplies: 85, components: 100, fuel: 85, electronics: 85, rare: 25, manpower: 20 },
    buildSec: 9,
    maxHp: 110,
    attack: 34,
    defense: 22,
    speed: 0.44,
    range: 1,
    antiAirPower: 0.24,
    visionRange: 1,
    role: 'Air supremacy & bomber interception',
    bonusVs: { bomber: 1.75, strike_fighter: 1.35, gunship: 1.5, attack_heli: 1.45, uav: 1.8 },
    requiresBuilding: { type: 'airbase', level: 1 },
  },
  strike_fighter: {
    type: 'strike_fighter',
    name: 'Strike Fighter',
    shortName: 'Strike Ftr',
    domain: 'air',
    cost: { money: 350, supplies: 95, components: 110, fuel: 95, electronics: 105, rare: 35, manpower: 20 },
    buildSec: 10,
    maxHp: 122,
    attack: 40,
    defense: 21,
    speed: 0.42,
    range: 1,
    antiAirPower: 0.14,
    visionRange: 1,
    role: 'Multi-role tactical ground & surface strike jet',
    bonusVs: { tank: 1.45, infantry: 1.35, artillery: 1.45, towed_artillery: 1.5, frigate: 1.25 },
    requiresBuilding: { type: 'airbase', level: 1 },
    requiresTech: 'ftr_strike',
  },
  uav: {
    type: 'uav',
    name: 'Recon UAV',
    shortName: 'UAV',
    domain: 'air',
    cost: { money: 190, supplies: 45, components: 55, electronics: 100, rare: 35, manpower: 10 },
    buildSec: 7,
    maxHp: 68,
    attack: 16,
    defense: 12,
    speed: 0.48,
    range: 1,
    visionRange: 2,
    stealth: true,
    role: 'Silent orbital recon & artillery spotting',
    bonusVs: { radar: 1.4, infantry: 1.2 },
    requiresBuilding: { type: 'airbase', level: 1 },
    requiresTech: 'ftr_uav',
  },
  bomber: {
    type: 'bomber',
    name: 'Heavy Bomber',
    shortName: 'Bomber',
    domain: 'air',
    cost: { money: 410, supplies: 110, components: 135, fuel: 120, electronics: 110, rare: 45, manpower: 25 },
    buildSec: 12,
    maxHp: 130,
    attack: 48,
    defense: 15,
    speed: 0.37,
    range: 1,
    role: 'Long-range strategic & armored strike',
    bonusVs: { tank: 1.45, artillery: 1.55, infantry: 1.35, corvette: 1.25 },
    requiresBuilding: { type: 'airbase', level: 1 },
  },
  awacs: {
    type: 'awacs',
    name: 'AWACS Radar Wing',
    shortName: 'AWACS',
    domain: 'air',
    cost: { money: 420, supplies: 80, components: 120, fuel: 110, electronics: 165, rare: 60, manpower: 25 },
    buildSec: 13,
    maxHp: 135,
    attack: 12,
    defense: 20,
    speed: 0.4,
    visionRange: 3,
    antiAirPower: 0.18,
    role: 'Theater-wide 3-hop aerial surveillance',
    bonusVs: { stealth_fighter: 1.4, uav: 1.5 },
    requiresBuilding: { type: 'airbase', level: 3 },
    requiresTech: 'hvy_awacs',
  },
  stealth_fighter: {
    type: 'stealth_fighter',
    name: 'Stealth Air Superiority',
    shortName: 'Stealth Jet',
    domain: 'air',
    cost: { money: 520, supplies: 105, components: 150, fuel: 115, electronics: 165, rare: 90, manpower: 20 },
    buildSec: 14,
    maxHp: 145,
    attack: 52,
    defense: 28,
    speed: 0.5,
    range: 1,
    stealth: true,
    antiAirPower: 0.32,
    visionRange: 1,
    role: '5th-gen air dominance evading SAM lock',
    bonusVs: { fighter: 1.65, strike_fighter: 1.55, bomber: 1.9, awacs: 1.8 },
    requiresBuilding: { type: 'airbase', level: 3 },
    requiresTech: 'ftr_stealth_air',
  },
  corvette: {
    type: 'corvette',
    name: 'Coastal Corvette',
    shortName: 'Corvette',
    domain: 'sea',
    cost: { money: 220, supplies: 85, components: 90, fuel: 60, electronics: 45, manpower: 25 },
    buildSec: 8,
    maxHp: 140,
    attack: 26,
    defense: 22,
    speed: 0.28,
    range: 1,
    antiAirPower: 0.1,
    role: 'Agile littoral patrol & ASW escort',
    bonusVs: { submarine: 1.45, corvette: 1.15 },
    requiresBuilding: { type: 'navalbase', level: 1 },
  },
  frigate: {
    type: 'frigate',
    name: 'Guided-Missile Frigate',
    shortName: 'Frigate',
    domain: 'sea',
    cost: { money: 310, supplies: 105, components: 125, fuel: 85, electronics: 85, rare: 25, manpower: 32 },
    buildSec: 10,
    maxHp: 185,
    attack: 33,
    defense: 28,
    speed: 0.25,
    range: 1,
    antiAirPower: 0.24,
    visionRange: 1,
    role: 'Fleet air-defense & ASW escort frigate',
    bonusVs: { fighter: 1.45, strike_fighter: 1.45, submarine: 1.5, corvette: 1.3 },
    requiresBuilding: { type: 'navalbase', level: 1 },
    requiresTech: 'nav_frigate',
  },
  destroyer: {
    type: 'destroyer',
    name: 'Aegis Destroyer',
    shortName: 'Destroyer',
    domain: 'sea',
    cost: { money: 380, supplies: 120, components: 150, fuel: 105, electronics: 115, rare: 45, manpower: 38 },
    buildSec: 12,
    maxHp: 215,
    attack: 41,
    defense: 32,
    speed: 0.23,
    range: 1,
    antiAirPower: 0.3,
    visionRange: 1,
    role: 'Blue-water surface combatant & ABM fleet shield',
    bonusVs: { cruiser: 1.3, frigate: 1.35, submarine: 1.4, bomber: 1.5 },
    requiresBuilding: { type: 'navalbase', level: 2 },
    requiresTech: 'nav_destroyer',
  },
  cruiser: {
    type: 'cruiser',
    name: 'Missile Cruiser',
    shortName: 'Cruiser',
    domain: 'sea',
    cost: { money: 410, supplies: 130, components: 160, fuel: 115, electronics: 110, rare: 50, manpower: 40 },
    buildSec: 13,
    maxHp: 225,
    attack: 44,
    defense: 34,
    speed: 0.21,
    range: 1,
    antiAirPower: 0.22,
    role: 'Oceanic strike flagship · Coastal bombardment',
    bonusVs: { infantry: 1.3, fighter: 1.35, corvette: 1.4, frigate: 1.25 },
    requiresBuilding: { type: 'navalbase', level: 1 },
  },
  carrier: {
    type: 'carrier',
    name: 'Aircraft Carrier',
    shortName: 'Carrier',
    domain: 'sea',
    cost: { money: 680, supplies: 190, components: 260, fuel: 160, electronics: 170, rare: 110, manpower: 65 },
    buildSec: 18,
    maxHp: 340,
    attack: 48,
    defense: 42,
    speed: 0.19,
    range: 1,
    antiAirPower: 0.3,
    visionRange: 2,
    role: 'Blue-water power projection & fleet command',
    bonusVs: { corvette: 1.6, frigate: 1.4, cruiser: 1.25, tank: 1.35 },
    requiresBuilding: { type: 'navalbase', level: 3 },
    requiresTech: 'nav_carrier',
  },
  submarine: {
    type: 'submarine',
    name: 'Attack Submarine',
    shortName: 'Attack Sub',
    domain: 'sea',
    cost: { money: 340, supplies: 95, components: 135, fuel: 90, electronics: 95, rare: 45, manpower: 25 },
    buildSec: 11,
    maxHp: 145,
    attack: 42,
    defense: 20,
    speed: 0.24,
    stealth: true,
    role: 'Stealth torpedo hunter · Crushes surface fleets',
    bonusVs: { cruiser: 1.7, destroyer: 1.45, carrier: 1.65, corvette: 1.4 },
    requiresBuilding: { type: 'navalbase', level: 1 },
  },
  ssbn: {
    type: 'ssbn',
    name: 'Ballistic Missile Submarine',
    shortName: 'SSBN Sub',
    domain: 'sea',
    cost: { money: 620, supplies: 150, components: 210, fuel: 130, electronics: 175, rare: 135, manpower: 35 },
    buildSec: 17,
    maxHp: 210,
    attack: 46,
    defense: 26,
    speed: 0.23,
    range: 1,
    stealth: true,
    visionRange: 1,
    role: 'Second-strike oceanic nuclear missile submarine',
    bonusVs: { carrier: 1.75, cruiser: 1.6, destroyer: 1.45 },
    requiresBuilding: { type: 'navalbase', level: 3 },
    requiresTech: 'sub_ballistic',
  },
};

export const UNIT_LIST: UnitDef[] = Object.values(UNIT_DEFS);

export interface BranchMeta {
  id: TechBranch;
  label: string;
  shortLabel: string;
}

export const TECH_BRANCHES: BranchMeta[] = [
  { id: 'infantry', label: 'Infantry', shortLabel: 'Infantry' },
  { id: 'armored', label: 'Armored', shortLabel: 'Armored' },
  { id: 'support', label: 'Support', shortLabel: 'Support' },
  { id: 'helicopters', label: 'Helicopters', shortLabel: 'Heli' },
  { id: 'fighters', label: 'Fighters', shortLabel: 'Fighters' },
  { id: 'heavies', label: 'Heavies', shortLabel: 'Heavies' },
  { id: 'navy', label: 'Navy', shortLabel: 'Navy' },
  { id: 'submarines', label: 'Submarines', shortLabel: 'Subs' },
  { id: 'missiles', label: 'Missiles', shortLabel: 'Missiles' },
  { id: 'elite', label: 'Elite', shortLabel: 'Elite' },
  { id: 'loadouts', label: 'Loadouts', shortLabel: 'Loadouts' },
];

function makeLevelSchedule(baseDay: number, maxLevel: number): number[] {
  const step = baseDay >= 4 ? [0, 1, 2, 4, 6, 8, 10] : [0, 1, 3, 5, 7, 9, 11];
  return Array.from({ length: maxLevel }, (_, i) => Math.max(1, baseDay + (step[i] ?? i * 2)));
}

function node(
  id: string,
  name: string,
  branch: TechBranch,
  lineId: string,
  lineName: string,
  unlockDay: number,
  tier: number,
  requires: string[],
  cost: Partial<Resources>,
  researchSec: number,
  unlocksLabel: string,
  description: string,
  effects: TechNode['effects'],
  maxLevel = 7,
  extra?: Partial<Pick<TechNode, 'levelDaySchedule' | 'levelStepAtk' | 'levelStepHp' | 'isOfficerTrack'>>
): TechNode {
  return {
    id,
    name,
    branch,
    lineId,
    lineName,
    unlockDay,
    tier,
    maxLevel,
    levelDaySchedule: extra?.levelDaySchedule ?? makeLevelSchedule(unlockDay, maxLevel),
    levelStepAtk: extra?.levelStepAtk ?? 0.06,
    levelStepHp: extra?.levelStepHp ?? 0.06,
    isOfficerTrack: extra?.isOfficerTrack,
    requires,
    cost,
    researchSec,
    unlocksLabel,
    description,
    effects,
  };
}

// ============================================================================
// FULL 11-CATEGORY MULTI-LEVEL RESEARCH TREE (Lv.1-7 + Officer Tracks + 28 Units)
// ============================================================================
export const TECH_NODES: TechNode[] = [
  // 1. INFANTRY
  node('inf_motorized', 'Motorized Infantry', 'infantry', 'inf_mot', 'Motorized Infantry', 1, 1, [],
    { supplies: 120, manpower: 40, money: 220 }, 12,
    '+12% Infantry HP & Defense', 'Upgrades standard Motorized Infantry doctrine and endurance across Lv.1–7.',
    { attackMult: { infantry: 1.08 }, hpMult: { infantry: 1.12 } }, 7),
  node('inf_mechanized', 'Mechanized Infantry', 'infantry', 'inf_mech', 'Mechanized Infantry', 1, 1, ['inf_motorized'],
    { supplies: 160, components: 90, manpower: 50, money: 310 }, 16,
    'Unlocks Mechanized Infantry', 'Deploys IFV-mounted Mechanized Infantry divisions.',
    { unlocksUnit: 'mechanized', attackMult: { mechanized: 1.06 }, hpMult: { mechanized: 1.06 } }, 7),
  node('inf_naval', 'Naval Infantry', 'infantry', 'inf_nav', 'Naval Infantry', 1, 1, ['inf_motorized'],
    { supplies: 150, components: 60, fuel: 55, money: 280 }, 15,
    'Unlocks Naval Infantry', 'Deploys marine assault corps ignoring river-crossing combat penalties.',
    { unlocksUnit: 'naval_infantry', attackMult: { naval_infantry: 1.08 }, hpMult: { naval_infantry: 1.06 } }, 7),
  node('inf_airborne', 'Airborne Infantry', 'infantry', 'inf_air', 'Airborne Infantry', 1, 1, ['inf_motorized'],
    { supplies: 140, fuel: 70, money: 260 }, 15,
    '+15% Infantry Speed & Assault', 'Rapid air-mobile deployment for Infantry & SpecOps.',
    { speedMult: 1.06, attackMult: { infantry: 1.12, special_forces: 1.12 } }, 7),
  node('inf_national_guard', 'National Guard', 'infantry', 'inf_ng', 'National Guard', 1, 1, [],
    { supplies: 95, manpower: 65, money: 170 }, 10,
    '+12% Bunker Fortification', 'Home-guard garrison militia strengthening provincial defense.',
    { fortBonus: 0.12 }, 7),
  node('inf_mercenary', 'Private Military Contractors', 'infantry', 'inf_merc', 'Mercenary', 1, 1, [],
    { money: 320, supplies: 100 }, 12,
    '+15% Economic Mobilization', 'Contract auxiliaries preserving regular manpower reserves.',
    { incomeMult: 1.12, attackMult: { infantry: 1.08 } }, 5),
  node('inf_veteran', 'Veteran Infantry', 'infantry', 'inf_vet', 'Infantry Veteran', 1, 2, ['inf_mechanized'],
    { supplies: 210, electronics: 65, rare: 35, money: 380 }, 20,
    '+20% Infantry & Mech Attack', 'Battlefield-tested infantry NCO leadership and anti-armor kits.',
    { attackMult: { infantry: 1.2, mechanized: 1.18, naval_infantry: 1.14 }, hpMult: { infantry: 1.15 } }, 7),
  node('inf_special_forces', 'Special Forces', 'infantry', 'inf_sf', 'Special Forces', 4, 3, ['inf_airborne', 'inf_veteran'],
    { supplies: 260, electronics: 130, rare: 75, money: 540 }, 26,
    'Unlocks Special Forces', 'Covert elite direct-action teams bypassing enemy fortifications.',
    { unlocksUnit: 'special_forces', attackMult: { special_forces: 1.15 } }, 7),
  node('off_infantry', 'Infantry Officer Track', 'infantry', 'off_inf', 'Infantry Officer', 1, 2, ['inf_motorized'],
    { money: 360, supplies: 120, rare: 25 }, 16,
    '+6% Infantry Combat per Level', 'Dedicated field leadership upgrades for Capt. Arjun Rao & Col. Mira Sen.',
    { unlocksOfficerId: 'iron_bastion', officerLevelBonus: 0.06, attackMult: { infantry: 1.05, mechanized: 1.05 }, hpMult: { infantry: 1.05 } },
    7, { levelDaySchedule: [1, 3, 5, 7, 9, 11, 13], isOfficerTrack: true }),
  node('off_airborne', 'Airborne Officer Track', 'infantry', 'off_air', 'Airborne Officer', 2, 3, ['inf_airborne'],
    { money: 380, supplies: 110, electronics: 70, rare: 30 }, 17,
    '+6% Vanguard Mobility & Assault', 'Air-assault doctrine elevating Special Forces & Airborne operations.',
    { unlocksOfficerId: 'thunderhead', officerLevelBonus: 0.06, attackMult: { special_forces: 1.08, naval_infantry: 1.06 }, speedMult: 1.03 },
    7, { levelDaySchedule: [2, 4, 6, 8, 10, 12, 14], isOfficerTrack: true }),

  // 2. ARMORED
  node('arm_recon', 'Combat Recon', 'armored', 'arm_rec', 'Combat Recon', 1, 1, [],
    { supplies: 110, components: 80, money: 220 }, 12,
    '+15% Recon Attack & Speed', 'Enhances forward armored reconnaissance patrols.',
    { attackMult: { recon: 1.15 }, hpMult: { recon: 1.15 } }, 7),
  node('arm_ifv', 'Armored Fighting Vehicle', 'armored', 'arm_ifv', 'Fighting Vehicle', 1, 1, ['arm_recon'],
    { components: 130, supplies: 110, electronics: 50, money: 290 }, 15,
    '+15% Mechanized & Recon HP', 'Reactive composite armor for infantry fighting vehicles.',
    { hpMult: { mechanized: 1.18, recon: 1.15 }, attackMult: { mechanized: 1.12 } }, 7),
  node('arm_mbt', 'Main Battle Tank', 'armored', 'arm_mbt', 'Main Battle Tank', 1, 1, [],
    { components: 160, fuel: 90, supplies: 120, money: 340 }, 16,
    '+18% Tank Attack & Armor', 'Up-gunned 125mm smoothbore MBT doctrine.',
    { attackMult: { tank: 1.18 }, hpMult: { tank: 1.14 } }, 7),
  node('arm_td', 'Tank Destroyer', 'armored', 'arm_td', 'Tank Destroyer', 1, 1, ['arm_mbt'],
    { components: 150, electronics: 70, rare: 30, money: 330 }, 16,
    'Unlocks Tank Destroyer', 'Long-barrel Sabot & ATGM tank-hunting doctrine.',
    { unlocksUnit: 'tank_destroyer', attackMult: { tank_destroyer: 1.12, tank: 1.08 } }, 7),
  node('arm_amphibious', 'Amphibious Combat Vehicle', 'armored', 'arm_amphib', 'Amphibious Armor', 2, 2, ['arm_ifv'],
    { components: 170, fuel: 110, electronics: 80, money: 390 }, 19,
    '+10% Theater Unit Mobility & River Ford', 'Deep-fording amphibious hulls accelerate river & coast crossings.',
    { speedMult: 1.1, hpMult: { mechanized: 1.15, naval_infantry: 1.12 } }, 7),
  node('arm_veteran', 'Armored Veteran', 'armored', 'arm_vet', 'Armored Veteran', 2, 2, ['arm_mbt', 'arm_td'],
    { components: 220, fuel: 120, electronics: 95, rare: 50, money: 460 }, 22,
    '+22% Tank HP & Firepower', 'Elite armored division shock tactics and ERA plating.',
    { attackMult: { tank: 1.22, tank_destroyer: 1.16, recon: 1.15 }, hpMult: { tank: 1.2 } }, 7),
  node('off_tank', 'Tank Officer Track', 'armored', 'off_tnk', 'Tank Commander', 2, 2, ['arm_mbt'],
    { components: 160, money: 400, rare: 35 }, 18,
    '+8% Armor Shock Command', 'Armored brigade coordination boosting MBT & Tank Destroyer spearheads.',
    { officerLevelBonus: 0.06, attackMult: { tank: 1.08, tank_destroyer: 1.06 }, hpMult: { tank: 1.08 } },
    7, { levelDaySchedule: [2, 4, 6, 8, 10, 12, 14], isOfficerTrack: true }),

  // 3. SUPPORT
  node('sup_towed_arty', 'Towed Artillery', 'support', 'sup_towed', 'Towed Artillery', 1, 1, [],
    { supplies: 125, components: 90, money: 230 }, 12,
    '+14% Towed Howitzer Firepower', 'Digital fire-control grids for heavy towed howitzers.',
    { attackMult: { towed_artillery: 1.14, artillery: 1.08 } }, 7),
  node('sup_mobile_aa', 'Mobile Anti-Air', 'support', 'sup_shorad', 'Mobile AA', 1, 1, [],
    { supplies: 100, components: 85, electronics: 70, money: 240 }, 13,
    '+16% SHORAD & SAM Efficiency', 'Rapid autocannon & SHORAD escorts for ground columns.',
    { attackMult: { mobile_aa: 1.16, sam: 1.12 }, hpMult: { mobile_aa: 1.14 } }, 7),
  node('sup_mobile_sam', 'Mobile SAM', 'support', 'sup_aa', 'Air Defense', 2, 2, ['sup_mobile_aa'],
    { components: 130, electronics: 120, rare: 45, money: 360 }, 18,
    '+24% SAM Lethality & HP', 'Medium-range radar-guided surface-to-air missile batteries.',
    { attackMult: { sam: 1.24 }, hpMult: { sam: 1.2 } }, 7),
  node('sup_mobile_arty', 'Mobile Artillery', 'support', 'sup_arty', 'Mobile Artillery', 3, 2, ['sup_towed_arty'],
    { components: 165, fuel: 90, electronics: 95, rare: 40, money: 410 }, 20,
    '+22% SPG Artillery Damage', 'Self-propelled shoot-and-scoot 155mm artillery.',
    { attackMult: { artillery: 1.22 }, hpMult: { artillery: 1.18 } }, 7),
  node('sup_mobile_radar', 'Mobile Radar', 'support', 'sup_radar', 'Mobile Radar', 3, 2, ['sup_mobile_aa'],
    { components: 120, electronics: 175, rare: 65, money: 420 }, 20,
    'Unlocks Mobile Radar Truck', 'Phased-array ground surveillance truck extending sight 2 hops.',
    { unlocksUnit: 'radar', visionBonus: 1 }, 5),
  node('sup_mlrs', 'Multiple Rocket Launcher', 'support', 'sup_arty', 'Mobile Artillery', 5, 3, ['sup_mobile_arty'],
    { components: 220, fuel: 130, electronics: 150, rare: 85, money: 590 }, 26,
    '+30% MLRS Barrage Damage', 'Long-range saturation rocket salvoes shattering enemy stacks.',
    { attackMult: { artillery: 1.3 }, hpMult: { artillery: 1.2 } }, 7),
  node('sup_theater_defense', 'Theater Defense System', 'support', 'sup_aa', 'Air Defense', 5, 3, ['sup_mobile_sam', 'sup_mobile_radar'],
    { components: 210, electronics: 220, rare: 115, money: 660 }, 28,
    'Unlocks Theater Defense System', 'Terminal high-altitude ABM umbrella intercepting nuclear & ballistic warheads.',
    { unlocksUnit: 'theater_defense', fortBonus: 0.14 }, 7),

  // 4. HELICOPTERS
  node('heli_gunship', 'Helicopter Gunship', 'helicopters', 'heli_gun', 'Gunship', 1, 1, [],
    { components: 120, fuel: 85, electronics: 70, money: 260 }, 13,
    '+16% Gunship Rotary Strike', 'Upgraded 30mm chain guns and rocket pods for Gunships.',
    { attackMult: { gunship: 1.16 }, hpMult: { gunship: 1.12 } }, 7),
  node('heli_veteran', 'Helicopter Veteran', 'helicopters', 'heli_vet', 'Heli Veteran', 1, 2, ['heli_gunship'],
    { fuel: 100, electronics: 90, rare: 35, money: 320 }, 16,
    '+18% Helicopter Survivability', 'Low-nap-of-earth rotorcraft evasion and flares.',
    { hpMult: { gunship: 1.18, attack_heli: 1.18 } }, 7),
  node('heli_attack', 'Attack Helicopter', 'helicopters', 'heli_atk', 'Attack Heli', 2, 2, ['heli_gunship'],
    { components: 165, fuel: 115, electronics: 120, rare: 50, money: 430 }, 20,
    'Unlocks Attack Helicopter', 'Twin-turbine heavy tank-hunter helicopter with Hellfire ATGMs.',
    { unlocksUnit: 'attack_heli', attackMult: { attack_heli: 1.08 } }, 7),
  node('heli_asw', 'ASW Helicopter', 'helicopters', 'heli_asw', 'Anti-Submarine', 2, 2, ['heli_gunship'],
    { components: 135, electronics: 135, rare: 45, money: 380 }, 19,
    '+22% Anti-Sub Strike & Sonar', 'Dipping sonar and lightweight torpedoes countering stealth subs.',
    { attackMult: { corvette: 1.2, frigate: 1.15, attack_heli: 1.18, carrier: 1.15 } }, 7),
  node('off_rotary', 'Rotary Wing Officer Track', 'helicopters', 'off_rot', 'Rotary Officer', 2, 2, ['heli_gunship'],
    { fuel: 100, electronics: 110, money: 390, rare: 30 }, 18,
    '+8% Helicopter Wing Command', 'Rotorcraft tactical strike doctrine across low-altitude corridors.',
    { officerLevelBonus: 0.06, attackMult: { gunship: 1.08, attack_heli: 1.08 }, hpMult: { attack_heli: 1.06 } },
    7, { levelDaySchedule: [2, 4, 6, 8, 10, 12, 14], isOfficerTrack: true }),

  // 5. FIGHTERS
  node('ftr_air_sup', 'Air Superiority Fighter', 'fighters', 'ftr_sup', 'Air Superiority', 1, 1, [],
    { components: 140, fuel: 110, electronics: 95, money: 310 }, 15,
    '+16% Fighter Air Combat', 'High-thrust AESA interceptors securing theater skies.',
    { attackMult: { fighter: 1.16 }, hpMult: { fighter: 1.12 } }, 7),
  node('ftr_strike', 'Strike Fighter', 'fighters', 'ftr_stk', 'Strike Fighter', 1, 1, ['ftr_air_sup'],
    { components: 155, fuel: 115, electronics: 110, rare: 30, money: 350 }, 16,
    'Unlocks Strike Fighter', 'Multi-role fighter-bomber ordnance for tactical ground strike.',
    { unlocksUnit: 'strike_fighter', attackMult: { strike_fighter: 1.12, fighter: 1.08 } }, 7),
  node('ftr_uav', 'Recon UAV', 'fighters', 'ftr_uav', 'UAV Wing', 1, 1, [],
    { components: 90, electronics: 130, rare: 35, money: 250 }, 14,
    'Unlocks Recon UAV', 'Unmanned persistent recon drone exposing fogged sectors.',
    { unlocksUnit: 'uav' }, 7),
  node('ftr_veteran', 'Fighter Veteran', 'fighters', 'ftr_vet', 'Fighter Veteran', 2, 2, ['ftr_air_sup'],
    { fuel: 130, electronics: 140, rare: 55, money: 430 }, 20,
    '+20% Fighter Speed & HP', 'Red-flag combat pilot tactics and EW jamming pods.',
    { hpMult: { fighter: 1.2, strike_fighter: 1.16, stealth_fighter: 1.15 }, speedMult: 1.08 }, 7),
  node('ftr_stealth_air', 'Stealth Air Superiority', 'fighters', 'ftr_sup', 'Air Superiority', 6, 3, ['ftr_air_sup', 'ftr_veteran'],
    { components: 240, fuel: 160, electronics: 240, rare: 135, money: 740 }, 30,
    'Unlocks Stealth Air Superiority', '5th-gen stealth fighter evading radar and dominating air superiority.',
    { unlocksUnit: 'stealth_fighter' }, 7),
  node('ftr_stealth_strike', 'Stealth Strike Fighter', 'fighters', 'ftr_stk', 'Strike Fighter', 6, 3, ['ftr_strike', 'ftr_veteran'],
    { components: 230, fuel: 155, electronics: 225, rare: 130, money: 710 }, 29,
    '+28% Stealth & Strike Jet Payload', 'Internal-bay precision JDAM & standoff cruise strike upgrades.',
    { attackMult: { stealth_fighter: 1.28, strike_fighter: 1.24, bomber: 1.2 } }, 7),
  node('off_fixed_wing', 'Fixed-Wing Officer Track', 'fighters', 'off_fw', 'Fixed-Wing Officer', 2, 2, ['ftr_air_sup'],
    { fuel: 110, electronics: 120, money: 410, rare: 40 }, 19,
    '+8% Fixed-Wing Wing Command', 'Squadron command upgrades enhancing Skywarden & jet sorties.',
    { unlocksOfficerId: 'skywarden', officerLevelBonus: 0.06, attackMult: { fighter: 1.08, strike_fighter: 1.08, bomber: 1.06 } },
    7, { levelDaySchedule: [2, 4, 6, 8, 10, 12, 14], isOfficerTrack: true }),

  // 6. HEAVIES
  node('hvy_bomber', 'Heavy Bomber', 'heavies', 'hvy_bmb', 'Heavy Bomber', 3, 1, [],
    { components: 190, fuel: 150, electronics: 120, rare: 55, money: 440 }, 20,
    '+24% Strategic Bomber Payload', 'Long-range carpet & precision bunker-busting avionics.',
    { attackMult: { bomber: 1.24 }, hpMult: { bomber: 1.18 } }, 7),
  node('hvy_naval_patrol', 'Naval Patrol Aircraft', 'heavies', 'hvy_npa', 'Naval Patrol', 4, 2, ['hvy_bomber'],
    { components: 170, fuel: 140, electronics: 165, rare: 65, money: 470 }, 22,
    '+25% Maritime & Bomber Recon', 'Wide-ocean radar sweeps & anti-ship Harpoon integration.',
    { visionBonus: 1, attackMult: { bomber: 1.18, cruiser: 1.12 } }, 7),
  node('hvy_awacs', 'AWACS Command Aircraft', 'heavies', 'hvy_awacs', 'AWACS', 5, 2, ['hvy_naval_patrol'],
    { components: 195, electronics: 230, rare: 105, money: 610 }, 26,
    'Unlocks AWACS Wing', 'Airborne early warning radar revealing vast theaters 3 hops away.',
    { unlocksUnit: 'awacs', visionBonus: 1 }, 7),
  node('hvy_stealth_bomber', 'Stealth Bomber', 'heavies', 'hvy_bmb', 'Heavy Bomber', 7, 3, ['hvy_bomber', 'hvy_awacs'],
    { components: 270, fuel: 185, electronics: 255, rare: 160, money: 820 }, 32,
    '+35% Stealth Strategic Bomber', 'Low-observable flying-wing payload immunity & deep penetration.',
    { attackMult: { bomber: 1.35 }, hpMult: { bomber: 1.28 } }, 7),

  // 7. NAVY
  node('nav_patrol', 'Patrol Boat', 'navy', 'nav_pat', 'Patrol Boat', 1, 1, [],
    { supplies: 90, components: 90, fuel: 70, money: 190 }, 10,
    '+14% Coastal Fleet Speed', 'Fast littoral interceptor craft.',
    { speedMult: 1.05, attackMult: { corvette: 1.1 } }, 7),
  node('nav_corvette', 'Corvette Fleet', 'navy', 'nav_corv', 'Corvette', 1, 1, ['nav_patrol'],
    { components: 135, fuel: 90, electronics: 80, money: 260 }, 14,
    '+18% Corvette HP & Torpedoes', 'Stealth hull shaping and anti-submarine radar for Corvettes.',
    { hpMult: { corvette: 1.18 }, attackMult: { corvette: 1.18 } }, 7),
  node('nav_frigate', 'Guided-Missile Frigate', 'navy', 'nav_frig', 'Frigate', 2, 2, ['nav_corvette'],
    { components: 175, fuel: 110, electronics: 120, rare: 40, money: 360 }, 18,
    'Unlocks Frigate & Fleet AA', 'Vertical-launch sea-sparrow air umbrella protecting fleets.',
    { unlocksUnit: 'frigate', hpMult: { frigate: 1.15, corvette: 1.12 }, attackMult: { frigate: 1.1 } }, 7),
  node('nav_destroyer', 'Aegis Destroyer', 'navy', 'nav_dest', 'Destroyer', 2, 2, ['nav_corvette'],
    { components: 210, fuel: 125, electronics: 145, rare: 55, money: 440 }, 20,
    'Unlocks Aegis Destroyer', 'Multi-mission phased-array surface combatant sensors.',
    { unlocksUnit: 'destroyer', attackMult: { destroyer: 1.12, cruiser: 1.15 } }, 7),
  node('nav_heli_carrier', 'Helicopter Carrier', 'navy', 'nav_lhd', 'Heli Carrier', 2, 2, ['nav_corvette'],
    { components: 230, fuel: 140, electronics: 135, rare: 60, money: 480 }, 22,
    '+22% Amphibious Fleet HP', 'Expeditionary aviation deck boosting naval survivability.',
    { hpMult: { cruiser: 1.22, destroyer: 1.16, carrier: 1.18 } }, 7),
  node('nav_cruiser', 'Missile Cruiser', 'navy', 'nav_cruis', 'Cruiser', 3, 3, ['nav_destroyer'],
    { components: 250, fuel: 150, electronics: 175, rare: 80, money: 560 }, 25,
    '+26% Cruiser Heavy Salvo', 'Heavy VLS sea-skimming anti-ship & shore bombardment.',
    { attackMult: { cruiser: 1.26 }, hpMult: { cruiser: 1.24 } }, 7),
  node('nav_carrier', 'Aircraft Carrier', 'navy', 'nav_cvn', 'Aircraft Carrier', 4, 3, ['nav_heli_carrier', 'nav_cruiser'],
    { components: 340, fuel: 200, electronics: 220, rare: 135, money: 780 }, 30,
    'Unlocks Aircraft Carrier', 'Supercarrier flagship projecting deep sea air & missile dominance.',
    { unlocksUnit: 'carrier' }, 7),
  node('off_naval', 'Naval Officer Track', 'navy', 'off_nav', 'Naval Officer', 2, 2, ['nav_corvette'],
    { components: 155, fuel: 110, electronics: 100, money: 400, rare: 35 }, 18,
    '+8% Fleet Command', 'Blue-water fleet command enhancements for Silent Current.',
    { unlocksOfficerId: 'silent_current', officerLevelBonus: 0.06, attackMult: { frigate: 1.08, destroyer: 1.08, cruiser: 1.08, carrier: 1.06 } },
    7, { levelDaySchedule: [2, 4, 6, 8, 10, 12, 14], isOfficerTrack: true }),

  // 8. SUBMARINES
  node('sub_attack', 'Attack Submarine', 'submarines', 'sub_atk', 'Attack Sub', 1, 1, [],
    { components: 150, fuel: 95, electronics: 105, rare: 35, money: 310 }, 15,
    '+18% Submarine Torpedo Strike', 'Acoustic anechoic tiles and heavyweight wire torpedoes.',
    { attackMult: { submarine: 1.18 }, hpMult: { submarine: 1.15 } }, 7),
  node('sub_veteran', 'Submarine Veteran', 'submarines', 'sub_vet', 'Sub Veteran', 1, 2, ['sub_attack'],
    { fuel: 110, electronics: 135, rare: 55, money: 390 }, 18,
    '+24% Silent Running & HP', 'Ultra-quiet pumpjet propulsion & wolfpack evasion.',
    { hpMult: { submarine: 1.24, ssbn: 1.2 }, attackMult: { submarine: 1.18 } }, 7),
  node('sub_ballistic', 'Ballistic Missile Submarine', 'submarines', 'sub_ssbn', 'SSBN Sub', 5, 3, ['sub_attack', 'sub_veteran'],
    { components: 260, fuel: 160, electronics: 225, rare: 155, money: 760 }, 30,
    'Unlocks Ballistic Missile Sub', 'Nuclear-powered SLBM submarine delivering stealth strategic strikes.',
    { unlocksUnit: 'ssbn' }, 7),

  // 9. MISSILES
  node('msl_guided', 'Guided Missiles', 'missiles', 'msl_wmd', 'Strategic Warheads', 1, 1, [],
    { supplies: 110, fuel: 90, electronics: 110, rare: 35, money: 290 }, 14,
    'Unlocks Precision Guidance', 'Optical & inertial guidance calibration for Missile Silos.',
    { unlocksMissile: 'conventional' }, 5),
  node('msl_ballistic', 'Ballistic Missile', 'missiles', 'msl_tbm', 'Delivery Systems', 2, 2, ['msl_guided'],
    { supplies: 140, fuel: 130, electronics: 145, rare: 60, money: 430 }, 20,
    'Unlocks Ballistic Missile', 'Supersonic 6-hop ballistic salvo penetrating weak air cover.',
    { unlocksMissile: 'ballistic' }, 5),
  node('msl_cruise', 'Cruise Missile', 'missiles', 'msl_tbm', 'Delivery Systems', 3, 3, ['msl_ballistic'],
    { supplies: 160, fuel: 145, electronics: 175, rare: 75, money: 510 }, 24,
    'Unlocks Cruise Missile', '7-hop terrain-hugging precision strike targeting fortified cities.',
    { unlocksMissile: 'cruise' }, 5),
  node('msl_chemical', 'Chemical Warhead', 'missiles', 'msl_wmd', 'Strategic Warheads', 3, 2, ['msl_guided'],
    { supplies: 170, electronics: 150, rare: 95, money: 520 }, 24,
    'Unlocks Chemical Warhead', 'Area-denial aerosol payload inflicting heavy morale & garrison loss.',
    { unlocksMissile: 'chemical' }, 3),
  node('msl_nuclear', 'Nuclear Warhead', 'missiles', 'msl_wmd', 'Strategic Warheads', 5, 3, ['msl_chemical'],
    { supplies: 220, fuel: 180, electronics: 220, rare: 165, money: 780 }, 30,
    'Unlocks Nuclear Warheads', 'Fission strategic warheads launchable from Lv.2+ Silos & SSBNs.',
    { unlocksMissile: 'nuclear', unlocksNuclear: true }, 3),
  node('msl_icbm', 'ICBM Program', 'missiles', 'msl_wmd', 'Strategic Warheads', 6, 4, ['msl_nuclear'],
    { supplies: 280, fuel: 240, electronics: 280, rare: 220, money: 1050 }, 36,
    'Unlocks ICBM Strike', '18-hop thermonuclear intercontinental deterrent reaching any city.',
    { unlocksMissile: 'icbm', unlocksNuclear: true }, 3),

  // 10. ELITE
  node('elt_loitering', 'Elite Loitering Munitions', 'elite', 'elt_uav', 'Loitering & UGV', 1, 1, [],
    { electronics: 125, rare: 45, components: 80, money: 290 }, 15,
    '+20% UAV & Artillery Lethality', 'Autonomous hunter-killer drones amplifying artillery precision.',
    { attackMult: { uav: 1.25, artillery: 1.15, towed_artillery: 1.15 } }, 5),
  node('elt_attack_heli', 'Elite Attack Helicopter', 'elite', 'elt_heli', 'Elite Air', 2, 2, ['elt_loitering'],
    { components: 180, electronics: 150, rare: 70, money: 460 }, 20,
    '+25% Rotary Anti-Armor Strike', 'Stealth-shrouded elite attack rotorcraft avionics.',
    { attackMult: { attack_heli: 1.25, gunship: 1.22 } }, 5),
  node('elt_aip_sub', 'Elite AIP Submarine', 'elite', 'elt_sub', 'Elite Naval', 2, 2, ['elt_loitering'],
    { components: 190, electronics: 165, rare: 80, money: 490 }, 22,
    '+26% AIP Silent Torpedoes', 'Air-independent propulsion increasing stealth submarine lethality.',
    { attackMult: { submarine: 1.26, ssbn: 1.2 }, hpMult: { submarine: 1.15 } }, 5),
  node('elt_ugv', 'Elite Unmanned Ground Vehicle', 'elite', 'elt_uav', 'Loitering & UGV', 2, 2, ['elt_loitering'],
    { components: 160, electronics: 160, rare: 65, money: 430 }, 19,
    '+18% Infantry & SpecOps HP', 'Armed autonomous mule & UGV support teams.',
    { hpMult: { infantry: 1.18, special_forces: 1.22, mechanized: 1.15, naval_infantry: 1.15 } }, 5),
  node('elt_tank', 'Elite Main Battle Tank', 'elite', 'elt_armor', 'Elite Armor', 3, 3, ['elt_ugv'],
    { components: 250, fuel: 140, electronics: 175, rare: 95, money: 610 }, 25,
    '+28% Next-Gen Armor Firepower', 'Autoloaded active-protection MBT supremacy package.',
    { attackMult: { tank: 1.28, tank_destroyer: 1.2 }, hpMult: { tank: 1.22 } }, 5),
  node('elt_railgun', 'Elite Electromagnetic Railgun', 'elite', 'elt_armor', 'Elite Armor', 3, 3, ['elt_ugv', 'elt_aip_sub'],
    { components: 230, electronics: 225, rare: 120, money: 640 }, 26,
    '+28% Artillery & Cruiser Salvos', 'Hypervelocity kinetic barrels penetrating heavy armor & bunkers.',
    { attackMult: { artillery: 1.25, destroyer: 1.24, cruiser: 1.28, theater_defense: 1.2 } }, 5),
  node('elt_bomber', 'Elite Strategic Bomber', 'elite', 'elt_heli', 'Elite Air', 4, 4, ['elt_attack_heli', 'elt_railgun'],
    { components: 270, fuel: 190, electronics: 230, rare: 135, money: 750 }, 29,
    '+30% Strategic Air Strike', 'Penetrating hypersonic cruise racks for heavy bombers.',
    { attackMult: { bomber: 1.3, strike_fighter: 1.2, stealth_fighter: 1.2 } }, 5),

  // 11. LOADOUTS
  node('loadout_medical', 'Medical Care', 'loadouts', 'ld_med', 'Medical Care', 1, 1, [],
    { supplies: 130, manpower: 40, money: 220 }, 12,
    'Unlocks Medical Care Loadout', 'Equips armies with field surgical recovery (+5.5 HP/h).',
    { unlocksLoadout: 'medical_care' }, 1, { levelDaySchedule: [1] }),
  node('loadout_engineering', 'Engineering Teams', 'loadouts', 'ld_eng', 'Engineering Teams', 2, 2, ['loadout_medical'],
    { supplies: 150, components: 115, electronics: 65, money: 340 }, 17,
    'Unlocks Engineering Loadout', '+12% movement speed & 25% bunker bypass on assault.',
    { unlocksLoadout: 'engineering_teams', speedMult: 1.05 }, 1, { levelDaySchedule: [2] }),
  node('loadout_crew', 'Crew Training', 'loadouts', 'ld_crew', 'Crew Training', 3, 3, ['loadout_engineering'],
    { supplies: 180, electronics: 135, rare: 50, money: 460 }, 22,
    'Unlocks Crew Training Loadout', 'Combat gunnery drills granting +16% attack & +10% defense.',
    { unlocksLoadout: 'crew_training' }, 1, { levelDaySchedule: [3] }),
  node('loadout_heavy', 'Heavy Loadouts', 'loadouts', 'ld_heavy', 'Heavy Loadouts', 3, 3, ['loadout_engineering'],
    { components: 210, supplies: 170, rare: 75, money: 510 }, 24,
    'Unlocks Heavy Loadout', 'Modular up-armor & extra ammunition (+24% ATK, +22% DEF).',
    { unlocksLoadout: 'heavy_loadouts' }, 1, { levelDaySchedule: [3] }),
];

export const TECH_MAP: Record<string, TechNode> = Object.fromEntries(
  TECH_NODES.map((t) => [t.id, t])
);

// ============================================================================
// STAGE U2: MILITARY DOCTRINES (European = 0-day baseline, transcribed chart)
// ============================================================================
export interface DoctrineUnitBonus {
  hpMult?: number;
  hpFlat?: number;
  speedMult?: number;
  vsInfantryMult?: number;
  vsArmorMult?: number;
  vsHeliMult?: number;
  vsAirMult?: number;
  vsAirAndHeliMult?: number;
}

export interface MilitaryDoctrineDef {
  id: MilitaryDoctrine;
  label: string;
  shortLabel: string;
  tagline: string;
  earlyTechIds: string[];
  unlockOffsets: Record<string, number[]>;
  unitBonuses: Partial<Record<UnitType, DoctrineUnitBonus>>;
}

export const DOCTRINE_CONFIG: Record<MilitaryDoctrine, MilitaryDoctrineDef> = {
  western: {
    id: 'western',
    label: 'Western Doctrine',
    shortLabel: 'Western',
    tagline: 'Recon vanguard, Theater Defense, Attack Helicopters & AWACS supremacy.',
    earlyTechIds: ['arm_recon', 'sup_theater_defense', 'heli_attack', 'hvy_awacs', 'inf_airborne'],
    unlockOffsets: {
      inf_motorized: [0, 0, 0, 1, 1, 2, 2],
      inf_mechanized: [1, 1, 2, 2, 2, 2, 2],
      inf_airborne: [0, -1, -2, -2, -2, -2, -2],
      inf_special_forces: [1, 1, 2, 2, 3, 3, 3],
      arm_recon: [-2, -2, -2, -4, -4, -6, -6],
      arm_mbt: [1, 1, 1, 2, 2, 2, 3],
      arm_td: [1, 1, 1, 2, 2, 2, 3],
      sup_mobile_arty: [0, 1, 1, 2, 2, 2, 2],
      sup_theater_defense: [-1, -1, -1, -2, 0, -3, -3],
      heli_attack: [-2, -2, -4, -4, -4, -4, -4],
      ftr_air_sup: [0, 0, -2, -2, -2, -2, -2],
      ftr_strike: [2, 2, 2, 4, 4, 4, 4],
      hvy_awacs: [-2, -2, -2, -2, -2, -3, -3],
      off_infantry: [0, 1, 1, 2, 3, 3, 2],
      off_airborne: [-2, -2, -1, -2, -2, -1, -2],
      off_tank: [1, 0, -2, -3, -3, -3, -3],
      off_rotary: [-1, 0, 0, 1, 1, 1, 2],
      off_fixed_wing: [2, 1, 1, -2, -2, -2, -2],
      off_naval: [0, 1, 1, 0, 2, 1, 0],
    },
    unitBonuses: {
      naval_infantry: { hpMult: 1.15, speedMult: 1.1 },
      recon: { hpFlat: 3 },
      tank: { hpMult: 1.1 },
      attack_heli: { vsArmorMult: 1.2 },
      fighter: { vsAirAndHeliMult: 1.1 },
      bomber: { vsInfantryMult: 1.2, hpFlat: 3 },
    },
  },
  european: {
    id: 'european',
    label: 'European Doctrine',
    shortLabel: 'European',
    tagline: 'Balanced baseline research with Mechanized Infantry, Tank Destroyers & Strike Jets.',
    earlyTechIds: ['inf_mechanized', 'arm_td', 'ftr_strike', 'sup_mobile_aa', 'sup_mobile_arty'],
    unlockOffsets: {},
    unitBonuses: {
      mechanized: { vsInfantryMult: 1.25, speedMult: 1.1 },
      tank: { vsInfantryMult: 1.1 },
      tank_destroyer: { vsArmorMult: 1.05, hpFlat: 3 },
      artillery: { vsInfantryMult: 1.05, hpMult: 1.2 },
      mobile_aa: { vsHeliMult: 1.2 },
      strike_fighter: { hpMult: 1.2 },
    },
  },
  eastern: {
    id: 'eastern',
    label: 'Eastern Doctrine',
    shortLabel: 'Eastern',
    tagline: 'Massed Main Battle Tanks, Mobile SAM umbrellas, Artillery & Gunship waves.',
    earlyTechIds: ['arm_mbt', 'sup_mobile_sam', 'heli_gunship', 'inf_motorized', 'sup_towed_arty'],
    unlockOffsets: {
      inf_motorized: [0, 0, -1, -1, -2, -2, -2],
      inf_mechanized: [1, 1, 2, 2, 2, 2, 2],
      inf_airborne: [0, 2, 2, 2, 2, 2, 3],
      inf_special_forces: [-1, -1, -2, -2, -3, -3, -3],
      arm_recon: [-1, -1, -1, -2, -2, -3, -3],
      arm_mbt: [-1, -1, -2, -2, -2, -2, -2],
      arm_td: [2, 2, 2, 4, 4, 4, 5],
      sup_towed_arty: [0, 0, -1, -1, -2, -2, -2],
      sup_mobile_arty: [-1, -1, -1, -2, -2, -2, -2],
      sup_mobile_sam: [-1, -1, -2, -2, -2, -3, -3],
      sup_theater_defense: [1, 2, 2, 2, 0, 0, 0],
      heli_gunship: [-1, -1, -1, -2, -2, -2, -2],
      ftr_air_sup: [0, 0, 2, 2, 2, 2, 2],
      ftr_strike: [1, 1, 1, 2, 2, 2, -2],
      hvy_bomber: [1, 1, 1, 2, 2, 3, 3],
      off_infantry: [0, 0, 0, 0, 0, -1, -2],
      off_airborne: [1, 0, 0, -1, -1, -1, -1],
      off_tank: [-1, -1, -2, -3, -2, 0, 0],
      off_fixed_wing: [1, 1, 1, 0, 1, 1, 2],
      off_naval: [0, 0, 0, 0, 1, 2, 0],
    },
    unitBonuses: {
      special_forces: { vsInfantryMult: 1.1 },
      tank: { vsArmorMult: 1.05, speedMult: 1.1 },
      towed_artillery: { vsArmorMult: 1.2 },
      sam: { vsAirMult: 1.2 },
    },
  },
};

export const DOCTRINE_LIST: MilitaryDoctrineDef[] = [
  DOCTRINE_CONFIG.western,
  DOCTRINE_CONFIG.european,
  DOCTRINE_CONFIG.eastern,
];

export function getTechMaxLevel(techId: string): number {
  return TECH_MAP[techId]?.maxLevel ?? 1;
}

export function getNationTechLevel(nation: Pick<NationState, 'tech'> | undefined, techId: string): number {
  if (!nation) return 0;
  const explicit = nation.tech.levels?.[techId];
  if (typeof explicit === 'number' && explicit > 0) return explicit;
  return nation.tech.unlocked.includes(techId) ? 1 : 0;
}

export function getEffectiveTechUnlockDay(
  techId: string,
  targetLevel = 1,
  doctrine: MilitaryDoctrine = 'european'
): number {
  const nodeDef = TECH_MAP[techId];
  if (!nodeDef) return 1;
  const lvlIdx = Math.max(0, targetLevel - 1);
  const schedule = nodeDef.levelDaySchedule ?? makeLevelSchedule(nodeDef.unlockDay, getTechMaxLevel(techId));
  const baselineDay = schedule[lvlIdx] ?? nodeDef.unlockDay + lvlIdx * 2;
  const offsetArr = DOCTRINE_CONFIG[doctrine]?.unlockOffsets[techId];
  const delta = offsetArr ? offsetArr[Math.min(offsetArr.length - 1, lvlIdx)] ?? 0 : 0;
  return Math.max(1, baselineDay + delta);
}

export function getTechLevelCost(techId: string, targetLevel = 1): Partial<Resources> {
  const nodeDef = TECH_MAP[techId];
  if (!nodeDef) return {};
  const scale = 1 + Math.max(0, targetLevel - 1) * 0.35;
  const out: Partial<Resources> = {};
  for (const [k, v] of Object.entries(nodeDef.cost)) {
    if (typeof v === 'number' && v > 0) {
      out[k as ResourceKey] = Math.round(v * scale);
    }
  }
  return out;
}

export function getTechLevelSec(techId: string, targetLevel = 1): number {
  const nodeDef = TECH_MAP[techId];
  if (!nodeDef) return 12;
  const scale = 1 + Math.max(0, targetLevel - 1) * 0.25;
  return Math.round(nodeDef.researchSec * scale);
}

export function getDoctrineEarlyTechIds(doctrine: MilitaryDoctrine = 'european'): string[] {
  return DOCTRINE_CONFIG[doctrine]?.earlyTechIds ?? DOCTRINE_CONFIG.european.earlyTechIds;
}

export function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function stepSeededRng(state: { rngState: number }): number {
  let a = (state.rngState | 0) + 0x6d2b79f5;
  a |= 0;
  state.rngState = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
