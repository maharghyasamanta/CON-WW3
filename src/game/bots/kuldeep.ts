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
  pickSmartOfficerAssignment,
  pickSmartTribute,
} from './aiCore';
import { BotStrategy } from './types';

const ECONOMY_RESEARCH_PLAN = [
  'defense_1',
  'armor_1',
  'air_1',
  'armor_2',
  'air_2',
  'defense_2',
  'naval_1',
  'naval_2',
  'nuclear_1',
];

const OPENING_RECRUIT_PLAN: UnitType[] = [
  'infantry',
  'tank',
  'artillery',
  'tank',
  'fighter',
  'artillery',
  'bomber',
];

/**
 * KULDEEP Strategy Module (ported ideas from UNO v5 & APEX/Killer 3.0 in GAME-BOT-IIT-MADRAS)
 * Key concepts adapted from grid bot -> grand strategy:
 * - Scripted opening economy ramp (logistics tech + Arms Industry first)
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
    if (perception.tech.activeId) return null;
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

    // Early phase: aggressively ramp Arms Industry in core high-VP hubs (APEX economy-first plan)
    for (const p of ownProvs) {
      const b = p.buildings;
      if (!b) continue;
      if (b.industry < 2 && canStartBuildPerceived(perception, p.id, 'industry')) {
        return { provinceId: p.id, buildingType: 'industry' };
      }
    }

    // Secondary phase: airbase/navalbase projection, silos for endgame latch & capital bunkers
    const order: BuildingType[] =
      perception.doctrine === 'naval'
        ? ['navalbase', 'industry', 'silo', 'airbase', 'antiair', 'fort']
        : ['airbase', 'silo', 'fort', 'antiair', 'industry', 'navalbase'];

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

    // No artificial unit cap: limited only by economy, resources, manpower, and production queues

    const chosenProv = ownProvs[0];
    const idx = perception.memory.planStep % OPENING_RECRUIT_PLAN.length;
    const plannedType = OPENING_RECRUIT_PLAN[idx];

    if (canRecruitPerceived(perception, chosenProv.id, plannedType)) {
      perception.memory.planStep += 1;
      return { provinceId: chosenProv.id, unitType: plannedType };
    }

    // Fallback order when opening unit isn't affordable or lacks airbase/port
    const fallback: UnitType[] = ['tank', 'artillery', 'fighter', 'infantry', 'bomber', 'submarine', 'cruiser'];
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

    // UNO v5 / APEX armyLatch: flip permanently into offensive siege posture once critical mass reached
    const armyMin = Math.max(5, Math.min(10, ownProvs.length + 3));
    const totalOwnStrength = estimateForceStrength(perception.ownUnits);
    const visibleEnemyStrength = estimateForceStrength(
      perception.visibleEnemyUnits.filter((u) => isHostilePerceived(perception, u.owner))
    );
    const globalOdds = visibleEnemyStrength > 0 ? totalOwnStrength / visibleEnemyStrength : 2.0;

    if (perception.ownUnits.length >= armyMin && globalOdds >= 1.0) {
      perception.memory.armyLatch = true;
    }

    // Danger-radius homeland defense check (any owned province currently under attack)
    const threatenedProvs = ownProvs
      .filter((p) => p.underAttack || getHostileUnitsInProvince(perception, p.id).length > 0)
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

    const enemyTargets = Object.values(perception.provinces)
      .filter((p) => !p.isSea && isHostilePerceived(perception, p.owner))
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

    for (const unit of idleUnits) {
      const domain = UNIT_DEFS[unit.type].domain;

      // Stay engaged in active same-province battle
      if (getHostileUnitsInProvince(perception, unit.provinceId).length > 0) continue;

      // 1. Danger-radius emergency defense for capital / threatened sectors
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

      // 2. If armyLatch is ON: coordinated push toward highest-VP enemy provinces & capitals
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
        // 3. Before latch flips: grab uncontested targets, otherwise rally near capital / border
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
    // UNO v5 saves ordnance until the armyLatch flips, then unleashes coordinated endgame siege strikes
    if (!perception.memory.armyLatch) return null;
    return pickBestMissileStrike(perception, true, 240);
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
      if (canRecruitOfficerPerceived(perception, officerId) && perception.resources.funds >= 400) {
        return { officerId, provinceId: hub.id };
      }
    }
    return null;
  },

  pickDiplomacy(perception) {
    // Stays peaceful while ramping economy; opens war only once armyLatch is ready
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
    // Only sends aid while keeping peaceful economy ramp before armyLatch opens
    if (perception.memory.armyLatch) return null;
    return pickSmartTribute(perception, 420);
  },

  pickAssignOfficer(perception) {
    return pickSmartOfficerAssignment(perception);
  },
};
