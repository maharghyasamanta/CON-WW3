import { NEUTRAL_FACTION_ID, UNIT_DEFS } from '../mapData';
import { BuildingType, UnitType } from '../types';
import {
  canRecruitPerceived,
  canStartBuildPerceived,
  canStartResearchPerceived,
  estimateForceStrength,
  findShortestDomainTarget,
  getAdjacentProvincesForDomain,
  getHostileUnitsInProvince,
  getOwnProvinces,
  isHostilePerceived,
} from './aiCore';
import { BotStrategy, CountryPerception } from './types';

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
    if (perception.tech.activeId) return null;

    // Tally observed hostile unit classes (visible now + recent sighting memory)
    let enemyArmor = 0;
    let enemyAir = 0;
    let enemySea = 0;
    for (const u of Object.values(perception.memory.enemySightings)) {
      if (!isHostilePerceived(perception, u.owner)) continue;
      if (u.type === 'tank' || u.type === 'artillery') enemyArmor += 1;
      if (u.type === 'fighter' || u.type === 'bomber') enemyAir += 1;
      if (u.type === 'cruiser' || u.type === 'submarine') enemySea += 1;
    }

    const order: string[] = [];
    if (perception.memory.combatPressure >= 2.5) {
      order.push('defense_1', 'defense_2');
    }
    if (enemyAir >= 2) order.push('air_1', 'air_2');
    if (enemySea >= 2) order.push('naval_1', 'naval_2');
    if (enemyArmor >= 2) order.push('armor_1', 'armor_2');
    order.push('defense_1', 'armor_1', 'air_1', 'naval_1', 'armor_2', 'air_2', 'defense_2', 'naval_2');

    for (const tid of order) {
      if (canStartResearchPerceived(perception, tid)) return tid;
    }
    return null;
  },

  pickBuild(perception, rng) {
    const ownProvs = getOwnProvinces(perception).filter((p) => (p.productionQueueLen ?? 0) === 0);
    if (ownProvs.length === 0) return null;

    // Identify frontline vs rear provinces using only fog-safe known neighbor ownership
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

    const candidates: BuildingType[] = [];
    if (isFrontline(targetProv.id) || pressure >= 2.0) {
      candidates.push('fort', 'industry', 'airbase', 'navalbase');
    } else if (perception.doctrine === 'naval' && targetProv.isCoastal) {
      candidates.push('navalbase', 'industry', 'airbase', 'fort');
    } else {
      candidates.push('industry', 'airbase', 'navalbase', 'fort');
    }

    // Build probability increases smoothly with combat pressure (mirrors Igris adaptive posture)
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

    const unitCap = Math.min(20, 5 + ownProvs.length * 2);
    if (perception.ownUnits.length >= unitCap) return null;

    // Count observed enemy unit types for counter-unit adaptation
    const observedCounts: Partial<Record<UnitType, number>> = {};
    for (const s of Object.values(perception.memory.enemySightings)) {
      if (!isHostilePerceived(perception, s.owner)) continue;
      observedCounts[s.type] = (observedCounts[s.type] ?? 0) + 1;
    }

    const ownInf = perception.ownUnits.filter((u) => u.type === 'infantry').length;
    const priority: UnitType[] = [];
    if (ownInf < Math.max(2, Math.floor(ownProvs.length / 2))) {
      priority.push('infantry');
    }
    if ((observedCounts.cruiser ?? 0) > 0) priority.push('submarine');
    if ((observedCounts.bomber ?? 0) > 0) priority.push('fighter');
    if ((observedCounts.infantry ?? 0) >= 2 || (observedCounts.tank ?? 0) >= 1) {
      priority.push('artillery', 'tank');
    }
    priority.push('tank', 'artillery', 'fighter', 'infantry', 'bomber', 'submarine', 'cruiser');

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

      // 1. Low-HP retreat discipline (pull badly damaged units back to safe fortified hubs)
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

      // 2. Hold line if already engaging a winnable or contested local fight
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

        // Strength-checked focus-fire rule: reward favorable odds, penalize suicide assaults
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
              // Avoid charging alone into superior fortified enemy stacks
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

      // 3. Rear units rally forward toward nearest known hostile frontier
      if (domain === 'land' && knownHostileProvs.length > 0) {
        const nearest = findShortestDomainTarget(unit.provinceId, knownHostileProvs, domain);
        if (nearest && nearest.hops >= 2) {
          moves.push({ unitId: unit.id, targetProvinceId: nearest.targetId });
        }
      }
    }

    return moves;
  },
};
