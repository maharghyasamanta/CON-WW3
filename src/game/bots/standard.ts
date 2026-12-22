import { NEUTRAL_FACTION_ID, UNIT_DEFS } from '../mapData';
import { BuildingType, UnitType } from '../types';
import {
  canRecruitOfficerPerceived,
  canRecruitPerceived,
  canStartBuildPerceived,
  canStartResearchPerceived,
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

export const standardStrategy: BotStrategy = {
  id: 'standard',
  name: 'Standard Doctrine',
  sourceLabel: 'Iron Meridian Core',
  summary: 'Balanced country doctrine AI that respects Fog of War and adapts to country doctrine.',

  pickResearch(perception) {
    if (perception.tech.activeSlots.length >= 2) return null;
    const preferredOrder: Record<string, string[]> = {
      expansionist: [
        'arm_mbt',
        'arm_recon',
        'inf_motorized',
        'sup_towed_arty',
        'ftr_air_sup',
        'ftr_strike',
        'inf_mechanized',
        'arm_veteran',
        'msl_guided',
      ],
      naval: [
        'nav_patrol',
        'sub_attack',
        'nav_corvette',
        'nav_frigate',
        'nav_destroyer',
        'ftr_air_sup',
        'sub_veteran',
        'msl_guided',
      ],
      fortified: [
        'inf_national_guard',
        'sup_mobile_aa',
        'sup_towed_arty',
        'arm_td',
        'arm_mbt',
        'sup_mobile_sam',
        'msl_guided',
      ],
    };
    const order = preferredOrder[perception.doctrine] ?? ['arm_mbt', 'inf_motorized', 'sup_towed_arty'];
    for (const tid of order) {
      if (canStartResearchPerceived(perception, tid)) return tid;
    }
    return null;
  },

  pickBuild(perception, rng) {
    const idleProv = getOwnProvinces(perception).find((p) => (p.productionQueueLen ?? 0) === 0);
    if (!idleProv || !idleProv.buildings) return null;
    if (rng() >= (perception.doctrine === 'fortified' ? 0.55 : 0.35)) return null;

    const bType: BuildingType =
      perception.doctrine === 'fortified' && idleProv.buildings.fort < 2
        ? 'fort'
        : perception.doctrine === 'naval' && idleProv.isCoastal && idleProv.buildings.navalbase < 1
          ? 'navalbase'
          : idleProv.buildings.industry < 2
            ? 'industry'
            : (idleProv.buildings.local_industry ?? 0) < 1
              ? 'local_industry'
              : (idleProv.buildings.hospital ?? 0) < 1
                ? 'hospital'
                : idleProv.buildings.recruiting < 1
                  ? 'recruiting'
                  : idleProv.buildings.army_base < 1
                    ? 'army_base'
                    : idleProv.buildings.airbase < 1
                      ? 'airbase'
                      : 'fort';

    return canStartBuildPerceived(perception, idleProv.id, bType)
      ? { provinceId: idleProv.id, buildingType: bType }
      : null;
  },

  pickRecruit(perception, rng) {
    const ownProvs = getOwnProvinces(perception);
    const candidates = ownProvs.filter((p) => (p.productionQueueLen ?? 0) < 2);
    if (candidates.length === 0) return null;
    const prov = candidates[Math.floor(rng() * candidates.length)];

    const preference: UnitType[] =
      perception.doctrine === 'naval'
        ? ['submarine', 'frigate', 'destroyer', 'corvette', 'cruiser', 'naval_infantry', 'fighter', 'artillery', 'tank', 'infantry']
        : perception.doctrine === 'fortified'
          ? ['tank_destroyer', 'towed_artillery', 'mobile_aa', 'sam', 'artillery', 'tank', 'infantry', 'fighter', 'corvette']
          : ['tank', 'mechanized', 'artillery', 'strike_fighter', 'fighter', 'infantry', 'bomber', 'submarine'];

    for (const uType of preference) {
      if (canRecruitPerceived(perception, prov.id, uType)) {
        return { provinceId: prov.id, unitType: uType };
      }
    }
    return null;
  },

  pickMoves(perception, rng) {
    const moves: Array<{ unitId: string; targetProvinceId: string }> = [];
    const idleUnits = perception.ownUnits.filter((u) => !u.toProvinceId);

    for (const unit of idleUnits) {
      if (getHostileUnitsInProvince(perception, unit.provinceId).length > 0) continue;

      const domain = UNIT_DEFS[unit.type].domain;
      const neighbors = getAdjacentProvincesForDomain(unit.provinceId, domain);
      if (neighbors.length === 0) continue;

      let bestTarget: string | null = null;
      let bestScore = -Infinity;
      for (const nId of neighbors) {
        const np = perception.provinces[nId];
        if (!np) continue;
        const hostileUnits = getHostileUnitsInProvince(perception, nId);
        let score = 0;

        if (domain === 'sea') {
          if (hostileUnits.length > 0) score += 60 + hostileUnits.length * 15;
          if (np.isSea) score += 25;
          if (np.isCoastal && isHostilePerceived(perception, np.owner)) score += 35;
        } else if (domain === 'air') {
          if (hostileUnits.length > 0) score += 70 + np.vpValue;
          if (isHostilePerceived(perception, np.owner)) score += 45 + np.vpValue;
        } else {
          if (np.owner === NEUTRAL_FACTION_ID) score += 50 + np.vpValue * 1.5;
          if (isHostilePerceived(perception, np.owner)) {
            score += 40 + np.vpValue * 1.8 - hostileUnits.length * 8;
          }
          if (np.owner === perception.factionId && np.underAttack) score += 55;
        }
        score += rng() * 14;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = nId;
        }
      }

      if (bestTarget && bestScore > (perception.doctrine === 'fortified' ? 32 : 18)) {
        moves.push({ unitId: unit.id, targetProvinceId: bestTarget });
      }
    }

    return moves;
  },

  pickMissile(perception) {
    return pickBestMissileStrike(perception, false, 600);
  },

  pickOfficer(perception) {
    const hub = getOwnProvinces(perception).sort((a, b) => b.vpValue - a.vpValue)[0];
    if (!hub || perception.resources.money < 900) return null;
    const pref =
      perception.doctrine === 'naval'
        ? ['silent_current', 'skywarden', 'logistics_arc']
        : perception.doctrine === 'fortified'
          ? ['iron_bastion', 'logistics_arc', 'long_bow']
          : ['thunderhead', 'iron_bastion', 'logistics_arc'];
    for (const officerId of pref) {
      if (canRecruitOfficerPerceived(perception, officerId)) {
        return { officerId, provinceId: hub.id };
      }
    }
    return null;
  },

  pickTribute(perception) {
    return pickSmartTribute(perception, 800);
  },

  pickAssignOfficer(perception) {
    return pickSmartOfficerAssignment(perception);
  },

  pickMarketTrade(perception) {
    return pickSmartMarketTrade(perception, 650);
  },

  pickLoadout(perception) {
    return pickSmartLoadout(perception);
  },
};
