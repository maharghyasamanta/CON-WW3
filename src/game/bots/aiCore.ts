import {
  BUILDING_DEFS,
  MARKET_LOT_SIZE,
  MISSILE_DEFS,
  NEUTRAL_FACTION_ID,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SECONDS_PER_GAME_HOUR,
  TECH_MAP,
  UNIT_DEFS,
  createInitialMarket,
  emptyResources,
  getFactionDef,
} from '../mapData';
import { getOfficerDef } from '../officers';
import {
  canAfford,
  canRecruitUnit,
  canStartResearchNode,
  findRoute,
  getBuildingCost,
  getMarketBuyCost,
  getProvinceDistanceHops,
  getTechModifiers,
} from '../rules';
import { BuildingType, FactionId, GameState, MissileKind, TradeableResourceKey, UnitType } from '../types';
import {
  AiAction,
  BotMemory,
  BotStrategy,
  CountryBot,
  CountryPerception,
  CountryView,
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
 * Shared between fog-safe AI view (Stage 5) and rendered Fog of War (Stage 4).
 */
export function computeVisibleProvinces(state: GameState, factionId: FactionId): Set<string> {
  const visible = new Set<string>();
  const nation = state.nations[factionId];
  if (!nation || factionId === NEUTRAL_FACTION_ID) return visible;

  const isFriendly = (owner: FactionId) =>
    owner === factionId || nation.diplomacy[owner] === 'coalition';

  const revealHops = (startId: string, hops: number) => {
    const queue: Array<[string, number]> = [[startId, 0]];
    const seen = new Set<string>([startId]);
    visible.add(startId);
    while (queue.length > 0) {
      const [cur, d] = queue.shift()!;
      if (d >= hops) continue;
      const def = PROVINCE_MAP[cur];
      if (!def) continue;
      for (const nextId of [...def.neighbors, ...(def.seaNeighbors ?? [])]) {
        visible.add(nextId);
        if (!seen.has(nextId)) {
          seen.add(nextId);
          queue.push([nextId, d + 1]);
        }
      }
    }
  };

  for (const pState of Object.values(state.provinces)) {
    if (isFriendly(pState.owner)) {
      const aaRadar = (pState.buildings.antiair ?? 0) >= 2 ? 2 : 1;
      revealHops(pState.id, aaRadar);
    }
  }

  const techVision = getTechModifiers(nation).visionBonus;
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (isFriendly(u.owner)) {
      const uDef = UNIT_DEFS[u.type];
      const extra = uDef?.visionRange ?? 0;
      const ownerVision = u.owner === factionId ? techVision : 0;
      revealHops(u.provinceId, 1 + extra + (extra > 0 ? ownerVision : 0));
      if (u.toProvinceId) visible.add(u.toProvinceId);
    }
  }

  return visible;
}

/**
 * Strictly Fog-Safe View builder: NEVER leaks hidden units, fogged province owners/buildings/queues,
 * rival resources, or BotMemory references inside the view object.
 */
export function buildView(
  state: GameState,
  factionId: FactionId,
  memory?: BotMemory
): CountryView {
  const nation = state.nations[factionId];
  const visibleProvinceIds = computeVisibleProvinces(state, factionId);
  const hourIndex = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);

  const provinces: Record<string, PerceivedProvince> = {};
  for (const def of PROVINCE_DEFS) {
    const pState = state.provinces[def.id];
    const isVisible = visibleProvinceIds.has(def.id);
    const isOwn = Boolean(pState && pState.owner === factionId);

    if (memory && isVisible && pState && !def.isSea) {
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
      owner: isVisible && pState ? pState.owner : (memory?.lastSeenOwners[def.id] ?? null),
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
      name: u.name,
      type: u.type,
      owner: u.owner,
      provinceId: u.provinceId,
      hp: u.hp,
      maxHp: u.maxHp,
      size: u.size ?? 1,
      loadout: u.loadout ?? 'standard',
      toProvinceId: u.toProvinceId,
      vetRank: u.vetRank,
    };

    if (u.owner === factionId) {
      ownUnits.push(perceived);
      continue;
    }

    if (!visibleProvinceIds.has(u.provinceId)) continue;

    // Stealth units in visible non-own provinces only spotted if own/coalition occupies adjacent tactical sensor
    if (nation && nation.diplomacy[u.owner] === 'coalition') {
      visibleAllyUnits.push(perceived);
    } else {
      visibleEnemyUnits.push(perceived);
      if (memory) {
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
  }

  if (memory) {
    if (memory.lastOwnUnitCount > 0 && ownUnits.length < memory.lastOwnUnitCount) {
      memory.recentLosses += memory.lastOwnUnitCount - ownUnits.length;
    }
    memory.lastOwnUnitCount = ownUnits.length;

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
  }

  return {
    factionId,
    day: state.day,
    hour: state.hour,
    hourIndex,
    doctrine: getFactionDef(factionId).doctrine ?? 'expansionist',
    vpTarget: state.vpTarget,
    resources: nation ? { ...nation.resources } : emptyResources(),
    market: state.market
      ? { prices: { ...state.market.prices }, volumeWindow: { ...state.market.volumeWindow } }
      : createInitialMarket(),
    tech: nation
      ? {
          unlocked: [...nation.tech.unlocked],
          activeSlots: nation.tech.activeSlots.map((s) => ({ ...s })),
        }
      : { unlocked: [], activeSlots: [] },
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
  };
}

export function buildCountryPerception(
  state: GameState,
  factionId: FactionId,
  memory: BotMemory = createEmptyBotMemory()
): CountryPerception {
  const view = buildView(state, factionId, memory);
  return { ...view, memory };
}

export function isHostilePerceived(perception: CountryView, other: FactionId | null): boolean {
  if (!other || other === perception.factionId || other === NEUTRAL_FACTION_ID) return false;
  return perception.diplomacy[other] === 'war';
}

export function getOwnProvinces(perception: CountryView): PerceivedProvince[] {
  return Object.values(perception.provinces).filter(
    (p) => p.owner === perception.factionId && !p.isSea
  );
}

export function canStartResearchPerceived(perception: CountryView, techId: string): boolean {
  return canStartResearchNode(
    techId,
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
    },
    perception.day
  ).ok;
}

export function canStartBuildPerceived(
  perception: CountryView,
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
  perception: CountryView,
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
      rallyProvinceId: null,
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

export function estimateUnitStrength(
  u: Pick<PerceivedUnit, 'type' | 'hp' | 'maxHp' | 'vetRank'> & { size?: number }
): number {
  const def = UNIT_DEFS[u.type];
  const hpRatio = u.maxHp > 0 ? Math.max(0.25, u.hp / u.maxHp) : 1;
  return (def.attack * 1.1 + def.defense * 0.85) * hpRatio * (1 + u.vetRank * 0.12) * Math.sqrt(Math.max(1, u.size ?? 1));
}

export function estimateForceStrength(
  units: Array<Pick<PerceivedUnit, 'type' | 'hp' | 'maxHp' | 'vetRank'> & { size?: number }>
): number {
  let total = 0;
  for (const u of units) total += estimateUnitStrength(u);
  return total;
}

export function getHostileUnitsInProvince(
  perception: CountryView,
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

export function toCountryBot(strategy: BotStrategy): CountryBot {
  return {
    id: strategy.id,
    name: strategy.name,
    sourceLabel: strategy.sourceLabel,
    summary: strategy.summary,
    decide(view: CountryView, memory: BotMemory, rng: () => number): AiAction[] {
      const perception: CountryPerception = { ...view, memory };
      return executeStrategy(perception, strategy, rng);
    },
  };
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

  const usePlanner = strategy.useCampaignPlanner !== false;
  const plan = usePlanner ? updateCampaignPlan(perception, strategy.id) : null;

  // Working budget ensures every decision is validated strictly against player rules
  const simResources = { ...perception.resources };
  const simSlots = perception.tech.activeSlots.map((s) => ({ ...s }));
  const simView: CountryPerception = {
    ...perception,
    resources: simResources,
    tech: {
      unlocked: [...perception.tech.unlocked],
      activeSlots: simSlots,
    },
    provinces: Object.fromEntries(
      Object.entries(perception.provinces).map(([id, p]) => [id, { ...p }])
    ),
  };

  // Market balancing before purchases
  const marketPick = strategy.pickMarketTrade?.(simView, rng);
  if (marketPick && marketPick.amount > 0) {
    if (marketPick.kind === 'market_buy') {
      const cost = getMarketBuyCost(simView.market, marketPick.resource, marketPick.amount);
      if (simResources.money >= cost) {
        simResources.money -= cost;
        simResources[marketPick.resource] += marketPick.amount;
        actions.push({
          kind: 'market_buy',
          factionId,
          marketResource: marketPick.resource,
          marketAmount: marketPick.amount,
        });
      }
    } else if (simResources[marketPick.resource] >= marketPick.amount) {
      actions.push({
        kind: 'market_sell',
        factionId,
        marketResource: marketPick.resource,
        marketAmount: marketPick.amount,
      });
    }
  }

  // Up to 2 concurrent research slots!
  for (let s = 0; s < 2; s++) {
    const techId = strategy.pickResearch(simView, rng);
    if (!techId || !canStartResearchPerceived(simView, techId)) break;
    const node = TECH_MAP[techId];
    if (!node) break;
    for (const [k, v] of Object.entries(node.cost)) {
      const key = k as keyof typeof simResources;
      simResources[key] = Math.max(0, (simResources[key] ?? 0) - (v ?? 0));
    }
    simSlots.push({ techId, remainingSec: node.researchSec, totalSec: node.researchSec });
    actions.push({ kind: 'research', factionId, techId });
  }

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
      for (const [k, v] of Object.entries(mDef.cost)) {
        const key = k as keyof typeof simResources;
        simResources[key] = Math.max(0, (simResources[key] ?? 0) - (v ?? 0));
      }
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
    simView.resources.money >= 260
  ) {
    simResources.money -= 260;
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
      simView.resources.money >= oDef.costMoney &&
      simView.resources.rare >= oDef.costRare
    ) {
      simResources.money -= oDef.costMoney;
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

  for (let i = 0; i < 4; i++) {
    const build = strategy.pickBuild(simView, rng);
    if (!build || !canStartBuildPerceived(simView, build.provinceId, build.buildingType)) break;
    const p = simView.provinces[build.provinceId];
    if (!p?.buildings) break;
    const bCost = getBuildingCost(build.buildingType, p.buildings[build.buildingType] ?? 0);
    for (const [k, v] of Object.entries(bCost)) {
      const key = k as keyof typeof simResources;
      simResources[key] = Math.max(0, (simResources[key] ?? 0) - (v ?? 0));
    }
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
    for (const [k, v] of Object.entries(uCost)) {
      const key = k as keyof typeof simResources;
      simResources[key] = Math.max(0, (simResources[key] ?? 0) - (v ?? 0));
    }
    const p = simView.provinces[recruit.provinceId];
    if (p) p.productionQueueLen = (p.productionQueueLen ?? 0) + 1;
    actions.push({
      kind: 'recruit',
      factionId,
      provinceId: recruit.provinceId,
      unitType: recruit.unitType,
    });
  }

  const loadoutPick = strategy.pickLoadout?.(simView, rng);
  if (loadoutPick) {
    actions.push({
      kind: 'loadout',
      factionId,
      unitId: loadoutPick.unitId,
      loadout: loadoutPick.loadout,
    });
  }

  const moves = strategy.pickMoves(perception, rng);
  const validOwnUnitIds = new Set(perception.ownUnits.map((u) => u.id));
  const assignedUnitIds = new Set<string>();
  for (const m of moves) {
    if (!validOwnUnitIds.has(m.unitId)) continue;
    const unit = perception.ownUnits.find((u) => u.id === m.unitId);
    if (!unit || unit.toProvinceId) continue;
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

  if (plan) {
    const extraConquestMoves = coordinateConquestMoves(perception, plan, assignedUnitIds);
    for (const m of extraConquestMoves) {
      actions.push({
        kind: 'move',
        factionId,
        unitId: m.unitId,
        targetProvinceId: m.targetProvinceId,
      });
    }
  }

  return actions;
}

export function updateCampaignPlan(
  perception: CountryPerception,
  strategyId: string
): BotMemory['activePlan'] {
  const plan = perception.memory.activePlan;
  const ownProvs = getOwnProvinces(perception);
  const ownCount = ownProvs.length;
  const ownSet = new Set(ownProvs.map((p) => p.id));

  if (plan.lastOwnedCount > 0 && ownCount > plan.lastOwnedCount) {
    plan.stalledHours = 0;
  } else if (plan.updatedHour !== -1 && perception.hourIndex > plan.updatedHour) {
    plan.stalledHours += 1;
  }
  plan.lastOwnedCount = ownCount;
  plan.updatedHour = perception.hourIndex;

  const provName = (id: string | null) => (id ? PROVINCE_MAP[id]?.name ?? id : 'frontier');
  const nationName = (fid: FactionId | null) => (fid ? getFactionDef(fid).name : 'rivals');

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

      let score =
        np.vpValue * 2.2 +
        (np.isCapital ? 26 : 0) +
        (enemies.length === 0 ? 55 : Math.max(-45, (stagingPower - enemyPower * (1 + fortLvl * 0.14)) * 0.9)) +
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
    } else if (best.stagingPower >= best.enemyPower * (1 + best.fortLvl * 0.14) * 1.1) {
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
              const enemyPower = estimateForceStrength(enemies) * (1 + (target?.buildings?.fort ?? 0) * 0.14);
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
  perception: CountryView,
  fromProvinceId: string,
  targetProvinceId: string,
  kind: MissileKind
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
  perception: CountryView,
  officerId: string
): boolean {
  if (perception.ownOfficerIds.includes(officerId)) return false;
  const oDef = getOfficerDef(officerId);
  if (!oDef) return false;
  return perception.resources.money >= oDef.costMoney && perception.resources.rare >= oDef.costRare;
}

export function pickBestMissileStrike(
  perception: CountryView,
  preferNuclear: boolean,
  reserveMoney = 450
): { fromProvinceId: string; targetProvinceId: string; kind: MissileKind } | null {
  const silos = getOwnProvinces(perception).filter((p) => (p.buildings?.silo ?? 0) >= 1);
  if (silos.length === 0) return null;

  const kinds: MissileKind[] = preferNuclear
    ? ['icbm', 'nuclear', 'chemical', 'cruise', 'ballistic', 'conventional']
    : ['cruise', 'ballistic', 'conventional'];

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
    if (perception.resources.money < (cost.money ?? 0) + reserveMoney) continue;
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

export function pickSmartMarketTrade(
  perception: CountryView,
  minMoneyReserve = 550
): { kind: 'market_buy' | 'market_sell'; resource: TradeableResourceKey; amount: number } | null {
  if (perception.resources.money >= minMoneyReserve) {
    const needed: TradeableResourceKey[] = ['electronics', 'components', 'rare', 'supplies', 'fuel'];
    for (const res of needed) {
      if (perception.resources[res] < 80) {
        const cost = getMarketBuyCost(perception.market, res, MARKET_LOT_SIZE);
        if (perception.resources.money - cost >= minMoneyReserve * 0.6) {
          return { kind: 'market_buy', resource: res, amount: MARKET_LOT_SIZE };
        }
      }
    }
  } else if (perception.resources.money < 260) {
    const surplus: TradeableResourceKey[] = ['supplies', 'fuel', 'components', 'rare', 'electronics'];
    for (const res of surplus) {
      if (perception.resources[res] >= 360) {
        return { kind: 'market_sell', resource: res, amount: MARKET_LOT_SIZE };
      }
    }
  }
  return null;
}

export function pickSmartLoadout(perception: CountryView): { unitId: string; loadout: 'medical_care' | 'engineering_teams' | 'crew_training' | 'heavy_loadouts' } | null {
  const unlocked = new Set(perception.tech.unlocked);
  const candidateLoadout = unlocked.has('loadout_heavy')
    ? 'heavy_loadouts'
    : unlocked.has('loadout_crew')
      ? 'crew_training'
      : unlocked.has('loadout_engineering')
        ? 'engineering_teams'
        : unlocked.has('loadout_medical')
          ? 'medical_care'
          : null;
  if (!candidateLoadout) return null;
  const u = perception.ownUnits.find((unit) => unit.loadout === 'standard');
  return u ? { unitId: u.id, loadout: candidateLoadout } : null;
}

export function pickSmartTribute(
  perception: CountryView,
  reserveMoney = 650
): { targetFactionId: FactionId } | null {
  if (perception.resources.money < 260 + reserveMoney) return null;
  const candidate = Object.entries(perception.diplomacy)
    .filter(([, s]) => s === 'peace')
    .map(([fid]) => ({ fid, rel: perception.relations[fid] ?? 0 }))
    .filter((c) => c.rel >= -20 && c.rel < 40)
    .sort((a, b) => b.rel - a.rel)[0];
  return candidate ? { targetFactionId: candidate.fid } : null;
}

export function pickSmartOfficerAssignment(
  perception: CountryView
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
