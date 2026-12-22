import { NEUTRAL_FACTION_ID, UNIT_DEFS } from '../mapData';
import { BuildingType, DiplomaticStatus, FactionId, UnitType } from '../types';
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
import { BotStrategy, BotStrategyId } from './types';

interface ProfileSpec {
  id: BotStrategyId;
  name: string;
  sourceLabel: string;
  summary: string;
  useCampaignPlanner?: boolean;
  researchOrder: string[];
  contactGatedDefense?: boolean;
  counterTech?: boolean;
  buildOrder: BuildingType[];
  frontlineBuild?: BuildingType;
  industryRampTarget: number;
  buildChance: number;
  frontlinePressureThreshold: number;
  recruitOrder: UnitType[];
  fixedCycle?: boolean;
  oddsThreshold: number;
  retreatHpThreshold: number;
  armyLatchMin: number | null;
  dangerRadiusHops: number;
  capitalFocusBonus: number;
  neutralBonus: number;
  aggressionBonus: number;
  preferWeakPrey?: boolean;
  preferLowMorale?: boolean;
  spreadRoutes?: boolean;
  deadlockBreaker?: boolean;
  jitter: number;
  missilePolicy: 'none' | 'defensive_conv' | 'surgical_conv' | 'nuclear_siege' | 'nuclear_blitz';
  missileReserveMoney: number;
  officerOrder: string[];
  officerMinMoney: number;
  diplomacyStyle: 'none' | 'peacekeeper' | 'opportunist' | 'warmonger';
  marketReserveMoney?: number;
  loadoutEnabled?: boolean;
}

function createProfileStrategy(spec: ProfileSpec): BotStrategy {
  return {
    id: spec.id,
    name: spec.name,
    sourceLabel: spec.sourceLabel,
    summary: spec.summary,
    useCampaignPlanner: spec.useCampaignPlanner,

    pickResearch(perception) {
      if (perception.tech.activeSlots.length >= 2) return null;

      const order: string[] = [];
      if (
        spec.contactGatedDefense &&
        (perception.memory.combatPressure >= 1.2 || perception.visibleEnemyUnits.length > 0)
      ) {
        order.push('inf_national_guard', 'sup_mobile_aa', 'arm_mbt', 'sup_mobile_sam');
      }
      if (spec.counterTech) {
        let enemyArmor = 0;
        let enemyAir = 0;
        let enemySea = 0;
        for (const u of Object.values(perception.memory.enemySightings)) {
          if (!isHostilePerceived(perception, u.owner)) continue;
          if (u.type === 'tank' || u.type === 'artillery' || u.type === 'mechanized') enemyArmor += 1;
          if (u.type === 'fighter' || u.type === 'bomber' || u.type === 'attack_heli') enemyAir += 1;
          if (u.type === 'cruiser' || u.type === 'submarine' || u.type === 'corvette') enemySea += 1;
        }
        if (enemyAir >= 1) order.push('ftr_air_sup', 'sup_mobile_aa', 'sup_mobile_sam');
        if (enemySea >= 1) order.push('nav_patrol', 'sub_attack', 'nav_corvette');
        if (enemyArmor >= 2) order.push('arm_mbt', 'arm_td', 'sup_towed_arty');
      }
      order.push(...spec.researchOrder);

      for (const tid of order) {
        if (canStartResearchPerceived(perception, tid)) return tid;
      }
      return null;
    },

    pickBuild(perception, rng) {
      const ownProvs = getOwnProvinces(perception).filter((p) => (p.productionQueueLen ?? 0) === 0);
      if (ownProvs.length === 0) return null;
      if (rng() > spec.buildChance) return null;

      const sorted = [...ownProvs].sort(
        (a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue
      );

      if (spec.industryRampTarget > 0) {
        for (const p of sorted) {
          if (
            (p.buildings?.industry ?? 0) < spec.industryRampTarget &&
            canStartBuildPerceived(perception, p.id, 'industry')
          ) {
            return { provinceId: p.id, buildingType: 'industry' };
          }
        }
      }

      const isFrontline = (provId: string) => {
        const p = perception.provinces[provId];
        if (!p) return false;
        return p.neighbors.some((nid) => {
          const np = perception.provinces[nid];
          return np && isHostilePerceived(perception, np.owner);
        });
      };

      const sawEnemyAir = Object.values(perception.memory.enemySightings).some(
        (s) => isHostilePerceived(perception, s.owner) && (s.type === 'fighter' || s.type === 'bomber' || s.type === 'attack_heli')
      );

      const frontline = sorted.filter((p) => isFrontline(p.id) || p.underAttack);
      const targetProv =
        perception.memory.combatPressure >= spec.frontlinePressureThreshold && frontline.length > 0
          ? frontline[0]
          : sorted[0];

      const candidates: BuildingType[] = [];
      if (sawEnemyAir && spec.buildOrder.includes('antiair')) {
        candidates.push('antiair');
      }
      if ((targetProv.moralePct ?? 100) < 86 || perception.memory.recentLosses >= 2) {
        candidates.push('hospital');
      }
      if (spec.frontlineBuild && (isFrontline(targetProv.id) || targetProv.underAttack)) {
        candidates.push(spec.frontlineBuild);
      }
      candidates.push(...spec.buildOrder, 'local_industry', 'hospital');

      for (const bt of candidates) {
        if (canStartBuildPerceived(perception, targetProv.id, bt)) {
          return { provinceId: targetProv.id, buildingType: bt };
        }
      }
      return null;
    },

    pickRecruit(perception, rng) {
      const ownProvs = getOwnProvinces(perception)
        .filter((p) => (p.productionQueueLen ?? 0) < 2)
        .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
      if (ownProvs.length === 0) return null;

      const chosenProv = rng() < 0.72 ? ownProvs[0] : ownProvs[Math.floor(rng() * ownProvs.length)];

      if (spec.fixedCycle) {
        const idx = perception.memory.planStep % spec.recruitOrder.length;
        const planned = spec.recruitOrder[idx];
        if (canRecruitPerceived(perception, chosenProv.id, planned)) {
          perception.memory.planStep += 1;
          return { provinceId: chosenProv.id, unitType: planned };
        }
      }

      for (const ut of spec.recruitOrder) {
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

      let latchOpen = true;
      if (spec.armyLatchMin !== null) {
        const totalOwn = estimateForceStrength(perception.ownUnits);
        const visEnemy = estimateForceStrength(
          perception.visibleEnemyUnits.filter((u) => isHostilePerceived(perception, u.owner))
        );
        const globalOdds = visEnemy > 0 ? totalOwn / visEnemy : 2.0;
        if (perception.ownUnits.length >= Math.max(4, spec.armyLatchMin) && globalOdds >= 0.95) {
          perception.memory.armyLatch = true;
        }
        latchOpen = perception.memory.armyLatch;
      }

      const safeRetreatTargets = ownProvs
        .filter((p) => !p.underAttack && getHostileUnitsInProvince(perception, p.id).length === 0)
        .sort((a, b) => (b.buildings?.fort ?? 0) - (a.buildings?.fort ?? 0) || b.vpValue - a.vpValue);

      const threatenedProvs = ownProvs
        .filter((p) => p.underAttack || getHostileUnitsInProvince(perception, p.id).length > 0)
        .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

      const enemyTargets = Object.values(perception.provinces)
        .filter((p) => !p.isSea && isHostilePerceived(perception, p.owner))
        .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

      const claimedTargets = new Map<string, number>();

      for (const unit of idleUnits) {
        const domain = UNIT_DEFS[unit.type].domain;
        const localEnemies = getHostileUnitsInProvince(perception, unit.provinceId);
        const localAllies = perception.ownUnits.filter((u) => u.provinceId === unit.provinceId);

        if (
          spec.retreatHpThreshold > 0 &&
          unit.hp / Math.max(1, unit.maxHp) < spec.retreatHpThreshold &&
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

        if (spec.dangerRadiusHops > 0 && threatenedProvs.length > 0 && domain === 'land') {
          const rescue = findShortestDomainTarget(
            unit.provinceId,
            threatenedProvs.map((p) => p.id),
            domain
          );
          if (rescue && rescue.hops <= spec.dangerRadiusHops) {
            moves.push({ unitId: unit.id, targetProvinceId: rescue.targetId });
            continue;
          }
        }

        const neighbors = getAdjacentProvincesForDomain(unit.provinceId, domain);
        if (neighbors.length === 0) continue;

        if (!latchOpen) {
          const freeTarget = neighbors.find((nId) => {
            const np = perception.provinces[nId];
            if (!np || np.isSea) return false;
            return (
              (np.owner === NEUTRAL_FACTION_ID || isHostilePerceived(perception, np.owner)) &&
              getHostileUnitsInProvince(perception, nId).length === 0
            );
          });
          if (freeTarget && domain === 'land') {
            moves.push({ unitId: unit.id, targetProvinceId: freeTarget });
          } else if (capital && unit.provinceId !== capital.id && domain === 'land') {
            const rally = findShortestDomainTarget(unit.provinceId, [capital.id], domain);
            if (rally && rally.hops <= 2) {
              moves.push({ unitId: unit.id, targetProvinceId: rally.targetId });
            }
          }
          continue;
        }

        const friendlyPower = estimateForceStrength(localAllies);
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
              const odds = enemyPower > 0 ? friendlyPower / enemyPower : 2;
              score += odds >= spec.oddsThreshold * 0.85 ? spec.aggressionBonus + np.vpValue : -20;
            } else if (np.isSea) {
              score += 20;
            } else if (np.isCoastal && isHostilePerceived(perception, np.owner)) {
              score += 38 + np.vpValue;
            }
          } else if (domain === 'air') {
            if (enemies.length > 0) score += spec.aggressionBonus + np.vpValue * 1.4;
            else if (isHostilePerceived(perception, np.owner)) score += 42 + np.vpValue;
          } else {
            if (np.owner === perception.factionId && np.underAttack) {
              score += 68 + (np.isCapital ? 24 : 0);
            } else if (np.owner === NEUTRAL_FACTION_ID) {
              score += spec.neutralBonus + np.vpValue * 1.5;
            } else if (isHostilePerceived(perception, np.owner)) {
              const fortMult = 1 + (np.buildings?.fort ?? 0) * 0.14;
              const effEnemy = enemyPower * fortMult;
              const odds = effEnemy > 0 ? friendlyPower / effEnemy : 2.5;
              if (odds >= spec.oddsThreshold || enemies.length === 0) {
                score +=
                  spec.aggressionBonus +
                  np.vpValue * 1.9 +
                  (np.isCapital ? spec.capitalFocusBonus : 0) +
                  Math.min(25, odds * 10);
                if (spec.preferLowMorale && np.moralePct !== null && np.moralePct < 80) {
                  score += (100 - np.moralePct) * 0.45;
                }
                if (spec.preferWeakPrey && enemies.length > 0) {
                  const avgHpPct =
                    enemies.reduce((s, e) => s + e.hp / Math.max(1, e.maxHp), 0) / enemies.length;
                  score += (1 - avgHpPct) * 35 + Math.max(0, odds - 1) * 18;
                }
              } else {
                score -= 22;
              }
            }
          }

          if (spec.spreadRoutes) {
            score -= (claimedTargets.get(nId) ?? 0) * 14;
          }
          score += rng() * spec.jitter;

          if (score > bestScore) {
            bestScore = score;
            bestTarget = nId;
          }
        }

        if (bestTarget && bestScore > 18) {
          moves.push({ unitId: unit.id, targetProvinceId: bestTarget });
          claimedTargets.set(bestTarget, (claimedTargets.get(bestTarget) ?? 0) + 1);
          continue;
        }

        if (spec.deadlockBreaker && domain === 'land' && enemyTargets.length > 0) {
          const nearest = findShortestDomainTarget(
            unit.provinceId,
            enemyTargets.map((p) => p.id),
            domain
          );
          if (nearest && nearest.hops >= 2) {
            moves.push({ unitId: unit.id, targetProvinceId: nearest.targetId });
          }
        }
      }

      return moves;
    },

    pickMissile(perception) {
      if (spec.missilePolicy === 'none') return null;
      if (spec.missilePolicy === 'defensive_conv' && perception.memory.combatPressure < 2.0) {
        return null;
      }
      if (spec.missilePolicy === 'nuclear_siege' && spec.armyLatchMin !== null && !perception.memory.armyLatch) {
        return null;
      }
      const preferNuclear =
        spec.missilePolicy === 'nuclear_siege' || spec.missilePolicy === 'nuclear_blitz';
      return pickBestMissileStrike(perception, preferNuclear, spec.missileReserveMoney);
    },

    pickOfficer(perception) {
      if (spec.officerOrder.length === 0) return null;
      if (perception.resources.money < spec.officerMinMoney) return null;
      const hub = getOwnProvinces(perception).sort(
        (a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue
      )[0];
      if (!hub) return null;
      for (const officerId of spec.officerOrder) {
        if (canRecruitOfficerPerceived(perception, officerId)) {
          return { officerId, provinceId: hub.id };
        }
      }
      return null;
    },

    pickDiplomacy(perception): { targetFactionId: FactionId; status: DiplomaticStatus } | null {
      if (spec.diplomacyStyle === 'none') return null;
      const wars = Object.entries(perception.diplomacy).filter(([, s]) => s === 'war');

      if (spec.diplomacyStyle === 'peacekeeper') {
        if (perception.memory.combatPressure >= 2.2 && wars.length >= 1) {
          const peacable = wars
            .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
            .sort((a, b) => b.rel - a.rel)[0];
          if (peacable && peacable.rel > -50) {
            return { targetFactionId: peacable.fid, status: 'peace' };
          }
        }
        const friend = Object.entries(perception.diplomacy).find(
          ([fid, s]) => s === 'peace' && (perception.relations[fid] ?? 0) >= 25
        );
        if (friend) return { targetFactionId: friend[0], status: 'coalition' };
        return null;
      }

      if (spec.diplomacyStyle === 'opportunist') {
        if (wars.length >= 2 && perception.memory.combatPressure >= 3.0) {
          const truce = wars
            .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
            .sort((a, b) => b.rel - a.rel)[0];
          if (truce && truce.rel > -60) return { targetFactionId: truce.fid, status: 'peace' };
        }
        if (wars.length === 0 && perception.ownUnits.length >= 5) {
          const ownStr = estimateForceStrength(perception.ownUnits);
          const candidate = Object.entries(perception.diplomacy)
            .filter(([, s]) => s === 'peace')
            .map(([fid]) => {
              const seen = perception.visibleEnemyUnits.filter((u) => u.owner === fid);
              return { fid, seenStr: estimateForceStrength(seen), rel: perception.relations[fid] ?? 0 };
            })
            .filter((c) => c.rel <= 10 && ownStr >= Math.max(1, c.seenStr) * 1.15)
            .sort((a, b) => a.seenStr - b.seenStr || a.rel - b.rel)[0];
          if (candidate) return { targetFactionId: candidate.fid, status: 'war' };
        }
        return null;
      }

      if (wars.length < 2) {
        const hostilePeace = Object.entries(perception.diplomacy)
          .filter(([, s]) => s === 'peace')
          .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
          .sort((a, b) => a.rel - b.rel)[0];
        if (hostilePeace && hostilePeace.rel <= 15) {
          return { targetFactionId: hostilePeace.fid, status: 'war' };
        }
      }
      return null;
    },

    pickTribute(perception) {
      if (spec.diplomacyStyle !== 'peacekeeper' && spec.diplomacyStyle !== 'opportunist') return null;
      return pickSmartTribute(perception, spec.diplomacyStyle === 'peacekeeper' ? 620 : 760);
    },

    pickAssignOfficer(perception) {
      if (spec.officerOrder.length === 0) return null;
      return pickSmartOfficerAssignment(perception);
    },

    pickMarketTrade(perception) {
      if (!spec.marketReserveMoney) return null;
      return pickSmartMarketTrade(perception, spec.marketReserveMoney);
    },

    pickLoadout(perception) {
      if (!spec.loadoutEnabled) return null;
      return pickSmartLoadout(perception);
    },
  };
}

export const ALL_EXTRA_BOT_STRATEGIES: BotStrategy[] = [
  // === MAHARGHYA suite (remaining 7 from GAME-BOT-IIT-MADRAS, adapted to WW3) ===
  createProfileStrategy({
    id: 'legend_3',
    name: 'Legend 3.0 (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'Apex Eliminator: combat-tech parity, SAM/AA counter-air, strategic nuclear capital siege, thunderhead/long-bow officers, and opportunistic diplomacy.',
    researchOrder: ['arm_mbt', 'arm_recon', 'ftr_air_sup', 'inf_national_guard', 'sup_mobile_aa', 'arm_veteran', 'ftr_veteran', 'msl_guided', 'msl_chemical', 'msl_nuclear', 'nav_corvette', 'sub_attack', 'loadout_medical'],
    contactGatedDefense: true,
    counterTech: true,
    buildOrder: ['industry', 'local_industry', 'army_base', 'hospital', 'silo', 'airbase', 'antiair', 'fort', 'recruiting', 'navalbase'],
    frontlineBuild: 'fort',
    industryRampTarget: 2,
    buildChance: 0.88,
    frontlinePressureThreshold: 1.4,
    recruitOrder: ['tank', 'tank_destroyer', 'artillery', 'mechanized', 'fighter', 'strike_fighter', 'mobile_aa', 'sam', 'bomber', 'infantry', 'submarine', 'destroyer', 'frigate', 'cruiser'],
    oddsThreshold: 0.92,
    retreatHpThreshold: 0.28,
    armyLatchMin: null,
    dangerRadiusHops: 2,
    capitalFocusBonus: 36,
    neutralBonus: 48,
    aggressionBonus: 68,
    preferLowMorale: true,
    spreadRoutes: true,
    deadlockBreaker: true,
    jitter: 4,
    missilePolicy: 'nuclear_siege',
    missileReserveMoney: 420,
    officerOrder: ['thunderhead', 'long_bow', 'skywarden', 'iron_bastion'],
    officerMinMoney: 760,
    diplomacyStyle: 'opportunist',
    marketReserveMoney: 520,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'legend',
    name: 'Legend (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'Eliminator hunter-killer squads targeting enemy capitals with adaptive ROI economy, silos, and surgical missile strikes.',
    researchOrder: ['arm_mbt', 'inf_motorized', 'ftr_air_sup', 'arm_td', 'msl_guided', 'msl_chemical', 'msl_nuclear', 'nav_corvette', 'sup_mobile_aa'],
    counterTech: true,
    buildOrder: ['industry', 'army_base', 'silo', 'airbase', 'fort', 'navalbase'],
    frontlineBuild: 'fort',
    industryRampTarget: 1,
    buildChance: 0.74,
    frontlinePressureThreshold: 1.8,
    recruitOrder: ['tank', 'artillery', 'fighter', 'bomber', 'mechanized', 'infantry', 'submarine', 'cruiser'],
    oddsThreshold: 0.9,
    retreatHpThreshold: 0.25,
    armyLatchMin: null,
    dangerRadiusHops: 2,
    capitalFocusBonus: 32,
    neutralBonus: 50,
    aggressionBonus: 64,
    preferLowMorale: true,
    deadlockBreaker: true,
    jitter: 6,
    missilePolicy: 'nuclear_siege',
    missileReserveMoney: 480,
    officerOrder: ['long_bow', 'thunderhead', 'logistics_arc'],
    officerMinMoney: 820,
    diplomacyStyle: 'opportunist',
    marketReserveMoney: 560,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'legend_2',
    name: 'Legend 2.0 (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'Weak-prey hunter: exploits outnumbered stacks and low-morale provinces, retreats early, and funnels gains into economy & armor upgrades.',
    researchOrder: ['arm_mbt', 'ftr_air_sup', 'inf_national_guard', 'nav_patrol', 'arm_veteran', 'ftr_veteran', 'loadout_medical'],
    buildOrder: ['industry', 'army_base', 'fort', 'airbase', 'antiair', 'navalbase'],
    industryRampTarget: 2,
    buildChance: 0.7,
    frontlinePressureThreshold: 1.6,
    recruitOrder: ['tank', 'artillery', 'mechanized', 'infantry', 'fighter', 'bomber', 'submarine', 'cruiser'],
    oddsThreshold: 1.04,
    retreatHpThreshold: 0.34,
    armyLatchMin: null,
    dangerRadiusHops: 1,
    capitalFocusBonus: 18,
    neutralBonus: 58,
    aggressionBonus: 58,
    preferWeakPrey: true,
    preferLowMorale: true,
    deadlockBreaker: true,
    jitter: 5,
    missilePolicy: 'surgical_conv',
    missileReserveMoney: 500,
    officerOrder: ['logistics_arc', 'thunderhead', 'iron_bastion'],
    officerMinMoney: 820,
    diplomacyStyle: 'opportunist',
    marketReserveMoney: 600,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'conquest_heuristic',
    name: 'Conquest Heuristic (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'ROI-gated economy expansion, frontline forts & AA defense, conflict-free spreading, peace-minded diplomacy, and deadlock breaker pushes.',
    researchOrder: ['inf_national_guard', 'arm_td', 'arm_mbt', 'sup_mobile_aa', 'ftr_air_sup', 'sup_mobile_sam', 'arm_veteran', 'nav_patrol'],
    buildOrder: ['industry', 'local_industry', 'hospital', 'recruiting', 'fort', 'antiair', 'army_base', 'airbase', 'navalbase'],
    frontlineBuild: 'fort',
    industryRampTarget: 2,
    buildChance: 0.62,
    frontlinePressureThreshold: 1.5,
    recruitOrder: ['infantry', 'tank_destroyer', 'towed_artillery', 'mechanized', 'tank', 'mobile_aa', 'sam', 'fighter', 'bomber', 'cruiser'],
    oddsThreshold: 1.0,
    retreatHpThreshold: 0.3,
    armyLatchMin: null,
    dangerRadiusHops: 2,
    capitalFocusBonus: 16,
    neutralBonus: 60,
    aggressionBonus: 48,
    spreadRoutes: true,
    deadlockBreaker: true,
    jitter: 7,
    missilePolicy: 'defensive_conv',
    missileReserveMoney: 580,
    officerOrder: ['logistics_arc', 'iron_bastion', 'skywarden'],
    officerMinMoney: 840,
    diplomacyStyle: 'peacekeeper',
    marketReserveMoney: 640,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'starter_python_plus',
    name: 'Starter Python+ (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'Contact-gated defense & armor upgrades once enemies enter sight, simple focus-fire, and defensive sector officer.',
    researchOrder: ['arm_mbt', 'inf_motorized', 'ftr_air_sup', 'arm_td'],
    contactGatedDefense: true,
    buildOrder: ['industry', 'army_base', 'fort', 'antiair', 'airbase'],
    industryRampTarget: 1,
    buildChance: 0.45,
    frontlinePressureThreshold: 2.0,
    recruitOrder: ['infantry', 'tank', 'artillery', 'fighter', 'sam'],
    oddsThreshold: 0.9,
    retreatHpThreshold: 0.22,
    armyLatchMin: null,
    dangerRadiusHops: 1,
    capitalFocusBonus: 15,
    neutralBonus: 48,
    aggressionBonus: 46,
    jitter: 8,
    missilePolicy: 'none',
    missileReserveMoney: 900,
    officerOrder: ['iron_bastion'],
    officerMinMoney: 900,
    diplomacyStyle: 'none',
  }),
  createProfileStrategy({
    id: 'starter_python',
    name: 'Starter Python (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'Fixed 6-unit spawn cycle, periodic border scouting, and steady baseline expansion.',
    useCampaignPlanner: false,
    researchOrder: ['inf_national_guard', 'arm_mbt', 'ftr_air_sup', 'nav_patrol'],
    buildOrder: ['industry', 'army_base', 'fort', 'airbase', 'navalbase'],
    industryRampTarget: 1,
    buildChance: 0.35,
    frontlinePressureThreshold: 2.2,
    recruitOrder: ['infantry', 'infantry', 'tank', 'artillery', 'infantry', 'fighter'],
    fixedCycle: true,
    oddsThreshold: 0.85,
    retreatHpThreshold: 0,
    armyLatchMin: null,
    dangerRadiusHops: 1,
    capitalFocusBonus: 12,
    neutralBonus: 46,
    aggressionBonus: 40,
    jitter: 12,
    missilePolicy: 'none',
    missileReserveMoney: 9999,
    officerOrder: [],
    officerMinMoney: 9999,
    diplomacyStyle: 'none',
  }),
  createProfileStrategy({
    id: 'starter_cpp',
    name: 'Starter C++ (MAHARGHYA)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / MAHARGHYA',
    summary:
      'Direct infantry/tank rush toward nearest uncontested provinces and adjacent skirmishes with zero diplomacy or missile delays.',
    useCampaignPlanner: false,
    researchOrder: ['arm_mbt', 'inf_motorized', 'ftr_air_sup'],
    buildOrder: ['army_base', 'industry', 'fort'],
    industryRampTarget: 0,
    buildChance: 0.25,
    frontlinePressureThreshold: 2.5,
    recruitOrder: ['infantry', 'tank', 'infantry', 'artillery'],
    oddsThreshold: 0.65,
    retreatHpThreshold: 0,
    armyLatchMin: null,
    dangerRadiusHops: 0,
    capitalFocusBonus: 8,
    neutralBonus: 54,
    aggressionBonus: 44,
    deadlockBreaker: true,
    jitter: 14,
    missilePolicy: 'none',
    missileReserveMoney: 9999,
    officerOrder: [],
    officerMinMoney: 9999,
    diplomacyStyle: 'none',
  }),

  // === KULDEEP suite (remaining 6 from GAME-BOT-IIT-MADRAS, adapted to WW3) ===
  createProfileStrategy({
    id: 'apex_bot',
    name: 'APEX / Killer 3.0 (KULDEEP)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
    summary:
      'Scripted industry-to-silo build ramp, army-latch switch, coordinated nuclear capital siege, and artillery/missile officer.',
    researchOrder: ['inf_national_guard', 'arm_mbt', 'ftr_air_sup', 'arm_veteran', 'msl_guided', 'msl_chemical', 'msl_nuclear', 'ftr_veteran', 'nav_corvette'],
    buildOrder: ['industry', 'army_base', 'silo', 'airbase', 'antiair', 'fort', 'navalbase'],
    frontlineBuild: 'fort',
    industryRampTarget: 2,
    buildChance: 0.88,
    frontlinePressureThreshold: 1.5,
    recruitOrder: ['infantry', 'tank', 'artillery', 'mechanized', 'fighter', 'artillery', 'bomber'],
    fixedCycle: true,
    oddsThreshold: 0.95,
    retreatHpThreshold: 0.26,
    armyLatchMin: 6,
    dangerRadiusHops: 2,
    capitalFocusBonus: 34,
    neutralBonus: 50,
    aggressionBonus: 68,
    preferLowMorale: true,
    spreadRoutes: true,
    deadlockBreaker: true,
    jitter: 5,
    missilePolicy: 'nuclear_siege',
    missileReserveMoney: 420,
    officerOrder: ['long_bow', 'logistics_arc', 'thunderhead'],
    officerMinMoney: 760,
    diplomacyStyle: 'opportunist',
    marketReserveMoney: 560,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'omni_bot',
    name: 'Omni Bot (KULDEEP)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
    summary:
      'Balanced survival, economy-first priority, anti-air & fort shields, defensive strikes, and coalition-friendly diplomacy.',
    researchOrder: ['inf_national_guard', 'arm_mbt', 'sup_mobile_aa', 'ftr_air_sup', 'nav_patrol', 'sup_mobile_sam', 'arm_veteran'],
    contactGatedDefense: true,
    buildOrder: ['industry', 'recruiting', 'antiair', 'fort', 'army_base', 'airbase', 'navalbase', 'silo'],
    industryRampTarget: 2,
    buildChance: 0.65,
    frontlinePressureThreshold: 1.4,
    recruitOrder: ['infantry', 'mechanized', 'tank', 'artillery', 'sam', 'fighter', 'bomber', 'cruiser'],
    oddsThreshold: 1.0,
    retreatHpThreshold: 0.3,
    armyLatchMin: null,
    dangerRadiusHops: 2,
    capitalFocusBonus: 20,
    neutralBonus: 54,
    aggressionBonus: 50,
    jitter: 6,
    missilePolicy: 'defensive_conv',
    missileReserveMoney: 580,
    officerOrder: ['logistics_arc', 'skywarden', 'iron_bastion'],
    officerMinMoney: 820,
    diplomacyStyle: 'peacekeeper',
    marketReserveMoney: 620,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'killer_bot',
    name: 'Killer Bot (KULDEEP)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
    summary:
      'Relentless blitzkrieg aggression: weapon/air/nuclear rush, war escalation, missile silos, and zero retreat.',
    researchOrder: ['arm_mbt', 'arm_td', 'arm_veteran', 'ftr_air_sup', 'msl_guided', 'msl_chemical', 'msl_nuclear', 'nav_patrol', 'inf_motorized'],
    buildOrder: ['army_base', 'silo', 'airbase', 'industry', 'fort', 'navalbase'],
    industryRampTarget: 0,
    buildChance: 0.62,
    frontlinePressureThreshold: 3.0,
    recruitOrder: ['tank', 'tank', 'artillery', 'mechanized', 'fighter', 'bomber', 'infantry', 'submarine'],
    oddsThreshold: 0.66,
    retreatHpThreshold: 0,
    armyLatchMin: null,
    dangerRadiusHops: 0,
    capitalFocusBonus: 38,
    neutralBonus: 42,
    aggressionBonus: 82,
    preferLowMorale: true,
    deadlockBreaker: true,
    jitter: 5,
    missilePolicy: 'nuclear_blitz',
    missileReserveMoney: 220,
    officerOrder: ['thunderhead', 'long_bow'],
    officerMinMoney: 700,
    diplomacyStyle: 'warmonger',
    marketReserveMoney: 480,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'killer_bot_2',
    name: 'Killer Bot 2.0 "Lion" (KULDEEP)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
    summary:
      'Economy-first hunter: scores contested VP hubs, flees bad fights, ambushes weakened low-morale capitals with surgical missile strikes.',
    researchOrder: ['inf_national_guard', 'arm_mbt', 'ftr_air_sup', 'arm_veteran', 'sup_mobile_aa', 'nav_patrol', 'msl_guided'],
    counterTech: true,
    buildOrder: ['industry', 'army_base', 'silo', 'fort', 'airbase', 'antiair', 'navalbase'],
    frontlineBuild: 'fort',
    industryRampTarget: 2,
    buildChance: 0.74,
    frontlinePressureThreshold: 1.7,
    recruitOrder: ['tank', 'artillery', 'mechanized', 'fighter', 'bomber', 'infantry', 'submarine', 'cruiser'],
    oddsThreshold: 0.9,
    retreatHpThreshold: 0.35,
    armyLatchMin: null,
    dangerRadiusHops: 2,
    capitalFocusBonus: 30,
    neutralBonus: 58,
    aggressionBonus: 62,
    preferWeakPrey: true,
    preferLowMorale: true,
    deadlockBreaker: true,
    jitter: 5,
    missilePolicy: 'surgical_conv',
    missileReserveMoney: 460,
    officerOrder: ['thunderhead', 'logistics_arc', 'long_bow'],
    officerMinMoney: 780,
    diplomacyStyle: 'opportunist',
    marketReserveMoney: 540,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'uno_v3',
    name: 'UNO v3 (KULDEEP)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
    summary:
      'Conflict-free routing that spreads units across fronts, army-first economy, lethal focus fire, and disciplined war declarations.',
    researchOrder: ['arm_mbt', 'ftr_air_sup', 'arm_veteran', 'inf_motorized', 'ftr_veteran'],
    buildOrder: ['army_base', 'industry', 'airbase', 'silo', 'fort', 'navalbase'],
    industryRampTarget: 1,
    buildChance: 0.65,
    frontlinePressureThreshold: 2.0,
    recruitOrder: ['tank', 'artillery', 'infantry', 'fighter', 'bomber', 'submarine'],
    oddsThreshold: 0.85,
    retreatHpThreshold: 0.24,
    armyLatchMin: null,
    dangerRadiusHops: 1,
    capitalFocusBonus: 26,
    neutralBonus: 50,
    aggressionBonus: 64,
    spreadRoutes: true,
    deadlockBreaker: true,
    jitter: 4,
    missilePolicy: 'surgical_conv',
    missileReserveMoney: 480,
    officerOrder: ['thunderhead', 'iron_bastion'],
    officerMinMoney: 800,
    diplomacyStyle: 'opportunist',
    marketReserveMoney: 580,
    loadoutEnabled: true,
  }),
  createProfileStrategy({
    id: 'uno_v4',
    name: 'UNO v4 (KULDEEP)',
    sourceLabel: 'GAME-BOT-IIT-MADRAS / KULDEEP',
    summary:
      'Map-aware cost/fort routing, balanced air/naval projection, industry ramp, AA defense, and coordinated frontier relay pushes.',
    researchOrder: ['inf_national_guard', 'arm_mbt', 'ftr_air_sup', 'ftr_strike', 'nav_patrol', 'nav_corvette', 'nav_frigate', 'arm_veteran', 'ftr_veteran', 'msl_guided'],
    buildOrder: ['industry', 'local_industry', 'army_base', 'airbase', 'navalbase', 'hospital', 'antiair', 'silo', 'fort'],
    industryRampTarget: 2,
    buildChance: 0.75,
    frontlinePressureThreshold: 1.8,
    recruitOrder: ['infantry', 'naval_infantry', 'tank', 'strike_fighter', 'artillery', 'fighter', 'bomber', 'submarine', 'frigate', 'destroyer', 'corvette', 'cruiser'],
    oddsThreshold: 0.98,
    retreatHpThreshold: 0.28,
    armyLatchMin: 5,
    dangerRadiusHops: 2,
    capitalFocusBonus: 24,
    neutralBonus: 56,
    aggressionBonus: 58,
    preferLowMorale: true,
    spreadRoutes: true,
    deadlockBreaker: true,
    jitter: 5,
    missilePolicy: 'surgical_conv',
    missileReserveMoney: 480,
    officerOrder: ['skywarden', 'silent_current', 'logistics_arc'],
    officerMinMoney: 780,
    diplomacyStyle: 'peacekeeper',
    marketReserveMoney: 560,
    loadoutEnabled: true,
  }),
];
