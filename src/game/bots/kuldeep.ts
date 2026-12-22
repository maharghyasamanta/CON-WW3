import { NEUTRAL_FACTION_ID, UNIT_DEFS } from '../mapData';
import { BuildingType, UnitType } from '../types';
import {
  canRecruitOfficerPerceived,
  canRecruitPerceived,
  canStartBuildPerceived,
  canStartResearchPerceived,
  estimateForceStrength,
  findShortestDomainTarget,
  getAdjacentProvincesForDomain,
  getHostileUnitsInProvince,
  getOwnProvinces,
  isHostilePerceived,
  pickBestMissileStrike,
  pickSmartLoadout,
  pickSmartMarketTrade,
  pickSmartOfficerAssignment,
  pickSmartTribute,
} from './aiCore';
import { BotStrategy } from './types';

const ECONOMY_RESEARCH_PLAN = [
  'inf_national_guard',
  'inf_motorized',
  'arm_mbt',
  'sup_towed_arty',
  'ftr_air_sup',
  'inf_mechanized',
  'arm_veteran',
  'sup_mobile_aa',
  'sup_mobile_sam',
  'nav_patrol',
  'nav_corvette',
  'nav_destroyer',
  'sub_attack',
  'msl_guided',
  'msl_ballistic',
  'msl_chemical',
  'msl_nuclear',
  'loadout_medical',
];

const OPENING_RECRUIT_PLAN: UnitType[] = [
  'infantry',
  'tank',
  'artillery',
  'mechanized',
  'fighter',
  'tank',
  'bomber',
];

/**
 * KULDEEP Strategy Module (ported ideas from UNO v5 & APEX/Killer 3.0 in GAME-BOT-IIT-MADRAS)
 * Key concepts adapted from grid bot -> grand strategy:
 * - Scripted opening economy ramp (Arms Industry first)
 * - Army-latch phase switch: builds critical mass (`armyMin`) before flipping to full-theater siege
 * - Danger-radius homeland defense around capitals and high-VP hubs
 * - Coordinated focus-fire pushes prioritizing high-VP enemy capitals when `odds >= 1.0`
 */
export const kuldeepStrategy: BotStrategy = {
  id: 'kuldeep',
  name: 'KULDEEP (UNO v5)',
  sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
  summary:
    'Economy-first strategist with a scripted opening ramp, danger-radius capital defense, and an army-latch switch for coordinated VP capital pushes.',

  pickResearch(perception) {
    if (perception.tech.activeSlots.length >= 2) return null;
    for (const tid of ECONOMY_RESEARCH_PLAN) {
      if (canStartResearchPerceived(perception, tid)) return tid;
    }
    return null;
  },

  pickBuild(perception) {
    const ownProvs = getOwnProvinces(perception)
      .filter((p) => (p.productionQueueLen ?? 0) === 0)
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
    if (ownProvs.length === 0) return null;

    for (const p of ownProvs) {
      const b = p.buildings;
      if (!b) continue;
      if (b.industry < 2 && canStartBuildPerceived(perception, p.id, 'industry')) {
        return { provinceId: p.id, buildingType: 'industry' };
      }
    }

    const order: BuildingType[] =
      perception.doctrine === 'naval'
        ? ['navalbase', 'industry', 'local_industry', 'hospital', 'army_base', 'silo', 'airbase', 'antiair', 'fort']
        : ['army_base', 'local_industry', 'hospital', 'airbase', 'silo', 'recruiting', 'fort', 'antiair', 'industry', 'navalbase'];

    for (const p of ownProvs) {
      for (const bt of order) {
        if (canStartBuildPerceived(perception, p.id, bt)) {
          return { provinceId: p.id, buildingType: bt };
        }
      }
    }
    return null;
  },

  pickRecruit(perception) {
    const ownProvs = getOwnProvinces(perception)
      .filter((p) => (p.productionQueueLen ?? 0) < 2)
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
    if (ownProvs.length === 0) return null;

    const chosenProv = ownProvs[0];
    const idx = perception.memory.planStep % OPENING_RECRUIT_PLAN.length;
    const plannedType = OPENING_RECRUIT_PLAN[idx];

    if (canRecruitPerceived(perception, chosenProv.id, plannedType)) {
      perception.memory.planStep += 1;
      return { provinceId: chosenProv.id, unitType: plannedType };
    }

    const fallback: UnitType[] = [
      'tank',
      'tank_destroyer',
      'mechanized',
      'artillery',
      'towed_artillery',
      'fighter',
      'strike_fighter',
      'infantry',
      'naval_infantry',
      'bomber',
      'submarine',
      'frigate',
      'destroyer',
      'corvette',
      'cruiser',
    ];
    for (const ut of fallback) {
      if (canRecruitPerceived(perception, chosenProv.id, ut)) {
        perception.memory.planStep += 1;
        return { provinceId: chosenProv.id, unitType: ut };
      }
    }
    return null;
  },

  pickMoves(perception, rng) {
    const moves: Array<{ unitId: string; targetProvinceId: string }> = [];
    const idleUnits = perception.ownUnits.filter((u) => !u.toProvinceId);
    if (idleUnits.length === 0) return moves;

    const ownProvs = getOwnProvinces(perception);
    const capital = ownProvs.find((p) => p.isCapital) ?? ownProvs[0];

    const armyMin = Math.max(4, Math.min(9, ownProvs.length + 2));
    const totalOwnStrength = estimateForceStrength(perception.ownUnits);
    const visibleEnemyStrength = estimateForceStrength(
      perception.visibleEnemyUnits.filter((u) => isHostilePerceived(perception, u.owner))
    );
    const globalOdds = visibleEnemyStrength > 0 ? totalOwnStrength / visibleEnemyStrength : 2.0;

    if (perception.ownUnits.length >= armyMin && globalOdds >= 1.0) {
      perception.memory.armyLatch = true;
    }

    const threatenedProvs = ownProvs
      .filter((p) => p.underAttack || getHostileUnitsInProvince(perception, p.id).length > 0)
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

    const enemyTargets = Object.values(perception.provinces)
      .filter((p) => !p.isSea && isHostilePerceived(perception, p.owner))
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

    for (const unit of idleUnits) {
      const domain = UNIT_DEFS[unit.type].domain;

      if (getHostileUnitsInProvince(perception, unit.provinceId).length > 0) continue;

      if (threatenedProvs.length > 0 && domain === 'land') {
        const rescue = findShortestDomainTarget(
          unit.provinceId,
          threatenedProvs.map((p) => p.id),
          domain
        );
        if (rescue && rescue.hops <= 2) {
          moves.push({ unitId: unit.id, targetProvinceId: rescue.targetId });
          continue;
        }
      }

      const neighbors = getAdjacentProvincesForDomain(unit.provinceId, domain);
      if (neighbors.length === 0) continue;

      if (perception.memory.armyLatch) {
        let bestTarget: string | null = null;
        let bestScore = -Infinity;
        for (const nId of neighbors) {
          const np = perception.provinces[nId];
          if (!np) continue;
          const enemies = getHostileUnitsInProvince(perception, nId);
          let score = 0;

          if (domain === 'sea') {
            if (enemies.length > 0) score += 70 + enemies.length * 14;
            if (np.isCoastal && isHostilePerceived(perception, np.owner)) score += 45 + np.vpValue;
            if (np.isSea) score += 18;
          } else if (domain === 'air') {
            if (enemies.length > 0) score += 80 + np.vpValue;
            if (isHostilePerceived(perception, np.owner)) score += 55 + np.vpValue * 1.5;
          } else {
            if (isHostilePerceived(perception, np.owner)) {
              score += 70 + np.vpValue * 2.2 + (np.isCapital ? 30 : 0) - enemies.length * 6;
            } else if (np.owner === NEUTRAL_FACTION_ID) {
              score += 48 + np.vpValue * 1.6;
            }
          }
          score += rng() * 6;
          if (score > bestScore) {
            bestScore = score;
            bestTarget = nId;
          }
        }
        if (bestTarget && bestScore > 22) {
          moves.push({ unitId: unit.id, targetProvinceId: bestTarget });
          continue;
        }
        if (enemyTargets.length > 0 && domain === 'land') {
          const siegeTarget = findShortestDomainTarget(
            unit.provinceId,
            enemyTargets.map((p) => p.id),
            domain
          );
          if (siegeTarget) {
            moves.push({ unitId: unit.id, targetProvinceId: siegeTarget.targetId });
          }
        }
      } else {
        const freeTarget = neighbors.find((nId) => {
          const np = perception.provinces[nId];
          if (!np || np.isSea) return false;
          const isTarget = np.owner === NEUTRAL_FACTION_ID || isHostilePerceived(perception, np.owner);
          return isTarget && getHostileUnitsInProvince(perception, nId).length === 0;
        });
        if (freeTarget && domain === 'land') {
          moves.push({ unitId: unit.id, targetProvinceId: freeTarget });
        } else if (capital && unit.provinceId !== capital.id && domain === 'land') {
          const rallyRoute = findShortestDomainTarget(unit.provinceId, [capital.id], domain);
          if (rallyRoute && rallyRoute.hops <= 2) {
            moves.push({ unitId: unit.id, targetProvinceId: capital.id });
          }
        }
      }
    }

    return moves;
  },

  pickMissile(perception) {
    if (!perception.memory.armyLatch) return null;
    return pickBestMissileStrike(perception, true, 420);
  },

  pickOfficer(perception) {
    const hub = getOwnProvinces(perception).sort(
      (a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue
    )[0];
    if (!hub) return null;
    const order = perception.memory.armyLatch
      ? ['long_bow', 'thunderhead', 'iron_bastion', 'logistics_arc']
      : ['logistics_arc', 'iron_bastion', 'long_bow'];
    for (const officerId of order) {
      if (canRecruitOfficerPerceived(perception, officerId) && perception.resources.money >= 760) {
        return { officerId, provinceId: hub.id };
      }
    }
    return null;
  },

  pickDiplomacy(perception) {
    if (!perception.memory.armyLatch) return null;
    const wars = Object.values(perception.diplomacy).filter((s) => s === 'war').length;
    if (wars > 0) return null;
    const rival = Object.entries(perception.diplomacy)
      .filter(([, s]) => s === 'peace')
      .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
      .sort((a, b) => a.rel - b.rel)[0];
    if (rival && rival.rel <= -10) {
      return { targetFactionId: rival.fid, status: 'war' };
    }
    return null;
  },

  pickTribute(perception) {
    if (perception.memory.armyLatch) return null;
    return pickSmartTribute(perception, 680);
  },

  pickAssignOfficer(perception) {
    return pickSmartOfficerAssignment(perception);
  },

  pickMarketTrade(perception) {
    return pickSmartMarketTrade(perception, 600);
  },

  pickLoadout(perception) {
    return pickSmartLoadout(perception);
  },
};
