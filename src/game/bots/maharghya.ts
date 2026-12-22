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

/**
 * MAHARGHYA Strategy Module (ported ideas from Igris & Legend3 in GAME-BOT-IIT-MADRAS)
 * Key concepts adapted from grid bot -> grand strategy:
 * - Sighting-driven counter-tech & counter-unit composition (reads visible enemies + memory)
 * - Combat-pressure adaptive infrastructure (fortifies threatened fronts, invests safely behind lines)
 * - Proportional army scaling & low-HP retreat to friendly fortified sectors
 * - Strength-checked focus-fire before committing assaults + staging toward high-VP targets
 */
export const maharghyaStrategy: BotStrategy = {
  id: 'maharghya',
  name: 'MAHARGHYA (Igris)',
  sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
  summary:
    'Adaptive vanguard using sighting memory, counter-tech selection, combat-pressure fortifications, low-HP retreat, and strength-checked focus-fire.',

  pickResearch(perception) {
    if (perception.tech.activeSlots.length >= 2) return null;

    let enemyArmor = 0;
    let enemyAir = 0;
    let enemySea = 0;
    for (const u of Object.values(perception.memory.enemySightings)) {
      if (!isHostilePerceived(perception, u.owner)) continue;
      if (u.type === 'tank' || u.type === 'artillery' || u.type === 'mechanized') enemyArmor += 1;
      if (u.type === 'fighter' || u.type === 'bomber' || u.type === 'gunship' || u.type === 'attack_heli') enemyAir += 1;
      if (u.type === 'cruiser' || u.type === 'submarine' || u.type === 'corvette' || u.type === 'carrier') enemySea += 1;
    }

    const order: string[] = [];
    if (perception.memory.combatPressure >= 2.5) {
      order.push('inf_national_guard', 'sup_mobile_aa', 'sup_mobile_sam');
    }
    if (enemyAir >= 2) order.push('ftr_air_sup', 'sup_mobile_aa', 'sup_mobile_sam', 'ftr_veteran');
    if (enemySea >= 2) order.push('sub_attack', 'nav_patrol', 'nav_corvette', 'nav_destroyer');
    if (enemyArmor >= 2) order.push('arm_mbt', 'arm_td', 'sup_towed_arty', 'arm_veteran');
    order.push(
      'arm_mbt',
      'inf_motorized',
      'inf_mechanized',
      'ftr_air_sup',
      'sup_mobile_aa',
      'sup_towed_arty',
      'nav_patrol',
      'nav_corvette',
      'sub_attack',
      'arm_veteran',
      'sup_mobile_sam',
      'msl_guided',
      'msl_ballistic',
      'msl_chemical',
      'msl_nuclear',
      'msl_icbm',
      'loadout_medical',
      'loadout_engineering'
    );

    for (const tid of order) {
      if (canStartResearchPerceived(perception, tid)) return tid;
    }
    return null;
  },

  pickBuild(perception, rng) {
    const ownProvs = getOwnProvinces(perception).filter((p) => (p.productionQueueLen ?? 0) === 0);
    if (ownProvs.length === 0) return null;

    const isFrontline = (provId: string) => {
      const p = perception.provinces[provId];
      if (!p) return false;
      return p.neighbors.some((nid) => {
        const np = perception.provinces[nid];
        return np && isHostilePerceived(perception, np.owner);
      });
    };

    const frontline = ownProvs.filter((p) => isFrontline(p.id) || p.underAttack);
    const rear = ownProvs.filter((p) => !isFrontline(p.id) && !p.underAttack);

    const pressure = perception.memory.combatPressure;
    const targetProv =
      pressure >= 1.5 && frontline.length > 0
        ? frontline[0]
        : (rear.sort((a, b) => b.vpValue - a.vpValue)[0] ?? ownProvs[0]);

    const b = targetProv.buildings;
    if (!b) return null;

    const sawEnemyAir = Object.values(perception.memory.enemySightings).some(
      (s) => isHostilePerceived(perception, s.owner) && (s.type === 'fighter' || s.type === 'bomber' || s.type === 'attack_heli')
    );

    const candidates: BuildingType[] = [];
    if (isFrontline(targetProv.id) || pressure >= 2.0) {
      candidates.push(
        'fort',
        'hospital',
        ...(sawEnemyAir ? (['antiair'] as BuildingType[]) : []),
        'army_base',
        'industry',
        'local_industry',
        'recruiting',
        'silo',
        'airbase',
        'navalbase'
      );
    } else if (perception.doctrine === 'naval' && targetProv.isCoastal) {
      candidates.push('navalbase', 'industry', 'local_industry', 'hospital', 'army_base', 'airbase', 'antiair', 'recruiting', 'fort');
    } else {
      candidates.push(
        'industry',
        'local_industry',
        ...(sawEnemyAir ? (['antiair'] as BuildingType[]) : []),
        'hospital',
        'army_base',
        'recruiting',
        'airbase',
        'silo',
        'navalbase',
        'fort'
      );
    }

    const buildChance = Math.min(0.85, 0.4 + pressure * 0.1);
    if (rng() > buildChance) return null;

    for (const bt of candidates) {
      if (canStartBuildPerceived(perception, targetProv.id, bt)) {
        return { provinceId: targetProv.id, buildingType: bt };
      }
    }
    return null;
  },

  pickRecruit(perception, rng) {
    const ownProvs = getOwnProvinces(perception).filter((p) => (p.productionQueueLen ?? 0) < 2);
    if (ownProvs.length === 0) return null;

    const observedCounts: Partial<Record<UnitType, number>> = {};
    for (const s of Object.values(perception.memory.enemySightings)) {
      if (!isHostilePerceived(perception, s.owner)) continue;
      observedCounts[s.type] = (observedCounts[s.type] ?? 0) + 1;
    }

    const ownInf = perception.ownUnits.filter((u) => u.type === 'infantry' || u.type === 'mechanized').length;
    const priority: UnitType[] = [];
    if (ownInf < Math.max(2, Math.floor(ownProvs.length / 2))) {
      priority.push('mechanized', 'naval_infantry', 'infantry');
    }
    if ((observedCounts.cruiser ?? 0) > 0 || (observedCounts.carrier ?? 0) > 0) {
      priority.push('submarine', 'destroyer', 'frigate', 'corvette');
    }
    if ((observedCounts.bomber ?? 0) > 0 || (observedCounts.fighter ?? 0) > 0) {
      priority.push('mobile_aa', 'sam', 'fighter');
    }
    if ((observedCounts.infantry ?? 0) >= 2 || (observedCounts.tank ?? 0) >= 1) {
      priority.push('tank_destroyer', 'artillery', 'towed_artillery', 'tank', 'attack_heli');
    }
    priority.push(
      'tank',
      'tank_destroyer',
      'mechanized',
      'strike_fighter',
      'artillery',
      'towed_artillery',
      'fighter',
      'mobile_aa',
      'gunship',
      'sam',
      'naval_infantry',
      'infantry',
      'bomber',
      'frigate',
      'destroyer',
      'submarine',
      'corvette',
      'cruiser'
    );

    const sortedProvs = [...ownProvs].sort((a, b) => b.vpValue - a.vpValue);
    const chosenProv =
      rng() < 0.7 ? sortedProvs[0] : sortedProvs[Math.floor(rng() * sortedProvs.length)];

    for (const ut of priority) {
      if (canRecruitPerceived(perception, chosenProv.id, ut)) {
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
    const safeRetreatTargets = ownProvs
      .filter((p) => !p.underAttack && getHostileUnitsInProvince(perception, p.id).length === 0)
      .sort((a, b) => (b.buildings?.fort ?? 0) - (a.buildings?.fort ?? 0) || b.vpValue - a.vpValue);

    const knownHostileProvs = Object.values(perception.provinces)
      .filter((p) => !p.isSea && isHostilePerceived(perception, p.owner))
      .map((p) => p.id);

    for (const unit of idleUnits) {
      const domain = UNIT_DEFS[unit.type].domain;
      const localEnemies = getHostileUnitsInProvince(perception, unit.provinceId);
      const localAllies = perception.ownUnits.filter((u) => u.provinceId === unit.provinceId);

      if (
        unit.hp / Math.max(1, unit.maxHp) < 0.32 &&
        localEnemies.length > 0 &&
        safeRetreatTargets.length > 0
      ) {
        const retreat = findShortestDomainTarget(
          unit.provinceId,
          safeRetreatTargets.map((p) => p.id).filter((id) => id !== unit.provinceId),
          domain
        );
        if (retreat) {
          moves.push({ unitId: unit.id, targetProvinceId: retreat.targetId });
          continue;
        }
      }

      if (localEnemies.length > 0) continue;

      const neighbors = getAdjacentProvincesForDomain(unit.provinceId, domain);
      if (neighbors.length === 0) continue;

      const friendlyStackPower = estimateForceStrength(localAllies);

      let bestTarget: string | null = null;
      let bestScore = -Infinity;

      for (const nId of neighbors) {
        const np = perception.provinces[nId];
        if (!np) continue;
        const enemies = getHostileUnitsInProvince(perception, nId);
        const enemyPower = estimateForceStrength(enemies);

        let score = 0;

        if (domain === 'sea') {
          if (enemies.length > 0) {
            const odds = enemyPower > 0 ? friendlyStackPower / enemyPower : 2;
            score += odds >= 0.85 ? 75 + np.vpValue : -30;
          } else if (np.isSea) {
            score += 22;
          } else if (np.isCoastal && isHostilePerceived(perception, np.owner)) {
            score += 40 + np.vpValue;
          }
        } else if (domain === 'air') {
          if (enemies.length > 0) score += 78 + np.vpValue * 1.4;
          else if (isHostilePerceived(perception, np.owner)) score += 45 + np.vpValue;
        } else {
          if (np.owner === perception.factionId && np.underAttack) {
            score += 72 + (np.isCapital ? 25 : 0);
          } else if (np.owner === NEUTRAL_FACTION_ID) {
            score += 52 + np.vpValue * 1.6;
          } else if (isHostilePerceived(perception, np.owner)) {
            const fortMult = 1 + (np.buildings?.fort ?? 0) * 0.16;
            const effectiveEnemy = enemyPower * fortMult;
            const odds = effectiveEnemy > 0 ? friendlyStackPower / effectiveEnemy : 2.5;
            if (odds >= 1.05 || (enemies.length === 0 && !np.isSea)) {
              score += 58 + np.vpValue * 2.1 + (np.isCapital ? 18 : 0) + Math.min(25, odds * 10);
            } else {
              score -= 25;
            }
          }
        }

        score += rng() * 8;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = nId;
        }
      }

      if (bestTarget && bestScore > 20) {
        moves.push({ unitId: unit.id, targetProvinceId: bestTarget });
        continue;
      }

      if (domain === 'land' && knownHostileProvs.length > 0) {
        const nearest = findShortestDomainTarget(unit.provinceId, knownHostileProvs, domain);
        if (nearest && nearest.hops >= 2) {
          moves.push({ unitId: unit.id, targetProvinceId: nearest.targetId });
        }
      }
    }

    return moves;
  },

  pickMissile(perception) {
    return pickBestMissileStrike(perception, perception.memory.combatPressure >= 2.2, 420);
  },

  pickOfficer(perception) {
    const ownProvs = getOwnProvinces(perception).sort(
      (a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue
    );
    const hub = ownProvs[0];
    if (!hub) return null;
    const sawAir = Object.values(perception.memory.enemySightings).some(
      (s) => isHostilePerceived(perception, s.owner) && (s.type === 'fighter' || s.type === 'bomber')
    );
    const order = perception.memory.combatPressure >= 2.0
      ? ['iron_bastion', 'thunderhead', 'long_bow', 'logistics_arc']
      : sawAir
        ? ['skywarden', 'thunderhead', 'logistics_arc', 'iron_bastion']
        : ['thunderhead', 'logistics_arc', 'iron_bastion', 'long_bow'];
    for (const officerId of order) {
      if (canRecruitOfficerPerceived(perception, officerId) && perception.resources.money >= 760) {
        return { officerId, provinceId: hub.id };
      }
    }
    return null;
  },

  pickDiplomacy(perception) {
    const wars = Object.entries(perception.diplomacy).filter(([, s]) => s === 'war');
    if (perception.memory.combatPressure >= 3.2 && wars.length >= 2) {
      const weakestRel = wars
        .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
        .sort((a, b) => b.rel - a.rel)[0];
      if (weakestRel && weakestRel.rel > -55) {
        return { targetFactionId: weakestRel.fid, status: 'peace' };
      }
    }
    if (wars.length <= 1) {
      const friendly = Object.entries(perception.diplomacy).find(
        ([fid, s]) => s === 'peace' && (perception.relations[fid] ?? 0) >= 35
      );
      if (friendly) return { targetFactionId: friendly[0], status: 'coalition' };
    }
    return null;
  },

  pickTribute(perception) {
    return pickSmartTribute(perception, 680);
  },

  pickAssignOfficer(perception) {
    return pickSmartOfficerAssignment(perception);
  },

  pickMarketTrade(perception) {
    return pickSmartMarketTrade(perception, 520);
  },

  pickLoadout(perception) {
    return pickSmartLoadout(perception);
  },
};
