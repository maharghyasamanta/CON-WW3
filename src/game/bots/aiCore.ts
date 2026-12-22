import {
  BUILDING_DEFS,
  MISSILE_DEFS,
  NEUTRAL_FACTION_ID,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SECONDS_PER_GAME_HOUR,
  TECH_NODES,
  UNIT_DEFS,
  getFactionDef,
} from '../mapData';
import { getOfficerDef } from '../officers';
import { canAfford, canRecruitUnit, findRoute, getBuildingCost, getProvinceDistanceHops } from '../rules';
import { BuildingType, FactionId, GameState, UnitType } from '../types';
import {
  AiAction,
  BotMemory,
  BotStrategy,
  CountryPerception,
  PerceivedProvince,
  PerceivedUnit,
} from './types';

export function createEmptyBotMemory(): BotMemory {
  return {
    lastSeenOwners: {},
    enemySightings: {},
    lastOwnUnitCount: 0,
    recentLosses: 0,
    combatPressure: 0,
    armyLatch: false,
    planStep: 0,
    activePlan: {
      stance: 'conquer',
      targetFactionId: null,
      targetProvinceId: null,
      stagingProvinceId: null,
      strategyNote: 'Assessing theater borders & staging forces',
      stalledHours: 0,
      pivotCount: 0,
      lastOwnedCount: 0,
      updatedHour: -1,
    },
  };
}

/**
 * Computes the exact set of province IDs currently visible to `factionId`.
 * Shared between fog-safe AI perception (Stage 5) and rendered Fog of War (Stage 7).
 * Rules:
 * - Owned provinces & coalition ally provinces are visible.
 * - All direct land & sea neighbors of owned/coalition provinces are visible.
 * - Any province holding a friendly/coalition unit AND its direct neighbors are visible.
 */
export function computeVisibleProvinces(state: GameState, factionId: FactionId): Set<string> {
  const visible = new Set<string>();
  const nation = state.nations[factionId];
  if (!nation || factionId === NEUTRAL_FACTION_ID) return visible;

  const isFriendly = (owner: FactionId) =>
    owner === factionId || nation.diplomacy[owner] === 'coalition';

  const revealWithNeighbors = (provId: string) => {
    const def = PROVINCE_MAP[provId];
    if (!def) return;
    visible.add(provId);
    for (const nId of def.neighbors) visible.add(nId);
    for (const sId of def.seaNeighbors ?? []) visible.add(sId);
  };

  for (const pState of Object.values(state.provinces)) {
    if (isFriendly(pState.owner)) {
      revealWithNeighbors(pState.id);
    }
  }

  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (isFriendly(u.owner)) {
      revealWithNeighbors(u.provinceId);
      if (u.toProvinceId) visible.add(u.toProvinceId);
    }
  }

  return visible;
}

/**
 * Builds a strictly fog-safe perception snapshot for `factionId`.
 * Never leaks hidden enemy units, unspotted province owners, rival resources, or rival production queues.
 */
export function buildCountryPerception(
  state: GameState,
  factionId: FactionId,
  memory: BotMemory = createEmptyBotMemory()
): CountryPerception {
  const nation = state.nations[factionId];
  const visibleProvinceIds = computeVisibleProvinces(state, factionId);
  const hourIndex = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);

  const provinces: Record<string, PerceivedProvince> = {};
  for (const def of PROVINCE_DEFS) {
    const pState = state.provinces[def.id];
    const isVisible = visibleProvinceIds.has(def.id);
    const isOwn = Boolean(pState && pState.owner === factionId);

    if (isVisible && pState && !def.isSea) {
      memory.lastSeenOwners[def.id] = pState.owner;
    }

    provinces[def.id] = {
      id: def.id,
      isSea: def.isSea,
      isCoastal: Boolean(def.isCoastal),
      isCapital: Boolean(def.isCapital),
      vpValue: def.vpValue,
      neighbors: [...def.neighbors],
      seaNeighbors: [...(def.seaNeighbors ?? [])],
      isVisible,
      owner: isVisible && pState ? pState.owner : (memory.lastSeenOwners[def.id] ?? null),
      buildings: isVisible && pState ? { ...pState.buildings } : null,
      moralePct:
        isVisible && pState && pState.maxHp > 0
          ? Math.max(0, Math.min(100, Math.round((pState.hp / pState.maxHp) * 100)))
          : null,
      productionQueueLen: isOwn && pState ? pState.productionQueue.length : null,
      underAttack: isVisible && pState ? pState.underAttackTimer > 0 : false,
    };
  }

  const ownUnits: PerceivedUnit[] = [];
  const visibleEnemyUnits: PerceivedUnit[] = [];
  const visibleAllyUnits: PerceivedUnit[] = [];

  for (const u of state.units) {
    if (u.hp <= 0) continue;
    const perceived: PerceivedUnit = {
      id: u.id,
      type: u.type,
      owner: u.owner,
      provinceId: u.provinceId,
      hp: u.hp,
      maxHp: u.maxHp,
      toProvinceId: u.toProvinceId,
      vetRank: u.vetRank,
    };

    if (u.owner === factionId) {
      ownUnits.push(perceived);
      continue;
    }

    if (!visibleProvinceIds.has(u.provinceId)) continue;

    if (nation && nation.diplomacy[u.owner] === 'coalition') {
      visibleAllyUnits.push(perceived);
    } else {
      visibleEnemyUnits.push(perceived);
      memory.enemySightings[u.id] = {
        unitId: u.id,
        type: u.type,
        owner: u.owner,
        provinceId: u.provinceId,
        hp: u.hp,
        maxHp: u.maxHp,
        hourSeen: hourIndex,
      };
    }
  }

  // Update loss & combat-pressure memory using only own unit counts and visible sightings
  if (memory.lastOwnUnitCount > 0 && ownUnits.length < memory.lastOwnUnitCount) {
    memory.recentLosses += memory.lastOwnUnitCount - ownUnits.length;
  }
  memory.lastOwnUnitCount = ownUnits.length;

  // Prune stale enemy sightings (> 18 game hours old or cleared if province is currently visible and unit missing)
  const visibleNowIds = new Set(visibleEnemyUnits.map((u) => u.id));
  for (const [uid, sighting] of Object.entries(memory.enemySightings)) {
    if (hourIndex - sighting.hourSeen > 18) {
      delete memory.enemySightings[uid];
    } else if (visibleProvinceIds.has(sighting.provinceId) && !visibleNowIds.has(uid)) {
      delete memory.enemySightings[uid];
    }
  }

  const underAttackCount = Object.values(provinces).filter(
    (p) => p.owner === factionId && p.underAttack
  ).length;
  memory.combatPressure = Math.max(
    0,
    Math.min(10, memory.combatPressure * 0.8 + underAttackCount * 1.6 + memory.recentLosses * 0.6)
  );
  memory.recentLosses = Math.max(0, memory.recentLosses - 1);

  return {
    factionId,
    day: state.day,
    hour: state.hour,
    hourIndex,
    doctrine: getFactionDef(factionId).doctrine ?? 'expansionist',
    vpTarget: state.vpTarget,
    resources: nation ? { ...nation.resources } : { funds: 0, supplies: 0, fuel: 0, manpower: 0, rare: 0 },
    tech: nation
      ? {
          unlocked: [...nation.tech.unlocked],
          activeId: nation.tech.activeId,
          remainingSec: nation.tech.remainingSec,
          totalSec: nation.tech.totalSec,
        }
      : { unlocked: [], activeId: null, remainingSec: 0, totalSec: 0 },
    diplomacy: nation ? { ...nation.diplomacy } : {},
    relations: nation ? { ...nation.relations } : {},
    ownOfficerIds: (state.officers ?? []).filter((o) => o.owner === factionId).map((o) => o.id),
    ownOfficers: (state.officers ?? [])
      .filter((o) => o.owner === factionId)
      .map((o) => ({ id: o.id, provinceId: o.provinceId, level: o.level })),
    visibleProvinceIds,
    provinces,
    ownUnits,
    visibleEnemyUnits,
    visibleAllyUnits,
    memory,
  };
}

export function isHostilePerceived(perception: CountryPerception, other: FactionId | null): boolean {
  if (!other || other === perception.factionId || other === NEUTRAL_FACTION_ID) return false;
  return perception.diplomacy[other] === 'war';
}

export function getOwnProvinces(perception: CountryPerception): PerceivedProvince[] {
  return Object.values(perception.provinces).filter(
    (p) => p.owner === perception.factionId && !p.isSea
  );
}

export function canStartResearchPerceived(perception: CountryPerception, techId: string): boolean {
  if (perception.tech.activeId) return false;
  if (perception.tech.unlocked.includes(techId)) return false;
  const node = TECH_NODES.find((t) => t.id === techId);
  if (!node) return false;
  if (node.requires && !perception.tech.unlocked.includes(node.requires)) return false;
  return perception.resources.funds >= node.costFunds && perception.resources.rare >= node.costRare;
}

export function canStartBuildPerceived(
  perception: CountryPerception,
  provinceId: string,
  buildingType: BuildingType
): boolean {
  const p = perception.provinces[provinceId];
  if (!p || p.owner !== perception.factionId || p.isSea || !p.buildings) return false;
  if (buildingType === 'navalbase' && !p.isCoastal) return false;
  const lvl = p.buildings[buildingType] ?? 0;
  if (lvl >= BUILDING_DEFS[buildingType].maxLevel) return false;
  if ((p.productionQueueLen ?? 0) > 0) return false;
  return canAfford(perception.resources, getBuildingCost(buildingType, lvl));
}

export function canRecruitPerceived(
  perception: CountryPerception,
  provinceId: string,
  unitType: UnitType
): boolean {
  const p = perception.provinces[provinceId];
  if (!p || p.owner !== perception.factionId || p.isSea || !p.buildings) return false;
  if ((p.productionQueueLen ?? 0) >= 2) return false;
  return canRecruitUnit(
    unitType,
    {
      id: p.id,
      owner: perception.factionId,
      hp: 100,
      maxHp: 100,
      buildings: p.buildings,
      captureProgress: 0,
      capturingBy: null,
      underAttackTimer: p.underAttack ? 1 : 0,
      productionQueue: [],
    },
    {
      id: perception.factionId,
      resources: perception.resources,
      tech: perception.tech,
      relations: perception.relations,
      diplomacy: perception.diplomacy,
      aiTimer: 0,
      unitsDestroyed: 0,
      unitsLost: 0,
      provincesCaptured: 0,
    }
  ).ok;
}

export function estimateUnitStrength(u: Pick<PerceivedUnit, 'type' | 'hp' | 'maxHp' | 'vetRank'>): number {
  const def = UNIT_DEFS[u.type];
  const hpRatio = u.maxHp > 0 ? Math.max(0.25, u.hp / u.maxHp) : 1;
  return (def.attack * 1.1 + def.defense * 0.85) * hpRatio * (1 + u.vetRank * 0.12);
}

export function estimateForceStrength(units: Array<Pick<PerceivedUnit, 'type' | 'hp' | 'maxHp' | 'vetRank'>>): number {
  let total = 0;
  for (const u of units) total += estimateUnitStrength(u);
  return total;
}

export function getHostileUnitsInProvince(
  perception: CountryPerception,
  provinceId: string
): PerceivedUnit[] {
  return perception.visibleEnemyUnits.filter(
    (u) => u.provinceId === provinceId && isHostilePerceived(perception, u.owner)
  );
}

export function getAdjacentProvincesForDomain(provinceId: string, domain: 'land' | 'sea' | 'air'): string[] {
  const def = PROVINCE_MAP[provinceId];
  if (!def) return [];
  if (domain === 'air') {
    return Array.from(new Set([...def.neighbors, ...(def.seaNeighbors ?? [])]));
  }
  if (domain === 'sea') {
    const out = new Set<string>(def.seaNeighbors ?? []);
    if (def.isSea) for (const n of def.neighbors) out.add(n);
    return Array.from(out).filter((id) => {
      const target = PROVINCE_MAP[id];
      return Boolean(target && (target.isSea || target.isCoastal));
    });
  }
  return def.neighbors.filter((id) => Boolean(PROVINCE_MAP[id] && !PROVINCE_MAP[id].isSea));
}

export function findShortestDomainTarget(
  fromId: string,
  candidates: string[],
  domain: 'land' | 'sea' | 'air'
): { targetId: string; hops: number } | null {
  let best: { targetId: string; hops: number } | null = null;
  for (const cid of candidates) {
    const route = findRoute(fromId, cid, domain);
    if (!route || route.length === 0) continue;
    if (!best || route.length < best.hops) {
      best = { targetId: cid, hops: route.length };
    }
  }
  return best;
}

export function executeStrategy(
  perception: CountryPerception,
  strategy: BotStrategy,
  rng: () => number = Math.random
): AiAction[] {
  const actions: AiAction[] = [];
  const factionId = perception.factionId;

  const ownProvs = getOwnProvinces(perception);
  if (ownProvs.length === 0) return actions;

  // Update the bot leader's persistent, fog-safe conquest campaign plan (picks weak flanks, pivots when stalled)
  const plan = updateCampaignPlan(perception, strategy.id);

  const techId = strategy.pickResearch(perception, rng);
  if (techId && canStartResearchPerceived(perception, techId)) {
    actions.push({ kind: 'research', factionId, techId });
  }

  // Working budget ensures every decision (strategic -> economy -> military) is strictly affordable
  const simResources = { ...perception.resources };
  const simView: CountryPerception = {
    ...perception,
    resources: simResources,
    provinces: Object.fromEntries(
      Object.entries(perception.provinces).map(([id, p]) => [id, { ...p }])
    ),
  };

  // 1. Strategic grand-strategy actions (Diplomacy, Missiles/Nukes, Tribute, Officers) run first
  const diplo = strategy.pickDiplomacy?.(simView, rng);
  if (
    diplo &&
    diplo.targetFactionId !== factionId &&
    diplo.targetFactionId !== NEUTRAL_FACTION_ID &&
    simView.diplomacy[diplo.targetFactionId] &&
    simView.diplomacy[diplo.targetFactionId] !== diplo.status
  ) {
    actions.push({
      kind: 'diplomacy',
      factionId,
      targetFactionId: diplo.targetFactionId,
      diplomacyStatus: diplo.status,
    });
  }

  const missile = strategy.pickMissile?.(simView, rng);
  if (missile) {
    const mDef = MISSILE_DEFS[missile.kind];
    const fromP = perception.provinces[missile.fromProvinceId];
    const targetP = perception.provinces[missile.targetProvinceId];
    const siloLvl = fromP?.buildings?.silo ?? 0;
    if (
      fromP &&
      targetP &&
      fromP.owner === factionId &&
      !fromP.isSea &&
      !targetP.isSea &&
      isHostilePerceived(perception, targetP.owner) &&
      siloLvl >= mDef.minSiloLevel &&
      (!mDef.requiresTech || perception.tech.unlocked.includes(mDef.requiresTech)) &&
      getProvinceDistanceHops(missile.fromProvinceId, missile.targetProvinceId) <= mDef.rangeHops &&
      canAfford(simView.resources, mDef.cost)
    ) {
      simResources.funds -= mDef.cost.funds ?? 0;
      simResources.supplies -= mDef.cost.supplies ?? 0;
      simResources.fuel -= mDef.cost.fuel ?? 0;
      simResources.manpower -= mDef.cost.manpower ?? 0;
      simResources.rare -= mDef.cost.rare ?? 0;
      actions.push({
        kind: 'missile',
        factionId,
        provinceId: missile.fromProvinceId,
        targetProvinceId: missile.targetProvinceId,
        missileKind: missile.kind,
      });
    }
  }

  const tribute = strategy.pickTribute?.(simView, rng);
  if (
    tribute &&
    tribute.targetFactionId !== factionId &&
    tribute.targetFactionId !== NEUTRAL_FACTION_ID &&
    simView.diplomacy[tribute.targetFactionId] &&
    simView.diplomacy[tribute.targetFactionId] !== 'war' &&
    simView.resources.funds >= 120
  ) {
    simResources.funds -= 120;
    actions.push({
      kind: 'tribute',
      factionId,
      targetFactionId: tribute.targetFactionId,
    });
  }

  const officerPick = strategy.pickOfficer?.(simView, rng);
  if (officerPick && !perception.ownOfficerIds.includes(officerPick.officerId)) {
    const oDef = getOfficerDef(officerPick.officerId);
    const prov = perception.provinces[officerPick.provinceId];
    if (
      oDef &&
      prov &&
      prov.owner === factionId &&
      !prov.isSea &&
      simView.resources.funds >= oDef.costFunds &&
      simView.resources.rare >= oDef.costRare
    ) {
      simResources.funds -= oDef.costFunds;
      simResources.rare -= oDef.costRare;
      actions.push({
        kind: 'officer',
        factionId,
        officerId: officerPick.officerId,
        provinceId: officerPick.provinceId,
      });
    }
  }

  const reassign = strategy.pickAssignOfficer?.(simView, rng);
  if (reassign) {
    const owned = perception.ownOfficers.find((o) => o.id === reassign.officerId);
    const prov = perception.provinces[reassign.provinceId];
    if (owned && owned.provinceId !== reassign.provinceId && prov && prov.owner === factionId && !prov.isSea) {
      actions.push({
        kind: 'assign_officer',
        factionId,
        officerId: reassign.officerId,
        provinceId: reassign.provinceId,
      });
    }
  }

  // 2. Full multi-province parallel construction & recruitment with remaining treasury
  for (let i = 0; i < 4; i++) {
    const build = strategy.pickBuild(simView, rng);
    if (!build || !canStartBuildPerceived(simView, build.provinceId, build.buildingType)) break;
    const p = simView.provinces[build.provinceId];
    if (!p?.buildings) break;
    const bCost = getBuildingCost(build.buildingType, p.buildings[build.buildingType] ?? 0);
    simResources.funds -= bCost.funds ?? 0;
    simResources.supplies -= bCost.supplies ?? 0;
    simResources.fuel -= bCost.fuel ?? 0;
    simResources.manpower -= bCost.manpower ?? 0;
    simResources.rare -= bCost.rare ?? 0;
    p.productionQueueLen = (p.productionQueueLen ?? 0) + 1;
    actions.push({
      kind: 'build',
      factionId,
      provinceId: build.provinceId,
      buildingType: build.buildingType,
    });
  }

  for (let i = 0; i < 6; i++) {
    const recruit = strategy.pickRecruit(simView, rng);
    if (!recruit || !canRecruitPerceived(simView, recruit.provinceId, recruit.unitType)) break;
    const uCost = UNIT_DEFS[recruit.unitType].cost;
    simResources.funds -= uCost.funds ?? 0;
    simResources.supplies -= uCost.supplies ?? 0;
    simResources.fuel -= uCost.fuel ?? 0;
    simResources.manpower -= uCost.manpower ?? 0;
    simResources.rare -= uCost.rare ?? 0;
    const p = simView.provinces[recruit.provinceId];
    if (p) p.productionQueueLen = (p.productionQueueLen ?? 0) + 1;
    actions.push({
      kind: 'recruit',
      factionId,
      provinceId: recruit.provinceId,
      unitType: recruit.unitType,
    });
  }

  const moves = strategy.pickMoves(perception, rng);
  const validOwnUnitIds = new Set(perception.ownUnits.map((u) => u.id));
  const assignedUnitIds = new Set<string>();
  for (const m of moves) {
    if (!validOwnUnitIds.has(m.unitId)) continue;
    const unit = perception.ownUnits.find((u) => u.id === m.unitId);
    if (!unit) continue;
    const route = findRoute(unit.provinceId, m.targetProvinceId, UNIT_DEFS[unit.type].domain);
    if (route && route.length > 0) {
      actions.push({
        kind: 'move',
        factionId,
        unitId: m.unitId,
        targetProvinceId: m.targetProvinceId,
      });
      assignedUnitIds.add(m.unitId);
    }
  }

  // Coordinate any remaining idle land forces toward the bot leader's active conquest/flank/staging objective
  const extraConquestMoves = coordinateConquestMoves(perception, plan, assignedUnitIds);
  for (const m of extraConquestMoves) {
    actions.push({
      kind: 'move',
      factionId,
      unitId: m.unitId,
      targetProvinceId: m.targetProvinceId,
    });
  }

  return actions;
}

/**
 * Updates the bot leader's fog-safe campaign strategy every game hour:
 * - Tracks territorial progress & detects stalls (pivots from frontal assault -> flank -> siege -> new target).
 * - Evaluates weak/unguarded/low-morale entry points rather than slamming into fortified stacks blindly.
 */
export function updateCampaignPlan(
  perception: CountryPerception,
  strategyId: string
): BotMemory['activePlan'] {
  const plan = perception.memory.activePlan;
  const ownProvs = getOwnProvinces(perception);
  const ownCount = ownProvs.length;
  const ownSet = new Set(ownProvs.map((p) => p.id));

  if (plan.lastOwnedCount > 0 && ownCount > plan.lastOwnedCount) {
    // Territorial gain achieved — keep pressing momentum
    plan.stalledHours = 0;
  } else if (plan.updatedHour !== -1 && perception.hourIndex > plan.updatedHour) {
    plan.stalledHours += 1;
  }
  plan.lastOwnedCount = ownCount;
  plan.updatedHour = perception.hourIndex;

  const provName = (id: string | null) => (id ? PROVINCE_MAP[id]?.name ?? id : 'frontier');
  const nationName = (fid: FactionId | null) => (fid ? getFactionDef(fid).name : 'rivals');

  // 1. Check urgent homeland defense
  const threatened = ownProvs
    .filter((p) => p.underAttack || getHostileUnitsInProvince(perception, p.id).length > 0)
    .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
  if (threatened.length > 0) {
    const t = threatened[0];
    const localOwn = estimateForceStrength(perception.ownUnits.filter((u) => u.provinceId === t.id));
    const localEnemy = estimateForceStrength(getHostileUnitsInProvince(perception, t.id));
    if (localEnemy > localOwn * 0.9 || t.isCapital) {
      plan.stance = 'defend';
      plan.targetProvinceId = t.id;
      plan.stagingProvinceId = t.id;
      plan.targetFactionId = getHostileUnitsInProvince(perception, t.id)[0]?.owner ?? plan.targetFactionId;
      plan.strategyNote = `Defending ${provName(t.id)} — pulling reserves to break enemy push`;
      return plan;
    }
  }

  // 2. Detect stall & trigger strategic pivot (except simple direct rush bots)
  const canPivot = strategyId !== 'starter_cpp' && strategyId !== 'starter_python';
  let avoidProvinceId: string | null = null;
  let avoidFactionId: FactionId | null = null;
  if (canPivot && plan.stalledHours >= 4) {
    plan.pivotCount += 1;
    plan.stalledHours = 0;
    avoidProvinceId = plan.targetProvinceId;
    if (plan.pivotCount % 2 === 0) {
      avoidFactionId = plan.targetFactionId;
    }
  }

  // 3. Evaluate all visible/known border entry opportunities (strictly fog-safe)
  const candidates: Array<{
    targetId: string;
    stagingId: string;
    owner: FactionId;
    enemyPower: number;
    stagingPower: number;
    fortLvl: number;
    moralePct: number;
    score: number;
  }> = [];

  for (const ownP of ownProvs) {
    const stagingPower = estimateForceStrength(
      perception.ownUnits.filter((u) => u.provinceId === ownP.id && UNIT_DEFS[u.type].domain === 'land')
    );
    for (const nId of ownP.neighbors) {
      if (ownSet.has(nId)) continue;
      const np = perception.provinces[nId];
      if (!np || np.isSea || !np.owner || np.owner === perception.factionId) continue;
      if (!isHostilePerceived(perception, np.owner)) continue;

      const enemies = getHostileUnitsInProvince(perception, nId);
      const enemyPower = estimateForceStrength(enemies);
      const fortLvl = np.buildings?.fort ?? 0;
      const moralePct = np.moralePct ?? 100;

      // Prefer unguarded / weak / low-morale / high-VP border provinces (flanking over head-on meatgrinder)
      let score =
        np.vpValue * 2.2 +
        (np.isCapital ? 26 : 0) +
        (enemies.length === 0 ? 55 : Math.max(-45, (stagingPower - enemyPower * (1 + fortLvl * 0.15)) * 0.9)) +
        (100 - moralePct) * 0.4 -
        fortLvl * 12;

      if (nId === avoidProvinceId) score -= 140;
      if (np.owner === avoidFactionId) score -= 90;

      candidates.push({
        targetId: nId,
        stagingId: ownP.id,
        owner: np.owner,
        enemyPower,
        stagingPower,
        fortLvl,
        moralePct,
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  const totalOwnPower = estimateForceStrength(perception.ownUnits);
  const totalVisEnemy = estimateForceStrength(
    perception.visibleEnemyUnits.filter((u) => isHostilePerceived(perception, u.owner))
  );

  if (best) {
    plan.targetFactionId = best.owner;
    plan.targetProvinceId = best.targetId;
    plan.stagingProvinceId = best.stagingId;

    if (avoidProvinceId && best.targetId !== avoidProvinceId) {
      plan.stance = 'flank';
      plan.strategyNote = `Pivoted to flank ${nationName(best.owner)} via ${provName(best.targetId)} from ${provName(best.stagingId)}`;
    } else if (best.enemyPower === 0) {
      plan.stance = strategyId === 'killer_bot' ? 'blitz' : 'conquer';
      plan.strategyNote = `Seizing undefended ${provName(best.targetId)} (${nationName(best.owner)}) from ${provName(best.stagingId)}`;
    } else if (best.stagingPower >= best.enemyPower * (1 + best.fortLvl * 0.15) * 1.1) {
      plan.stance = strategyId === 'killer_bot' ? 'blitz' : 'conquer';
      plan.strategyNote = `Spearhead assault on ${provName(best.targetId)} (${nationName(best.owner)}) from ${provName(best.stagingId)}`;
    } else if (totalVisEnemy > 0 && totalOwnPower < totalVisEnemy * 0.72) {
      plan.stance = 'buildup';
      plan.strategyNote = `Building armor & stacking at ${provName(best.stagingId)} before striking ${provName(best.targetId)}`;
    } else if (best.fortLvl >= 1 || best.enemyPower > best.stagingPower) {
      plan.stance = 'siege';
      plan.strategyNote = `Concentrating force at ${provName(best.stagingId)} to siege ${provName(best.targetId)} (${nationName(best.owner)})`;
    } else {
      plan.stance = 'flank';
      plan.strategyNote = `Flanking ${nationName(best.owner)} at ${provName(best.targetId)} via ${provName(best.stagingId)}`;
    }
    return plan;
  }

  // No active war border found: plan around weakest known neutral/peace border
  const fallbackTarget = ownProvs
    .flatMap((ownP) =>
      ownP.neighbors
        .map((nId) => ({ ownP, np: perception.provinces[nId] }))
        .filter(
          (x) =>
            x.np &&
            !x.np.isSea &&
            x.np.owner &&
            x.np.owner !== perception.factionId &&
            perception.diplomacy[x.np.owner] !== 'coalition'
        )
    )
    .sort((a, b) => (b.np?.vpValue ?? 0) - (a.np?.vpValue ?? 0))[0];

  if (fallbackTarget?.np) {
    plan.stance = 'buildup';
    plan.targetFactionId = fallbackTarget.np.owner;
    plan.targetProvinceId = fallbackTarget.np.id;
    plan.stagingProvinceId = fallbackTarget.ownP.id;
    plan.strategyNote = `Staging forces at ${provName(fallbackTarget.ownP.id)} watching ${provName(fallbackTarget.np.id)}`;
  } else {
    plan.stance = 'buildup';
    plan.targetFactionId = null;
    plan.targetProvinceId = null;
    plan.stagingProvinceId = ownProvs[0]?.id ?? null;
    plan.strategyNote = 'Expanding economy & consolidating homeland defenses';
  }
  return plan;
}

function coordinateConquestMoves(
  perception: CountryPerception,
  plan: BotMemory['activePlan'],
  alreadyAssigned: Set<string>
): Array<{ unitId: string; targetProvinceId: string }> {
  const extra: Array<{ unitId: string; targetProvinceId: string }> = [];
  if (!plan.stagingProvinceId && !plan.targetProvinceId) return extra;

  const idleRearLand = perception.ownUnits.filter(
    (u) =>
      !u.toProvinceId &&
      !alreadyAssigned.has(u.id) &&
      UNIT_DEFS[u.type].domain === 'land' &&
      getHostileUnitsInProvince(perception, u.provinceId).length === 0
  );
  if (idleRearLand.length === 0) return extra;

  for (const unit of idleRearLand) {
    const destId =
      plan.stance === 'defend'
        ? plan.targetProvinceId
        : unit.provinceId === plan.stagingProvinceId &&
            plan.targetProvinceId &&
            isHostilePerceived(perception, perception.provinces[plan.targetProvinceId]?.owner ?? null)
          ? (() => {
              const target = perception.provinces[plan.targetProvinceId!];
              const enemies = getHostileUnitsInProvince(perception, plan.targetProvinceId!);
              const stackPower = estimateForceStrength(
                perception.ownUnits.filter(
                  (u) => u.provinceId === unit.provinceId && UNIT_DEFS[u.type].domain === 'land'
                )
              );
              const enemyPower = estimateForceStrength(enemies) * (1 + (target?.buildings?.fort ?? 0) * 0.15);
              return enemies.length === 0 || stackPower >= enemyPower * 1.05 ? plan.targetProvinceId : null;
            })()
          : plan.stagingProvinceId;

    if (!destId || destId === unit.provinceId) continue;
    const route = findRoute(unit.provinceId, destId, 'land');
    if (route && route.length > 0) {
      extra.push({ unitId: unit.id, targetProvinceId: destId });
    }
  }
  return extra;
}

export function canLaunchMissilePerceived(
  perception: CountryPerception,
  fromProvinceId: string,
  targetProvinceId: string,
  kind: 'conventional' | 'nuclear'
): boolean {
  const mDef = MISSILE_DEFS[kind];
  const fromP = perception.provinces[fromProvinceId];
  const targetP = perception.provinces[targetProvinceId];
  if (!fromP || !targetP || fromP.owner !== perception.factionId || fromP.isSea || targetP.isSea) return false;
  if (!isHostilePerceived(perception, targetP.owner)) return false;
  if ((fromP.buildings?.silo ?? 0) < mDef.minSiloLevel) return false;
  if (mDef.requiresTech && !perception.tech.unlocked.includes(mDef.requiresTech)) return false;
  if (getProvinceDistanceHops(fromProvinceId, targetProvinceId) > mDef.rangeHops) return false;
  return canAfford(perception.resources, mDef.cost);
}

export function canRecruitOfficerPerceived(
  perception: CountryPerception,
  officerId: string
): boolean {
  if (perception.ownOfficerIds.includes(officerId)) return false;
  const oDef = getOfficerDef(officerId);
  if (!oDef) return false;
  return perception.resources.funds >= oDef.costFunds && perception.resources.rare >= oDef.costRare;
}

export function pickBestMissileStrike(
  perception: CountryPerception,
  preferNuclear: boolean,
  reserveFunds = 240
): { fromProvinceId: string; targetProvinceId: string; kind: 'conventional' | 'nuclear' } | null {
  const silos = getOwnProvinces(perception).filter((p) => (p.buildings?.silo ?? 0) >= 1);
  if (silos.length === 0) return null;

  const kinds: Array<'conventional' | 'nuclear'> = preferNuclear
    ? ['nuclear', 'conventional']
    : ['conventional'];

  const targets = Object.values(perception.provinces)
    .filter((p) => !p.isSea && p.isVisible && isHostilePerceived(perception, p.owner))
    .map((p) => {
      const enemies = getHostileUnitsInProvince(perception, p.id);
      const score =
        (p.isCapital ? 80 : 0) +
        p.vpValue * 2.5 +
        enemies.length * 28 +
        (p.buildings?.industry ?? 0) * 10 +
        (p.buildings?.silo ?? 0) * 20;
      return { id: p.id, score, enemies: enemies.length, isCapital: p.isCapital };
    })
    .filter((t) => t.isCapital || t.enemies >= 2 || t.score >= 55)
    .sort((a, b) => b.score - a.score);

  for (const kind of kinds) {
    const cost = MISSILE_DEFS[kind].cost;
    if (perception.resources.funds < (cost.funds ?? 0) + reserveFunds) continue;
    for (const silo of silos) {
      for (const target of targets) {
        if (canLaunchMissilePerceived(perception, silo.id, target.id, kind)) {
          return { fromProvinceId: silo.id, targetProvinceId: target.id, kind };
        }
      }
    }
  }
  return null;
}

export function pickSmartTribute(
  perception: CountryPerception,
  reserveFunds = 360
): { targetFactionId: FactionId } | null {
  if (perception.resources.funds < 120 + reserveFunds) return null;
  const candidate = Object.entries(perception.diplomacy)
    .filter(([, s]) => s === 'peace')
    .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
    .filter((c) => c.rel >= -20 && c.rel < 40)
    .sort((a, b) => b.rel - a.rel)[0];
  return candidate ? { targetFactionId: candidate.fid } : null;
}

export function pickSmartOfficerAssignment(
  perception: CountryPerception
): { officerId: string; provinceId: string } | null {
  if (perception.ownOfficers.length === 0) return null;
  const ownProvs = getOwnProvinces(perception);
  if (ownProvs.length <= 1) return null;

  const isFrontline = (id: string) =>
    Boolean(
      perception.provinces[id]?.neighbors.some((nid) =>
        isHostilePerceived(perception, perception.provinces[nid]?.owner ?? null)
      )
    );

  const threatened = ownProvs
    .filter((p) => p.underAttack || getHostileUnitsInProvince(perception, p.id).length > 0)
    .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
  const frontline = ownProvs
    .filter((p) => isFrontline(p.id))
    .sort((a, b) => b.vpValue - a.vpValue);
  const bestEcon = [...ownProvs].sort(
    (a, b) => (b.buildings?.industry ?? 0) - (a.buildings?.industry ?? 0) || b.vpValue - a.vpValue
  );
  const bestSilo = ownProvs
    .filter((p) => (p.buildings?.silo ?? 0) >= 1)
    .sort((a, b) => (b.buildings?.silo ?? 0) - (a.buildings?.silo ?? 0));
  const bestCoastal = ownProvs
    .filter((p) => p.isCoastal)
    .sort((a, b) => (b.buildings?.navalbase ?? 0) - (a.buildings?.navalbase ?? 0) || b.vpValue - a.vpValue);

  for (const off of perception.ownOfficers) {
    const def = getOfficerDef(off.id);
    if (!def) continue;
    let ideal: string | undefined;
    if (def.bonusKind === 'defense' || def.bonusKind === 'air') {
      ideal = threatened[0]?.id ?? frontline[0]?.id;
    } else if (def.bonusKind === 'attack') {
      ideal = frontline[0]?.id ?? threatened[0]?.id;
    } else if (def.bonusKind === 'range') {
      ideal = bestSilo[0]?.id ?? frontline[0]?.id;
    } else if (def.bonusKind === 'naval') {
      ideal = bestCoastal[0]?.id;
    } else if (def.bonusKind === 'economy') {
      ideal = bestEcon[0]?.id;
    }
    if (ideal && ideal !== off.provinceId) {
      return { officerId: off.id, provinceId: ideal };
    }
  }
  return null;
}
