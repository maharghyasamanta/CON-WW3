import { NEUTRAL_FACTION_ID, PROVINCE_MAP, TECH_NODES, UNIT_DEFS, getFactionDef } from './mapData';
import {
  canAfford,
  canRecruitUnit,
  findRoute,
  getBuildingCost,
  getNeighborsForDomain,
  isHostile,
} from './rules';
import { BuildingType, FactionId, GameState, UnitType } from './types';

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

// Pure deterministic-ish policy for AI commanders with distinct doctrines
export function computeAiActions(state: GameState, factionId: FactionId, rng = Math.random): AiAction[] {
  const actions: AiAction[] = [];
  const nation = state.nations[factionId];
  if (!nation || factionId === NEUTRAL_FACTION_ID || factionId === state.playerFaction) return actions;

  const doctrine = getFactionDef(factionId).doctrine ?? 'expansionist';
  const ownedProvs = Object.values(state.provinces).filter(
    (p) => p.owner === factionId && !PROVINCE_MAP[p.id]?.isSea
  );
  if (ownedProvs.length === 0) return actions;

  // 1. Start research if idle
  if (!nation.tech.activeId) {
    const preferredOrder: Record<string, string[]> = {
      expansionist: ['armor_1', 'defense_1', 'air_1', 'armor_2'],
      naval: ['naval_1', 'air_1', 'defense_1', 'naval_2'],
      fortified: ['defense_1', 'armor_1', 'defense_2', 'armor_2'],
    };
    const order = preferredOrder[doctrine] ?? ['armor_1', 'defense_1'];
    for (const tid of order) {
      if (nation.tech.unlocked.includes(tid)) continue;
      const node = TECH_NODES.find((t) => t.id === tid);
      if (!node) continue;
      if (node.requires && !nation.tech.unlocked.includes(node.requires)) continue;
      if (nation.resources.funds >= node.costFunds && nation.resources.rare >= node.costRare) {
        actions.push({ kind: 'research', factionId, techId: tid });
        break;
      }
    }
  }

  // 2. Build infrastructure occasionally
  const idleBuildProv = ownedProvs.find((p) => p.productionQueue.length === 0);
  if (idleBuildProv && rng() < (doctrine === 'fortified' ? 0.55 : 0.35)) {
    const bType: BuildingType =
      doctrine === 'fortified' && idleBuildProv.buildings.fort < 2
        ? 'fort'
        : doctrine === 'naval' && PROVINCE_MAP[idleBuildProv.id]?.isCoastal && idleBuildProv.buildings.navalbase < 1
          ? 'navalbase'
          : idleBuildProv.buildings.industry < 2
            ? 'industry'
            : idleBuildProv.buildings.airbase < 1
              ? 'airbase'
              : 'fort';
    const cost = getBuildingCost(bType, idleBuildProv.buildings[bType] ?? 0);
    if ((idleBuildProv.buildings[bType] ?? 0) < 3 && canAfford(nation.resources, cost)) {
      actions.push({ kind: 'build', factionId, provinceId: idleBuildProv.id, buildingType: bType });
    }
  }

  // 3. Recruit units according to doctrine
  const myUnits = state.units.filter((u) => u.owner === factionId);
  const unitCap = Math.min(18, 4 + ownedProvs.length * 2);
  if (myUnits.length < unitCap) {
    const candidateProvs = ownedProvs.filter((p) => p.productionQueue.length < 2);
    if (candidateProvs.length > 0) {
      const prov = candidateProvs[Math.floor(rng() * candidateProvs.length)];
      const preference: UnitType[] =
        doctrine === 'naval'
          ? ['submarine', 'cruiser', 'fighter', 'bomber', 'artillery', 'tank', 'infantry']
          : doctrine === 'fortified'
            ? ['artillery', 'tank', 'fighter', 'infantry', 'bomber', 'cruiser']
            : ['tank', 'artillery', 'fighter', 'infantry', 'bomber', 'submarine'];

      for (const uType of preference) {
        if (canRecruitUnit(uType, prov, nation).ok) {
          actions.push({ kind: 'recruit', factionId, provinceId: prov.id, unitType: uType });
          break;
        }
      }
    }
  }

  // 4. Move idle units toward neutral or hostile borders
  const idleUnits = myUnits.filter((u) => u.path.length === 0 && !u.toProvinceId);
  for (const unit of idleUnits) {
    // Wait briefly if already fighting an enemy in the same province
    const enemyHere = state.units.some(
      (other) => other.provinceId === unit.provinceId && other.owner !== factionId && isHostile(state, factionId, other.owner)
    );
    if (enemyHere) continue;

    const domain = UNIT_DEFS[unit.type].domain;
    const neighbors = getNeighborsForDomain(unit.provinceId, domain);
    if (neighbors.length === 0) continue;

    // Score neighbors
    let bestTarget: string | null = null;
    let bestScore = -Infinity;
    for (const nId of neighbors) {
      const nState = state.provinces[nId];
      const nDef = PROVINCE_MAP[nId];
      if (!nState || !nDef) continue;

      let score = 0;
      const hostileUnits = state.units.filter(
        (u) => u.provinceId === nId && isHostile(state, factionId, u.owner)
      );

      if (domain === 'sea') {
        if (hostileUnits.length > 0) score += 60 + hostileUnits.length * 15;
        if (nDef.isSea) score += 25;
        if (nDef.isCoastal && isHostile(state, factionId, nState.owner)) score += 35;
      } else if (domain === 'air') {
        if (hostileUnits.length > 0) score += 70 + nDef.vpValue;
        if (isHostile(state, factionId, nState.owner)) score += 45 + nDef.vpValue;
      } else {
        if (nState.owner === NEUTRAL_FACTION_ID) score += 50 + nDef.vpValue * 1.5;
        if (isHostile(state, factionId, nState.owner)) score += 40 + nDef.vpValue * 1.8 - hostileUnits.length * 8;
        if (nState.owner === factionId && nState.underAttackTimer > 0) score += 55;
      }
      score += rng() * 14;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = nId;
      }
    }

    if (bestTarget && bestScore > (doctrine === 'fortified' ? 32 : 18)) {
      const route = findRoute(unit.provinceId, bestTarget, domain);
      if (route && route.length > 0) {
        actions.push({ kind: 'move', factionId, unitId: unit.id, targetProvinceId: bestTarget });
      }
    }
  }

  return actions;
}
