import {
  BUILDING_DEFS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_MAP,
  TECH_NODES,
  UNIT_DEFS,
  getFactionDef,
} from './mapData';
import { getOfficerBonusValue, getOfficerDef } from './officers';
import {
  BuildingType,
  Domain,
  FactionId,
  GameState,
  GlobalRankingEntry,
  NationState,
  OfficerBonusKind,
  ProvinceDef,
  ProvinceState,
  Resources,
  SpectatorResultRow,
  UnitEntity,
  UnitType,
} from './types';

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
  const unlockedSet = new Set(nation.tech.unlocked);
  const attackMult: Record<string, number> = {};
  const hpMult: Record<string, number> = {};
  let incomeMult = 1;
  let speedMult = 1;
  let fortBonus = 0;

  for (const node of TECH_NODES) {
    if (!unlockedSet.has(node.id)) continue;
    if (node.effects.incomeMult) incomeMult *= node.effects.incomeMult;
    if (node.effects.speedMult) speedMult *= node.effects.speedMult;
    if (node.effects.fortBonus) fortBonus += node.effects.fortBonus;
    if (node.effects.attackMult) {
      for (const [k, v] of Object.entries(node.effects.attackMult)) {
        attackMult[k] = (attackMult[k] ?? 1) * v;
      }
    }
    if (node.effects.hpMult) {
      for (const [k, v] of Object.entries(node.effects.hpMult)) {
        hpMult[k] = (hpMult[k] ?? 1) * v;
      }
    }
  }

  return { attackMult, hpMult, incomeMult, speedMult, fortBonus };
}

export function canAfford(resources: Resources, cost: Partial<Resources>): boolean {
  return (
    resources.funds >= (cost.funds ?? 0) &&
    resources.supplies >= (cost.supplies ?? 0) &&
    resources.fuel >= (cost.fuel ?? 0) &&
    resources.manpower >= (cost.manpower ?? 0) &&
    resources.rare >= (cost.rare ?? 0)
  );
}

export function deductCost(resources: Resources, cost: Partial<Resources>): Resources {
  return {
    funds: Math.max(0, resources.funds - (cost.funds ?? 0)),
    supplies: Math.max(0, resources.supplies - (cost.supplies ?? 0)),
    fuel: Math.max(0, resources.fuel - (cost.fuel ?? 0)),
    manpower: Math.max(0, resources.manpower - (cost.manpower ?? 0)),
    rare: Math.max(0, resources.rare - (cost.rare ?? 0)),
  };
}

export function getBuildingCost(type: BuildingType, currentLevel: number): Partial<Resources> {
  const def = BUILDING_DEFS[type];
  const scale = 1 + currentLevel * 0.55;
  return {
    funds: Math.round(def.baseCostFunds * scale),
    supplies: Math.round(def.baseCostSupplies * scale),
  };
}

export function getProvinceIncomePerHour(
  def: ProvinceDef,
  pState: ProvinceState,
  nation: NationState | undefined,
  state?: GameState
): Resources {
  const industryMult = 1 + (pState.buildings.industry ?? 0) * 0.35;
  const techMult = nation ? getTechModifiers(nation).incomeMult : 1;
  const moraleRatio = pState.maxHp > 0 ? Math.max(0, Math.min(1, pState.hp / pState.maxHp)) : 1;
  const moraleMult = 0.5 + 0.5 * moraleRatio;
  const econOfficerBonus = getOfficerBonusAtProvince(state, pState.owner, pState.id, 'economy');
  const mult = industryMult * techMult * moraleMult * (1 + econOfficerBonus) * 0.25; // scaled per game hour

  return {
    funds: (def.baseIncome.funds ?? 0) * mult,
    supplies: (def.baseIncome.supplies ?? 0) * mult,
    fuel: (def.baseIncome.fuel ?? 0) * mult,
    manpower: (def.baseIncome.manpower ?? 0) * mult,
    rare: (def.baseIncome.rare ?? 0) * mult,
  };
}

export function getNationIncomePerHour(state: GameState, factionId: FactionId): Resources {
  const total: Resources = { funds: 0, supplies: 0, fuel: 0, manpower: 0, rare: 0 };
  const nation = state.nations[factionId];
  for (const pState of Object.values(state.provinces)) {
    if (pState.owner !== factionId) continue;
    const def = PROVINCE_MAP[pState.id];
    if (!def || def.isSea) continue;
    const inc = getProvinceIncomePerHour(def, pState, nation, state);
    total.funds += inc.funds;
    total.supplies += inc.supplies;
    total.fuel += inc.fuel;
    total.manpower += inc.manpower;
    total.rare += inc.rare;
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

export function getNeighborsForDomain(provinceId: string, domain: Domain): string[] {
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
  return def.neighbors.filter((id) => {
    const target = PROVINCE_MAP[id];
    return target && !target.isSea;
  });
}

// Shortest BFS path between provinces respecting unit domain
export function findRoute(fromId: string, toId: string, domain: Domain): string[] | null {
  if (fromId === toId) return [];
  const start = PROVINCE_MAP[fromId];
  const end = PROVINCE_MAP[toId];
  if (!start || !end || !canUnitEnter(domain, end)) return null;

  const queue: string[][] = [[fromId]];
  const visited = new Set<string>([fromId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = path[path.length - 1];
    const neighbors = getNeighborsForDomain(current, domain);
    for (const nextId of neighbors) {
      if (visited.has(nextId)) continue;
      const nextPath = [...path, nextId];
      if (nextId === toId) {
        return nextPath.slice(1); // exclude origin
      }
      visited.add(nextId);
      queue.push(nextPath);
    }
  }
  return null;
}

export function canRecruitUnit(
  unitType: UnitType,
  pState: ProvinceState,
  nation: NationState
): { ok: boolean; reason?: string } {
  const def = UNIT_DEFS[unitType];
  const prov = PROVINCE_MAP[pState.id];
  if (!prov || prov.isSea) return { ok: false, reason: 'Cannot build at sea' };
  if (def.domain === 'sea' && !prov.isCoastal) {
    return { ok: false, reason: 'Coastal port required' };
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

  const techAtk = aMods?.attackMult[attacker.type] ?? 1;
  const bonus = aDef.bonusVs[defender.type] ?? 1;
  const vetBonus = 1 + attacker.vetRank * 0.12;
  const healthFactor = 0.55 + 0.45 * (attacker.hp / attacker.maxHp);

  let officerAtk = getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'attack');
  if (aDef.domain === 'sea') {
    officerAtk += getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'naval');
  } else if (aDef.domain === 'air') {
    officerAtk += getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'air');
  }
  if (attacker.type === 'artillery') {
    officerAtk += getOfficerBonusAtProvince(state, attacker.owner, attacker.provinceId, 'range');
  }

  const rawAttack = aDef.attack * techAtk * bonus * vetBonus * healthFactor * (1 + officerAtk);
  const fortLevel = defenderProvince?.buildings.fort ?? 0;
  const officerDef = getOfficerBonusAtProvince(state, defender.owner, defenderProvince?.id, 'defense');
  const fortMitigation = Math.min(0.75, fortLevel * 0.16 + (dMods?.fortBonus ?? 0) + officerDef);
  const armorFactor = 1 - Math.min(0.45, dDef.defense / 95);

  return Math.max(4, Math.round(rawAttack * (1 - fortMitigation) * (0.75 + armorFactor * 0.5)));
}

export function getAntiAirInterceptChance(
  state: GameState,
  targetProvinceId: string,
  defenderOwner: FactionId
): number {
  const pState = state.provinces[targetProvinceId];
  const pDef = PROVINCE_MAP[targetProvinceId];
  if (!pState || !pDef) return 0;

  let chance = (pState.buildings.antiair ?? 0) * 0.22;

  const nearbyIds = new Set<string>([targetProvinceId, ...pDef.neighbors]);
  for (const u of state.units) {
    if (u.hp <= 0 || u.owner !== defenderOwner) continue;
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
  if (a === b) return false;
  if (a === NEUTRAL_FACTION_ID || b === NEUTRAL_FACTION_ID) return false;
  return state.nations[a]?.diplomacy[b] === 'war' || state.nations[b]?.diplomacy[a] === 'war';
}

export function canCaptureProvince(unit: UnitEntity, pState: ProvinceState, state: GameState): boolean {
  const def = PROVINCE_MAP[pState.id];
  if (!def || def.isSea) return false;
  if (pState.owner === unit.owner) return false;
  const uDef = UNIT_DEFS[unit.type];
  if (uDef.domain !== 'land') return false; // only land units occupy provinces!
  if (pState.owner === NEUTRAL_FACTION_ID) return true;
  return isHostile(state, unit.owner, pState.owner);
}

export function getRangedTargetProvinces(unit: UnitEntity): string[] {
  const def = UNIT_DEFS[unit.type];
  if (!def.range || def.range <= 0) return [];
  const prov = PROVINCE_MAP[unit.provinceId];
  if (!prov) return [];
  if (def.domain === 'sea') {
    const out = new Set<string>([...prov.neighbors, ...(prov.seaNeighbors ?? [])]);
    return Array.from(out);
  }
  if (def.domain === 'air') {
    const out = new Set<string>([...prov.neighbors, ...(prov.seaNeighbors ?? [])]);
    return Array.from(out);
  }
  // Land artillery fires into adjacent land/coastal provinces
  return prov.neighbors.filter((id) => PROVINCE_MAP[id] && !PROVINCE_MAP[id].isSea);
}

export function findBestCombatTarget(unit: UnitEntity, state: GameState): UnitEntity | null {
  // Always prioritize hostile units in the exact same province first
  const local = state.units.find(
    (other) =>
      other.id !== unit.id &&
      other.hp > 0 &&
      other.provinceId === unit.provinceId &&
      isHostile(state, unit.owner, other.owner)
  );
  if (local) return local;

  // Ranged bombardment (artillery, bombers, cruisers)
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
  const playerProvs = getProvinceCount(state, state.playerFaction);
  const playerUnits = state.units.filter((u) => u.owner === state.playerFaction && u.hp > 0).length;
  if (playerProvs === 0 && playerUnits === 0) return 'defeat';
  if (playerProvs === 0) {
    // Allow brief last stand only if land units are still moving to recapture
    const landUnits = state.units.filter(
      (u) => u.owner === state.playerFaction && UNIT_DEFS[u.type].domain === 'land'
    );
    if (landUnits.length === 0) return 'defeat';
  }
  return null;
}

// Compute heading angle (radians) from lng/lat delta on equirectangular plane
export function computeHeading(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const dx = toLng - fromLng;
  const dy = -(toLat - fromLat); // screen Y down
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
