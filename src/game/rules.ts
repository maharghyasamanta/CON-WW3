import {
  BUILDING_DEFS,
  DOCTRINE_CONFIG,
  HEALING_RATES_PER_DAY,
  LOADOUT_DEFS,
  MARKET_BASE_PRICES,
  MARKET_LOT_SIZE,
  MARKET_SPREAD,
  MAX_RESEARCH_SLOTS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  RESOURCE_KEYS,
  RIVER_CROSSING_MODIFIER,
  TECH_MAP,
  TECH_NODES,
  TERRAIN_MODIFIERS,
  UNIT_DEFS,
  emptyResources,
  getEffectiveTechUnlockDay,
  getFactionDef,
  getNationTechLevel,
  getTechLevelCost,
  getTechMaxLevel,
} from './mapData';
import { getOfficerBonusValue, getOfficerDef } from './officers';
import {
  BuildingType,
  Domain,
  FactionId,
  GameState,
  GlobalRankingEntry,
  LoadoutId,
  MarketState,
  MilitaryDoctrine,
  MissileKind,
  NationState,
  OfficerBonusKind,
  ProvinceDef,
  ProvinceState,
  Resources,
  SpectatorResultRow,
  TradeableResourceKey,
  UnitEntity,
  UnitType,
} from './types';

export function areCoalitionAllies(state: GameState | undefined, a: FactionId, b: FactionId): boolean {
  if (!state || a === b || a === NEUTRAL_FACTION_ID || b === NEUTRAL_FACTION_ID) return false;
  return state.nations[a]?.diplomacy[b] === 'coalition' || state.nations[b]?.diplomacy[a] === 'coalition';
}

export function isTeamUpActive(state: GameState | undefined): boolean {
  return Boolean(state && (state.peaceTimerSec ?? 0) > 0);
}

export function getTeamUpRemainingSec(state: GameState | undefined): number {
  return Math.max(0, Math.ceil(state?.peaceTimerSec ?? 0));
}

export function getOfficerBonusAtProvince(
  state: GameState | undefined,
  owner: FactionId,
  provinceId: string | undefined,
  bonusKind: OfficerBonusKind
): number {
  if (!state || !provinceId || !state.officers) return 0;
  let bonus = 0;
  for (const off of state.officers) {
    if (off.owner !== owner || off.provinceId !== provinceId) continue;
    const def = getOfficerDef(off.id);
    if (def && def.bonusKind === bonusKind) {
      bonus += getOfficerBonusValue(off);
    }
  }
  return bonus;
}

export function getTechModifiers(nation: NationState) {
  const attackMult: Record<string, number> = {};
  const hpMult: Record<string, number> = {};
  const unlockedUnits = new Set<UnitType>();
  const unlockedMissiles = new Set<MissileKind>(['conventional']);
  const unlockedLoadouts = new Set<LoadoutId>(['standard']);
  let incomeMult = 1;
  let speedMult = 1;
  let fortBonus = 0;
  let visionBonus = 0;
  let unlocksNuclear = false;

  for (const node of TECH_NODES) {
    const lvl = getNationTechLevel(nation, node.id);
    if (lvl <= 0) continue;
    const e = node.effects;
    const extraLevels = Math.max(0, lvl - 1);
    const stepAtk = node.levelStepAtk ?? 0.06;
    const stepHp = node.levelStepHp ?? 0.06;

    if (e.incomeMult) incomeMult *= e.incomeMult + extraLevels * 0.03;
    if (e.speedMult) speedMult *= e.speedMult + extraLevels * 0.015;
    if (e.fortBonus) fortBonus += e.fortBonus + extraLevels * 0.025;
    if (e.visionBonus) visionBonus += e.visionBonus;
    if (e.unlocksUnit) {
      unlockedUnits.add(e.unlocksUnit);
      if (extraLevels > 0) {
        attackMult[e.unlocksUnit] = (attackMult[e.unlocksUnit] ?? 1) * (1 + extraLevels * stepAtk);
        hpMult[e.unlocksUnit] = (hpMult[e.unlocksUnit] ?? 1) * (1 + extraLevels * stepHp);
      }
    }
    if (e.unlocksMissile) unlockedMissiles.add(e.unlocksMissile);
    if (e.unlocksLoadout) unlockedLoadouts.add(e.unlocksLoadout);
    if (e.unlocksNuclear) unlocksNuclear = true;
    if (e.attackMult) {
      for (const [k, v] of Object.entries(e.attackMult)) {
        attackMult[k] = (attackMult[k] ?? 1) * (v + extraLevels * stepAtk);
      }
    }
    if (e.hpMult) {
      for (const [k, v] of Object.entries(e.hpMult)) {
        hpMult[k] = (hpMult[k] ?? 1) * (v + extraLevels * stepHp);
      }
    }
  }

  return {
    attackMult,
    hpMult,
    incomeMult,
    speedMult,
    fortBonus,
    visionBonus,
    unlockedUnits,
    unlockedMissiles,
    unlockedLoadouts,
    unlocksNuclear,
  };
}

const INFANTRY_CLASS: Set<UnitType> = new Set(['infantry', 'mechanized', 'naval_infantry', 'special_forces']);
const ARMOR_CLASS: Set<UnitType> = new Set(['tank', 'tank_destroyer', 'recon', 'mechanized']);
const HELI_CLASS: Set<UnitType> = new Set(['gunship', 'attack_heli']);
const FIXED_AIR_CLASS: Set<UnitType> = new Set(['fighter', 'strike_fighter', 'bomber', 'stealth_fighter', 'awacs', 'uav']);

export function getDoctrineUnitStats(doctrine: MilitaryDoctrine | undefined, unitType: UnitType) {
  const cfg = DOCTRINE_CONFIG[doctrine ?? 'european']?.unitBonuses[unitType];
  return {
    hpMult: cfg?.hpMult ?? 1,
    hpFlat: cfg?.hpFlat ?? 0,
    speedMult: cfg?.speedMult ?? 1,
  };
}

export function getDoctrineAttackMult(
  doctrine: MilitaryDoctrine | undefined,
  attackerType: UnitType,
  defenderType: UnitType
): number {
  const bonus = DOCTRINE_CONFIG[doctrine ?? 'european']?.unitBonuses[attackerType];
  if (!bonus) return 1;
  let mult = 1;
  if (bonus.vsInfantryMult && INFANTRY_CLASS.has(defenderType)) mult *= bonus.vsInfantryMult;
  if (bonus.vsArmorMult && ARMOR_CLASS.has(defenderType)) mult *= bonus.vsArmorMult;
  if (bonus.vsHeliMult && HELI_CLASS.has(defenderType)) mult *= bonus.vsHeliMult;
  if (bonus.vsAirMult && FIXED_AIR_CLASS.has(defenderType)) mult *= bonus.vsAirMult;
  if (bonus.vsAirAndHeliMult && (FIXED_AIR_CLASS.has(defenderType) || HELI_CLASS.has(defenderType))) {
    mult *= bonus.vsAirAndHeliMult;
  }
  return mult;
}

export function canAfford(resources: Resources, cost: Partial<Resources>): boolean {
  for (const key of RESOURCE_KEYS) {
    if ((resources[key] ?? 0) < (cost[key] ?? 0)) return false;
  }
  return true;
}

export function deductCost(resources: Resources, cost: Partial<Resources>): Resources {
  const next = { ...resources };
  for (const key of RESOURCE_KEYS) {
    next[key] = Math.max(0, (next[key] ?? 0) - (cost[key] ?? 0));
  }
  return next;
}

export function getBuildingCost(type: BuildingType, currentLevel: number): Partial<Resources> {
  const def = BUILDING_DEFS[type];
  const scale = 1 + currentLevel * 0.55;
  return {
    money: Math.round(def.baseCostMoney * scale),
    supplies: Math.round(def.baseCostSupplies * scale),
    components: Math.round(def.baseCostComponents * scale),
  };
}

export function getMarketBuyCost(
  market: MarketState,
  resource: TradeableResourceKey,
  amount = MARKET_LOT_SIZE
): number {
  const unitPrice = market.prices[resource] ?? MARKET_BASE_PRICES[resource];
  return Math.max(10, Math.round(unitPrice * (1 + MARKET_SPREAD) * amount));
}

export function getMarketSellValue(
  market: MarketState,
  resource: TradeableResourceKey,
  amount = MARKET_LOT_SIZE
): number {
  const unitPrice = market.prices[resource] ?? MARKET_BASE_PRICES[resource];
  return Math.max(8, Math.round(unitPrice * (1 - MARKET_SPREAD) * amount));
}

export function getProvinceIncomePerHour(
  def: ProvinceDef,
  pState: ProvinceState,
  nation: NationState | undefined,
  state?: GameState
): Resources {
  const industryMult = 1 + (pState.buildings.industry ?? 0) * 0.32 + (pState.buildings.local_industry ?? 0) * 0.18;
  const recruitMult = 1 + (pState.buildings.recruiting ?? 0) * 0.25;
  const techMult = nation ? getTechModifiers(nation).incomeMult : 1;
  const moraleRatio = pState.maxHp > 0 ? Math.max(0, Math.min(1, pState.hp / pState.maxHp)) : 1;
  const moraleMult = 0.45 + 0.55 * moraleRatio;
  const econOfficerBonus = getOfficerBonusAtProvince(state, pState.owner, pState.id, 'economy');
  const mult = industryMult * techMult * moraleMult * (1 + econOfficerBonus) * 0.28;

  return {
    supplies: (def.baseIncome.supplies ?? 0) * mult,
    components: (def.baseIncome.components ?? 0) * mult,
    fuel: (def.baseIncome.fuel ?? 0) * mult,
    electronics: (def.baseIncome.electronics ?? 0) * mult,
    rare: (def.baseIncome.rare ?? 0) * mult,
    manpower: (def.baseIncome.manpower ?? 0) * mult * recruitMult,
    money: (def.baseIncome.money ?? 0) * mult,
  };
}

export function getProvinceHealingPerDay(
  state: GameState | undefined,
  pState: ProvinceState | undefined,
  unitOwner: FactionId,
  domain: Domain = 'land'
): number {
  if (!pState || pState.underAttackTimer > 0) return 0;
  const pDef = PROVINCE_MAP[pState.id];
  if (!pDef || pDef.isSea) return 0;
  const isOwn = pState.owner === unitOwner;
  const isCoalition = !isOwn && areCoalitionAllies(state, pState.owner, unitOwner);
  if (!isOwn && !isCoalition) return 0;

  let hpPerDay = HEALING_RATES_PER_DAY.cityBase;
  hpPerDay += (pState.buildings.hospital ?? 0) * HEALING_RATES_PER_DAY.hospitalPerLevel;
  if ((pState.buildings.fort ?? 0) > 0) {
    hpPerDay += HEALING_RATES_PER_DAY.fortBonus;
  }
  if (domain === 'sea' && (pState.buildings.navalbase ?? 0) > 0) {
    hpPerDay += HEALING_RATES_PER_DAY.basePortOrAirbase;
  }
  if (domain === 'air' && (pState.buildings.airbase ?? 0) > 0) {
    hpPerDay += HEALING_RATES_PER_DAY.basePortOrAirbase;
  }

  return isCoalition ? hpPerDay * HEALING_RATES_PER_DAY.coalitionAlliedShare : hpPerDay;
}

export function getProvinceHealingPerHour(
  state: GameState | undefined,
  pState: ProvinceState | undefined,
  unitOwner: FactionId,
  domain: Domain = 'land'
): number {
  return getProvinceHealingPerDay(state, pState, unitOwner, domain) / 24;
}

export function getNationIncomePerHour(state: GameState, factionId: FactionId): Resources {
  const total = emptyResources();
  const nation = state.nations[factionId];
  for (const pState of Object.values(state.provinces)) {
    if (pState.owner !== factionId) continue;
    const def = PROVINCE_MAP[pState.id];
    if (!def || def.isSea) continue;
    const inc = getProvinceIncomePerHour(def, pState, nation, state);
    for (const key of RESOURCE_KEYS) {
      total[key] += inc[key];
    }
  }
  return total;
}

export function getVictoryPoints(state: GameState, factionId: FactionId): number {
  let vp = 0;
  for (const pState of Object.values(state.provinces)) {
    if (pState.owner === factionId) {
      vp += PROVINCE_MAP[pState.id]?.vpValue ?? 0;
    }
  }
  return vp;
}

export function getCoalitionVictoryPoints(state: GameState, factionId: FactionId): number {
  const nation = state.nations[factionId];
  let total = getVictoryPoints(state, factionId);
  if (!nation) return total;
  for (const other of PLAYABLE_FACTIONS) {
    if (other === factionId) continue;
    if (nation.diplomacy[other] === 'coalition') {
      total += getVictoryPoints(state, other);
    }
  }
  return total;
}

export function getGlobalRankings(state: GameState): GlobalRankingEntry[] {
  const playerNation = state.nations[state.playerFaction];
  return PLAYABLE_FACTIONS.map((fid) => {
    const nation = state.nations[fid];
    return {
      factionId: fid,
      vp: getVictoryPoints(state, fid),
      coalitionVp: getCoalitionVictoryPoints(state, fid),
      provinces: getProvinceCount(state, fid),
      units: state.units.filter((u) => u.owner === fid && u.hp > 0).length,
      destroyed: nation?.unitsDestroyed ?? 0,
      lost: nation?.unitsLost ?? 0,
      techs: nation?.tech.unlocked.length ?? 0,
      botId: nation?.botId,
      statusVsPlayer: fid === state.playerFaction ? 'coalition' : playerNation?.diplomacy[fid] ?? 'peace',
    };
  }).sort((a, b) => b.vp - a.vp || b.provinces - a.provinces);
}

export function getProvinceCount(state: GameState, factionId: FactionId): number {
  let count = 0;
  for (const pState of Object.values(state.provinces)) {
    if (pState.owner === factionId && !PROVINCE_MAP[pState.id]?.isSea) {
      count += 1;
    }
  }
  return count;
}

export function canUnitEnter(domain: Domain, target: ProvinceDef): boolean {
  if (domain === 'air') return true;
  if (domain === 'sea') return Boolean(target.isSea || target.isCoastal);
  return !target.isSea;
}

export const AIRLIFT_BASE_RANGE_DEG = 22;
export const AIRLIFT_RANGE_PER_LEVEL_DEG = 6;

let cachedLandComponents: { compById: Map<string, number>; mainlandComp: number } | null = null;

function getLandComponents(): { compById: Map<string, number>; mainlandComp: number } {
  if (cachedLandComponents) return cachedLandComponents;
  const compById = new Map<string, number>();
  const compSize = new Map<number, number>();
  let nextComp = 1;
  for (const def of PROVINCE_DEFS) {
    if (def.isSea || compById.has(def.id)) continue;
    const compId = nextComp++;
    const queue = [def.id];
    compById.set(def.id, compId);
    let count = 0;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      count += 1;
      const curDef = PROVINCE_MAP[cur];
      if (!curDef) continue;
      for (const nid of curDef.neighbors) {
        const nDef = PROVINCE_MAP[nid];
        if (!nDef || nDef.isSea || compById.has(nid)) continue;
        compById.set(nid, compId);
        queue.push(nid);
      }
    }
    compSize.set(compId, count);
  }
  let mainlandComp = 1;
  let maxSize = -1;
  for (const [cid, sz] of compSize.entries()) {
    if (sz > maxSize) {
      maxSize = sz;
      mainlandComp = cid;
    }
  }
  cachedLandComponents = { compById, mainlandComp };
  return cachedLandComponents;
}

export function isSameLandmass(aId: string, bId: string): boolean {
  const { compById } = getLandComponents();
  const ca = compById.get(aId);
  const cb = compById.get(bId);
  return ca !== undefined && cb !== undefined && ca === cb;
}

export function isIslandProvince(provinceId: string): boolean {
  const def = PROVINCE_MAP[provinceId];
  if (!def || def.isSea) return false;
  const { compById, mainlandComp } = getLandComponents();
  const comp = compById.get(provinceId);
  return comp !== undefined && comp !== mainlandComp;
}

export interface AirfieldLookupState {
  provinces: Record<string, { buildings?: Partial<Record<BuildingType, number>> | null } | undefined>;
}

export function hasAirfield(state: AirfieldLookupState | undefined, provinceId: string): boolean {
  return Boolean(state && (state.provinces[provinceId]?.buildings?.airbase ?? 0) > 0);
}

export function getAirfieldRangeDeg(level: number): number {
  if (level <= 0) return 0;
  return AIRLIFT_BASE_RANGE_DEG + Math.max(0, level - 1) * AIRLIFT_RANGE_PER_LEVEL_DEG;
}

export function isAirliftEdge(fromId: string, toId: string): boolean {
  const a = PROVINCE_MAP[fromId];
  const b = PROVINCE_MAP[toId];
  if (!a || !b || a.isSea || b.isSea || fromId === toId) return false;
  return !a.neighbors.includes(toId);
}

export function getProvinceDistDeg(aId: string, bId: string): number {
  const a = PROVINCE_MAP[aId];
  const b = PROVINCE_MAP[bId];
  if (!a || !b) return Infinity;
  return Math.hypot(b.lat - a.lat, (b.lng - a.lng) * 0.89);
}

export function getReachableAirfieldTargets(
  fromId: string,
  state: AirfieldLookupState | undefined
): string[] {
  if (!state) return [];
  const fromDef = PROVINCE_MAP[fromId];
  if (!fromDef || fromDef.isSea) return [];
  const fromLevel = state.provinces[fromId]?.buildings?.airbase ?? 0;
  if (fromLevel <= 0) return [];
  const maxRange = getAirfieldRangeDeg(fromLevel);
  const results: string[] = [];
  for (const def of PROVINCE_DEFS) {
    if (def.isSea || def.id === fromId) continue;
    if (isSameLandmass(fromId, def.id)) continue;
    const toLevel = state.provinces[def.id]?.buildings?.airbase ?? 0;
    if (toLevel <= 0) continue;
    if (getProvinceDistDeg(fromId, def.id) <= maxRange) {
      results.push(def.id);
    }
  }
  return results;
}

export function getAirliftFailureReason(
  fromId: string,
  toId: string,
  state: AirfieldLookupState | undefined
): string | null {
  if (!state || isSameLandmass(fromId, toId)) return null;
  const fromDef = PROVINCE_MAP[fromId];
  const toDef = PROVINCE_MAP[toId];
  if (!fromDef || !toDef || fromDef.isSea || toDef.isSea) return null;

  const { compById } = getLandComponents();
  const fromComp = compById.get(fromId);
  const toComp = compById.get(toId);

  const fromCompHasAirfield = PROVINCE_DEFS.some(
    (d) => !d.isSea && compById.get(d.id) === fromComp && hasAirfield(state, d.id)
  );
  if (!fromCompHasAirfield) {
    return `Build an Airport / Airfield (Airbase) in ${fromDef.name} to airlift troops off this island`;
  }

  const toCompHasAirfield = PROVINCE_DEFS.some(
    (d) => !d.isSea && compById.get(d.id) === toComp && hasAirfield(state, d.id)
  );
  if (!toCompHasAirfield) {
    return `${toDef.name} needs an Airport / Airfield (Airbase) to receive airlifted troops`;
  }

  return `Upgrade Airfield level in ${fromDef.name} to extend airlift range to ${toDef.name}`;
}

export function getNeighborsForDomain(
  provinceId: string,
  domain: Domain,
  state?: AirfieldLookupState
): string[] {
  const def = PROVINCE_MAP[provinceId];
  if (!def) return [];
  if (domain === 'air') {
    const set = new Set<string>([...def.neighbors, ...(def.seaNeighbors ?? [])]);
    return Array.from(set);
  }
  if (domain === 'sea') {
    const set = new Set<string>(def.seaNeighbors ?? []);
    if (def.isSea) {
      for (const n of def.neighbors) set.add(n);
    }
    return Array.from(set).filter((id) => {
      const target = PROVINCE_MAP[id];
      return target && (target.isSea || target.isCoastal);
    });
  }
  const land = def.neighbors.filter((id) => {
    const target = PROVINCE_MAP[id];
    return target && !target.isSea;
  });
  if (state) {
    const airlift = getReachableAirfieldTargets(provinceId, state);
    if (airlift.length > 0) {
      return Array.from(new Set<string>([...land, ...airlift]));
    }
  }
  return land;
}

export function findRoute(
  fromId: string,
  toId: string,
  domain: Domain,
  state?: AirfieldLookupState
): string[] | null {
  if (fromId === toId) return [];
  const start = PROVINCE_MAP[fromId];
  const end = PROVINCE_MAP[toId];
  if (!start || !end || !canUnitEnter(domain, end)) return null;

  // Use airfield-to-airfield airlift edges only when crossing between disconnected landmasses (islands)
  const allowAirlift = domain === 'land' && Boolean(state) && !isSameLandmass(fromId, toId);

  const queue: string[][] = [[fromId]];
  const visited = new Set<string>([fromId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1];
    const neighbors = getNeighborsForDomain(current, domain, allowAirlift ? state : undefined);
    for (const nextId of neighbors) {
      if (visited.has(nextId)) continue;
      const nextPath = [...path, nextId];
      if (nextId === toId) {
        return nextPath.slice(1);
      }
      visited.add(nextId);
      queue.push(nextPath);
    }
  }
  return null;
}

export function canStartResearchNode(
  techId: string,
  nation: NationState,
  currentDay: number
): { ok: boolean; reason?: string; nextLevel?: number; effectiveUnlockDay?: number } {
  const node = TECH_MAP[techId];
  if (!node) return { ok: false, reason: 'Technology not found' };
  const currentLvl = getNationTechLevel(nation, techId);
  const maxLvl = getTechMaxLevel(techId);
  if (currentLvl >= maxLvl) return { ok: false, reason: `Max Lv.${maxLvl} researched` };
  if (nation.tech.activeSlots.some((s) => s.techId === techId)) {
    return { ok: false, reason: 'Currently researching' };
  }
  if (nation.tech.activeSlots.length >= MAX_RESEARCH_SLOTS) {
    return { ok: false, reason: 'Both research slots occupied (max 2)' };
  }
  const nextLevel = currentLvl + 1;
  const effectiveDay = getEffectiveTechUnlockDay(techId, nextLevel, nation.militaryDoctrine ?? 'european');
  if (currentDay < effectiveDay) {
    return {
      ok: false,
      reason: `Requires Day ${effectiveDay} for Lv.${nextLevel} (Current Day ${currentDay})`,
      nextLevel,
      effectiveUnlockDay: effectiveDay,
    };
  }
  if (currentLvl === 0) {
    for (const req of node.requires) {
      if (getNationTechLevel(nation, req) <= 0) {
        const reqName = TECH_MAP[req]?.name ?? req;
        return { ok: false, reason: `Requires ${reqName}` };
      }
    }
  }
  const levelCost = getTechLevelCost(techId, nextLevel);
  if (!canAfford(nation.resources, levelCost)) {
    return { ok: false, reason: 'Insufficient resources', nextLevel, effectiveUnlockDay: effectiveDay };
  }
  return { ok: true, nextLevel, effectiveUnlockDay: effectiveDay };
}

export function canRecruitUnit(
  unitType: UnitType,
  pState: ProvinceState,
  nation: NationState
): { ok: boolean; reason?: string } {
  const def = UNIT_DEFS[unitType];
  const prov = PROVINCE_MAP[pState.id];
  if (!def || !prov || prov.isSea) return { ok: false, reason: 'Cannot deploy at sea' };
  if (def.domain === 'sea' && !prov.isCoastal) {
    return { ok: false, reason: 'Coastal port required' };
  }
  if (def.requiresTech && !nation.tech.unlocked.includes(def.requiresTech)) {
    return {
      ok: false,
      reason: `Requires ${TECH_MAP[def.requiresTech]?.name ?? def.requiresTech} research`,
    };
  }
  if (def.requiresBuilding) {
    const lvl = pState.buildings[def.requiresBuilding.type] ?? 0;
    if (lvl < def.requiresBuilding.level) {
      return {
        ok: false,
        reason: `Requires ${BUILDING_DEFS[def.requiresBuilding.type].short} Lv.${def.requiresBuilding.level}`,
      };
    }
  }
  if (!canAfford(nation.resources, def.cost)) {
    return { ok: false, reason: 'Insufficient resources' };
  }
  return { ok: true };
}

export function getArmyCombatStats(
  unit: UnitEntity,
  nation: NationState | undefined,
  state?: GameState
) {
  const def = UNIT_DEFS[unit.type];
  const mods = nation ? getTechModifiers(nation) : null;
  const loadoutDef = LOADOUT_DEFS[unit.loadout ?? 'standard'];
  const hpRatio = unit.maxHp > 0 ? Math.max(0.25, unit.hp / unit.maxHp) : 1;
  const sizeScale = Math.max(1, unit.size ?? 1);
  const provMorale = state?.provinces[unit.provinceId]?.hp ?? 90;
  const efficiency = Math.max(
    0.55,
    Math.min(1.25, (0.65 + 0.35 * (provMorale / 100)) * (loadoutDef.attackMult * 0.5 + 0.5))
  );

  const atkTech = mods?.attackMult[unit.type] ?? 1;
  const speedTech = mods?.speedMult ?? 1;
  const docStats = getDoctrineUnitStats(nation?.militaryDoctrine, unit.type);
  const boostMult = unit.boostActive ? 1.35 : 1;

  const attack = Math.round(
    def.attack * atkTech * loadoutDef.attackMult * (0.55 + 0.45 * hpRatio) * (1 + unit.vetRank * 0.12) * Math.sqrt(sizeScale)
  );
  const defense = Math.round(
    def.defense * loadoutDef.defenseMult * (1 + unit.vetRank * 0.08) * Math.sqrt(sizeScale)
  );
  const speed = Number((def.speed * speedTech * loadoutDef.speedMult * docStats.speedMult * boostMult).toFixed(3));

  return {
    attack,
    defense,
    speed,
    efficiencyPct: Math.round(efficiency * 100),
  };
}

export function estimateEdgeTravelSec(
  fromId: string,
  toId: string,
  unit: Pick<UnitEntity, 'type' | 'loadout' | 'boostActive'>,
  nation: NationState | undefined
): number {
  const fromDef = PROVINCE_MAP[fromId];
  const toDef = PROVINCE_MAP[toId];
  if (!fromDef || !toDef) return 10;
  const uDef = UNIT_DEFS[unit.type];
  const speedTech = nation ? getTechModifiers(nation).speedMult : 1;
  const loadoutSpeed = LOADOUT_DEFS[unit.loadout ?? 'standard'].speedMult;
  const docSpeed = getDoctrineUnitStats(nation?.militaryDoctrine, unit.type).speedMult;
  const boostMult = unit.boostActive ? 1.35 : 1;

  const airliftLeg = uDef.domain === 'land' && isAirliftEdge(fromId, toId);
  const terrain = TERRAIN_MODIFIERS[toDef.terrain ?? 'plains'];
  let terrainSpeed = 1;
  if (uDef.domain === 'land' && !toDef.isSea && !airliftLeg) terrainSpeed = terrain.landSpeedMult;
  else if (uDef.domain === 'air' || airliftLeg) terrainSpeed = terrain.airSpeedMult;

  const isRiverEdge = Boolean(
    uDef.domain === 'land' &&
      !airliftLeg &&
      !fromDef.isSea &&
      !toDef.isSea &&
      (fromDef.riverCrossings?.includes(toId) || toDef.riverCrossings?.includes(fromId))
  );
  const ignoresRiver =
    unit.type === 'naval_infantry' || (nation ? getNationTechLevel(nation, 'arm_amphibious') >= 1 : false);
  const riverSpeed = isRiverEdge && !ignoresRiver ? RIVER_CROSSING_MODIFIER.speedMult : 1;

  // Airlifted land troops travel by cargo transport aircraft between airports/airfields
  const baseUnitSpeed = airliftLeg ? Math.max(2.6, uDef.speed * 2.4) : uDef.speed;
  const speed = baseUnitSpeed * speedTech * loadoutSpeed * docSpeed * terrainSpeed * riverSpeed * boostMult;
  const dLat = toDef.lat - fromDef.lat;
  const dLng = toDef.lng - fromDef.lng;
  const distDeg = Math.max(2.5, Math.hypot(dLat, dLng * 0.89));
  return distDeg / (speed * 7.5);
}

export function estimateRouteEtaSec(
  unit: UnitEntity,
  nation: NationState | undefined
): number {
  if (!unit.toProvinceId) return 0;
  const firstFrom = unit.fromProvinceId ?? unit.provinceId;
  const firstEdgeTotal = estimateEdgeTravelSec(firstFrom, unit.toProvinceId, unit, nation);
  let total = Math.max(0, firstEdgeTotal * (1 - unit.moveProgress));
  let cur = unit.toProvinceId;
  for (const next of unit.path) {
    total += estimateEdgeTravelSec(cur, next, unit, nation);
    cur = next;
  }
  return total;
}

export function computeAttackDamage(
  attacker: UnitEntity,
  defender: UnitEntity,
  attackerNation: NationState | undefined,
  defenderNation: NationState | undefined,
  defenderProvince: ProvinceState | undefined,
  state?: GameState
): number {
  const aDef = UNIT_DEFS[attacker.type];
  const dDef = UNIT_DEFS[defender.type];
  const aMods = attackerNation ? getTechModifiers(attackerNation) : null;
  const dMods = defenderNation ? getTechModifiers(defenderNation) : null;
  const aLoadout = LOADOUT_DEFS[attacker.loadout ?? 'standard'];
  const dLoadout = LOADOUT_DEFS[defender.loadout ?? 'standard'];

  const techAtk = aMods?.attackMult[attacker.type] ?? 1;
  const docMult = getDoctrineAttackMult(attackerNation?.militaryDoctrine, attacker.type, defender.type);
  const bonus = (aDef.bonusVs[defender.type] ?? 1) * docMult;
  const vetBonus = 1 + attacker.vetRank * 0.12;
  const healthFactor = 0.55 + 0.45 * (attacker.hp / Math.max(1, attacker.maxHp));
  const sizeFactor = Math.sqrt(Math.max(1, attacker.size ?? 1));

  let officerAtk = getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'attack');
  if (aDef.domain === 'sea') {
    officerAtk += getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'naval');
  } else if (aDef.domain === 'air') {
    officerAtk += getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'air');
  }
  if (attacker.type === 'artillery' || attacker.type === 'towed_artillery') {
    officerAtk += getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'range');
  }

  const defProvDef = defenderProvince ? PROVINCE_MAP[defenderProvince.id] : undefined;
  const atkProvDef = PROVINCE_MAP[attacker.fromProvinceId ?? attacker.provinceId];
  const crossingRiver = Boolean(
    aDef.domain === 'land' &&
      atkProvDef &&
      defProvDef &&
      (atkProvDef.riverCrossings?.includes(defProvDef.id) || defProvDef.riverCrossings?.includes(atkProvDef.id))
  );
  const ignoresRiver =
    attacker.type === 'naval_infantry' ||
    (attackerNation ? getNationTechLevel(attackerNation, 'arm_amphibious') >= 1 : false);
  const riverAtkMult = crossingRiver && !ignoresRiver ? RIVER_CROSSING_MODIFIER.attackMult : 1;

  const rawAttack =
    aDef.attack *
    techAtk *
    bonus *
    vetBonus *
    healthFactor *
    sizeFactor *
    aLoadout.attackMult *
    riverAtkMult *
    (1 + officerAtk);

  const fortLevel = defenderProvince?.buildings.fort ?? 0;
  const terrainDef = defProvDef && !defProvDef.isSea && dDef.domain === 'land'
    ? TERRAIN_MODIFIERS[defProvDef.terrain ?? 'plains'].defenseBonus
    : 0;
  const bypass = Math.min(0.65, aLoadout.fortBypass + (attacker.type === 'special_forces' ? 0.35 : 0));
  const officerDef = getOfficerBonusAtProvince(state, defender.owner, defenderProvince?.id, 'defense');
  const rawFortMitigation = Math.min(
    0.78,
    fortLevel * 0.14 + terrainDef * 0.55 + (dMods?.fortBonus ?? 0) + officerDef
  );
  const fortMitigation = rawFortMitigation * (1 - bypass);
  const armorFactor = 1 - Math.min(0.45, (dDef.defense * dLoadout.defenseMult) / 100);

  return Math.max(4, Math.round(rawAttack * (1 - fortMitigation) * (0.75 + armorFactor * 0.5)));
}

export function getAntiAirInterceptChance(
  state: GameState,
  targetProvinceId: string,
  defenderOwner: FactionId,
  respectReloadCooldown = true
): number {
  const pState = state.provinces[targetProvinceId];
  const pDef = PROVINCE_MAP[targetProvinceId];
  if (!pState || !pDef) return 0;

  let chance = 0;
  if (!respectReloadCooldown || (pState.aaCooldownSec ?? 0) <= 0) {
    chance += (pState.buildings.antiair ?? 0) * 0.18;
  }

  const nearbyIds = new Set<string>([targetProvinceId, ...pDef.neighbors]);
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    const isDefenderOrCoalition = u.owner === defenderOwner || areCoalitionAllies(state, u.owner, defenderOwner);
    if (!isDefenderOrCoalition) continue;
    if (respectReloadCooldown && (u.aaCooldownSec ?? 0) > 0) continue;
    const aa = UNIT_DEFS[u.type].antiAirPower ?? 0;
    if (aa <= 0) continue;
    if (u.provinceId === targetProvinceId) chance += aa;
    else if (nearbyIds.has(u.provinceId)) chance += aa * 0.5;
  }

  const airOfficer = getOfficerBonusAtProvince(state, defenderOwner, targetProvinceId, 'air');
  if (airOfficer > 0) {
    chance *= 1 + airOfficer;
  }

  return Math.max(0, Math.min(0.85, chance));
}

export function getProvinceDistanceHops(fromId: string, toId: string): number {
  if (fromId === toId) return 0;
  const queue: Array<[string, number]> = [[fromId, 0]];
  const visited = new Set<string>([fromId]);
  while (queue.length > 0) {
    const [cur, d] = queue.shift()!;
    const def = PROVINCE_MAP[cur];
    if (!def) continue;
    const nexts = [...def.neighbors, ...(def.seaNeighbors ?? [])];
    for (const nId of nexts) {
      if (nId === toId) return d + 1;
      if (!visited.has(nId)) {
        visited.add(nId);
        queue.push([nId, d + 1]);
      }
    }
  }
  return Infinity;
}

export function getSpectatorStandings(state: GameState): SpectatorResultRow[] {
  return PLAYABLE_FACTIONS.map((fid) => {
    const nation = state.nations[fid];
    return {
      factionId: fid,
      factionName: getFactionDef(fid).name,
      botId: nation?.botId ?? 'standard',
      vp: getVictoryPoints(state, fid),
      provinces: getProvinceCount(state, fid),
      units: state.units.filter((u) => u.owner === fid && u.hp > 0).length,
      destroyed: nation?.unitsDestroyed ?? 0,
      lost: nation?.unitsLost ?? 0,
      techs: nation?.tech.unlocked.length ?? 0,
      nukes: nation?.nukesLaunched ?? 0,
    };
  }).sort((a, b) => b.vp - a.vp || b.provinces - a.provinces || b.destroyed - a.destroyed);
}

export function getSpectatorWinner(state: GameState): FactionId | null {
  if (state.phase !== 'playing' || state.gameMode !== 'spectator') return null;
  const standings = getSpectatorStandings(state);
  if (standings.length === 0) return null;
  if (standings[0].vp >= state.vpTarget) return standings[0].factionId;
  const alive = standings.filter((r) => r.provinces > 0);
  if (alive.length === 1) return alive[0].factionId;
  return null;
}

export function isHostile(state: GameState, a: FactionId, b: FactionId): boolean {
  if (isTeamUpActive(state)) return false;
  if (a === b) return false;
  if (a === NEUTRAL_FACTION_ID || b === NEUTRAL_FACTION_ID) return false;
  if (areCoalitionAllies(state, a, b)) return false;
  return state.nations[a]?.diplomacy[b] === 'war' || state.nations[b]?.diplomacy[a] === 'war';
}

export function canCaptureProvince(unit: UnitEntity, pState: ProvinceState, state: GameState): boolean {
  if (isTeamUpActive(state)) return false;
  const def = PROVINCE_MAP[pState.id];
  if (!def || def.isSea) return false;
  if (pState.owner === unit.owner) return false;
  if (areCoalitionAllies(state, unit.owner, pState.owner)) return false;
  const uDef = UNIT_DEFS[unit.type];
  if (uDef.domain !== 'land') return false;
  if (pState.owner === NEUTRAL_FACTION_ID) return true;
  return isHostile(state, unit.owner, pState.owner);
}

export function getRangedTargetProvinces(unit: UnitEntity): string[] {
  const def = UNIT_DEFS[unit.type];
  if (!def.range || def.range <= 0) return [];
  const prov = PROVINCE_MAP[unit.provinceId];
  if (!prov) return [];
  if (def.domain === 'sea' || def.domain === 'air') {
    return Array.from(new Set<string>([...prov.neighbors, ...(prov.seaNeighbors ?? [])]));
  }
  return prov.neighbors.filter((id) => PROVINCE_MAP[id] && !PROVINCE_MAP[id].isSea);
}

export function findBestCombatTarget(unit: UnitEntity, state: GameState): UnitEntity | null {
  if (isTeamUpActive(state)) return null;
  const local = state.units.find(
    (other) =>
      other.id !== unit.id &&
      other.hp > 0 &&
      other.provinceId === unit.provinceId &&
      isHostile(state, unit.owner, other.owner)
  );
  if (local) return local;

  const rangedProvs = getRangedTargetProvinces(unit);
  if (rangedProvs.length === 0) return null;
  const rangedSet = new Set(rangedProvs);
  return (
    state.units.find(
      (other) =>
        other.id !== unit.id &&
        other.hp > 0 &&
        rangedSet.has(other.provinceId) &&
        isHostile(state, unit.owner, other.owner)
    ) ?? null
  );
}

export function getDominantFactionLabel(factionId: FactionId): string {
  return getFactionDef(factionId).name;
}

export function evaluateGameOutcome(state: GameState): 'victory' | 'defeat' | null {
  if (state.phase !== 'playing') return null;
  const playerVp = getVictoryPoints(state, state.playerFaction);
  if (playerVp >= state.vpTarget) return 'victory';

  const coalitionVp = getCoalitionVictoryPoints(state, state.playerFaction);
  const nation = state.nations[state.playerFaction];
  const hasCoalitionAllies =
    nation && PLAYABLE_FACTIONS.some((fid) => fid !== state.playerFaction && nation.diplomacy[fid] === 'coalition');
  if (hasCoalitionAllies && coalitionVp >= Math.round(state.vpTarget * 1.45)) {
    return 'victory';
  }

  const playerProvs = getProvinceCount(state, state.playerFaction);
  const playerUnits = state.units.filter((u) => u.owner === state.playerFaction && u.hp > 0).length;
  if (playerProvs === 0 && playerUnits === 0) return 'defeat';
  if (playerProvs === 0) {
    const landUnits = state.units.filter(
      (u) => u.owner === state.playerFaction && UNIT_DEFS[u.type].domain === 'land'
    );
    if (landUnits.length === 0) return 'defeat';
  }
  return null;
}

export function computeHeading(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const dx = toLng - fromLng;
  const dy = -(toLat - fromLat);
  return Math.atan2(dy, dx);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.ceil(totalSeconds));
  if (sec < 60) return `${sec}s`;
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${hours}h`;
  }
  return remSec > 0 ? `${mins}m ${String(remSec).padStart(2, '0')}s` : `${mins}m`;
}
