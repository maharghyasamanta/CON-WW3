import {
  BUILDING_DEFS,
  MARKET_LOT_SIZE,
  MISSILE_DEFS,
  NEUTRAL_FACTION_ID,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SECONDS_PER_GAME_HOUR,
  SPY_MISSION_DEFS,
  TECH_MAP,
  TECH_NODES,
  UNIT_DEFS,
  createInitialMarket,
  emptyResources,
  getDoctrineEarlyTechIds,
  getFactionDef,
  getNationTechLevel,
  getTechLevelCost,
  getTechLevelSec,
} from '../mapData';
import { getOfficerDef } from '../officers';
import {
  areCoalitionAllies,
  canAfford,
  canRecruitUnit,
  canStartResearchNode,
  findRoute,
  getBuildingCost,
  getMarketBuyCost,
  getProvinceDistanceHops,
  getTechModifiers,
} from '../rules';
import {
  AiLifecycleStage,
  BuildingType,
  FactionId,
  GameState,
  MilitaryDoctrine,
  MissileKind,
  SpyMissionType,
  StrategicFocusId,
  TradeableResourceKey,
  UnitType,
} from '../types';
import {
  AiAction,
  BotMemory,
  BotStrategy,
  BotStrategyId,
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
    owner === factionId || areCoalitionAllies(state, factionId, owner);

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

  // U5: Active Intelligence spy networks reveal target province + immediate neighbors through Fog of War
  for (const spy of state.spies ?? []) {
    if (spy.owner === factionId && spy.active && spy.type === 'intelligence') {
      revealHops(spy.provinceId, 1);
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
      terrain: def.terrain ?? 'plains',
      riverCrossings: [...(def.riverCrossings ?? [])],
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
      aaCooldownSec: isVisible && pState ? (pState.aaCooldownSec ?? 0) : 0,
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
      aaCooldownSec: u.aaCooldownSec ?? 0,
    };

    if (u.owner === factionId) {
      ownUnits.push(perceived);
      continue;
    }

    if (!visibleProvinceIds.has(u.provinceId)) continue;

    if (areCoalitionAllies(state, factionId, u.owner)) {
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

  const fDef = getFactionDef(factionId);
  const militaryDoctrine: MilitaryDoctrine =
    nation?.militaryDoctrine ?? fDef.militaryDoctrine ?? 'european';
  const viewBase: CountryView = {
    factionId,
    day: state.day,
    hour: state.hour,
    hourIndex,
    doctrine: fDef.doctrine ?? 'expansionist',
    militaryDoctrine,
    strategicFocus: nation?.strategicFocus,
    aiStage: nation?.aiStage ?? 'open',
    vpTarget: state.vpTarget,
    resources: nation ? { ...nation.resources } : emptyResources(),
    market: state.market
      ? { prices: { ...state.market.prices }, volumeWindow: { ...state.market.volumeWindow } }
      : createInitialMarket(),
    tech: nation
      ? {
          unlocked: [...nation.tech.unlocked],
          levels: { ...(nation.tech.levels ?? {}) },
          activeSlots: nation.tech.activeSlots.map((s) => ({ ...s })),
        }
      : { unlocked: [], levels: {}, activeSlots: [] },
    diplomacy: nation ? { ...nation.diplomacy } : {},
    relations: nation ? { ...nation.relations } : {},
    ownOfficerIds: (state.officers ?? []).filter((o) => o.owner === factionId).map((o) => o.id),
    ownOfficers: (state.officers ?? [])
      .filter((o) => o.owner === factionId)
      .map((o) => ({ id: o.id, provinceId: o.provinceId, level: o.level })),
    ownSpies: (state.spies ?? []).filter((s) => s.owner === factionId).map((s) => ({ ...s })),
    visibleProvinceIds,
    provinces,
    ownUnits,
    visibleEnemyUnits,
    visibleAllyUnits,
  };
  viewBase.strategicFocus = viewBase.strategicFocus ?? selectStrategicFocus(viewBase, nation?.botId);
  viewBase.aiStage = determineAiStage(viewBase, memory);
  return viewBase;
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
      militaryDoctrine: perception.militaryDoctrine,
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
      aaCooldownSec: p.aaCooldownSec ?? 0,
      buildings: p.buildings,
      captureProgress: 0,
      capturingBy: null,
      underAttackTimer: p.underAttack ? 1 : 0,
      rallyProvinceId: null,
      productionQueue: [],
    },
    {
      id: perception.factionId,
      militaryDoctrine: perception.militaryDoctrine,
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
  domain: 'land' | 'sea' | 'air',
  perception?: CountryView
): { targetId: string; hops: number } | null {
  let best: { targetId: string; hops: number } | null = null;
  for (const cid of candidates) {
    const route = findRoute(fromId, cid, domain, perception);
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

  const focus = perception.strategicFocus ?? selectStrategicFocus(perception, strategy.id);
  const aiStage = determineAiStage(perception, perception.memory);
  const usePlanner = strategy.useCampaignPlanner !== false;
  const plan = usePlanner ? updateCampaignPlan(perception, strategy.id) : null;

  // Working budget ensures every decision is validated strictly against player rules
  const simResources = { ...perception.resources };
  const simSlots = perception.tech.activeSlots.map((s) => ({ ...s }));
  const simLevels = { ...(perception.tech.levels ?? {}) };
  const simView: CountryPerception = {
    ...perception,
    strategicFocus: focus,
    aiStage,
    resources: simResources,
    tech: {
      unlocked: [...perception.tech.unlocked],
      levels: simLevels,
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

  // Up to 2 concurrent Lv.1-7 research slots (strategy pick first, then Doctrine/Focus/Upgrade fallback)
  for (let s = 0; s < 2; s++) {
    let techId = strategy.pickResearch(simView, rng);
    if (!techId || !canStartResearchPerceived(simView, techId)) {
      techId = pickDoctrineFocusTech(simView, focus, aiStage);
    }
    if (!techId || !canStartResearchPerceived(simView, techId)) break;
    const node = TECH_MAP[techId];
    if (!node) break;
    const targetLevel = getNationTechLevel(simView, techId) + 1;
    const cost = getTechLevelCost(techId, targetLevel);
    const sec = getTechLevelSec(techId, targetLevel);
    for (const [k, v] of Object.entries(cost)) {
      const key = k as keyof typeof simResources;
      simResources[key] = Math.max(0, (simResources[key] ?? 0) - (v ?? 0));
    }
    simSlots.push({ techId, targetLevel, remainingSec: sec, totalSec: sec });
    actions.push({ kind: 'research', factionId, techId });
  }

  const diplo = strategy.pickDiplomacy?.(simView, rng);
  if (
    diplo &&
    diplo.targetFactionId !== factionId &&
    diplo.targetFactionId !== NEUTRAL_FACTION_ID &&
    simView.diplomacy[diplo.targetFactionId] &&
    simView.diplomacy[diplo.targetFactionId] !== diplo.status &&
    // U4 Coalition Non-Aggression: never break coalition into war
    !(simView.diplomacy[diplo.targetFactionId] === 'coalition' && diplo.status === 'war')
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

  // U3 & U6 Buildings (strategy first, then Military Hospital / Local Industry lifecycle supplement)
  for (let i = 0; i < 4; i++) {
    let build = strategy.pickBuild(simView, rng);
    if (!build || !canStartBuildPerceived(simView, build.provinceId, build.buildingType)) {
      build = pickFocusLifecycleBuild(simView, aiStage);
    }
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

  // U1c & U6 Recruitment (strategy first, then Strategic Focus unit roster supplement)
  for (let i = 0; i < 6; i++) {
    let recruit = strategy.pickRecruit(simView, rng);
    if (!recruit || !canRecruitPerceived(simView, recruit.provinceId, recruit.unitType)) {
      recruit = pickFocusRecruit(simView, focus, rng);
    }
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

  // U5 Espionage: bots deploy intelligence, counter_ops, sabotage, or corruption within money reserves
  const spyPick = strategy.pickSpy?.(simView, rng) ?? pickSmartEspionage(simView, focus, rng);
  if (spyPick) {
    const sDef = SPY_MISSION_DEFS[spyPick.spyType];
    const targetP = perception.provinces[spyPick.provinceId];
    const validTarget =
      targetP &&
      !targetP.isSea &&
      (spyPick.spyType === 'counter_ops'
        ? targetP.owner === factionId
        : targetP.owner !== factionId && simView.diplomacy[targetP.owner ?? ''] !== 'coalition');
    if (sDef && validTarget && simResources.money >= sDef.costMoney) {
      simResources.money -= sDef.costMoney;
      actions.push({
        kind: 'spy_deploy',
        factionId,
        provinceId: spyPick.provinceId,
        spyType: spyPick.spyType,
      });
    }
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

  const coalitionTargets = getCoalitionReliefTargets(perception);
  const coalitionAllyProvSet = new Set<string>([
    ...coalitionTargets.underAttack.map((p) => p.id),
    ...coalitionTargets.threatenedFrontline.map((p) => p.id),
    ...(coalitionTargets.hasSharedWar ? coalitionTargets.allyCapitals.map((p) => p.id) : []),
  ]);

  const moves = strategy.pickMoves(perception, rng);
  const validOwnUnitIds = new Set(perception.ownUnits.map((u) => u.id));
  const moveTargetsByUnit = new Map<string, string>();
  const protectedDefenseUnitIds = new Set<string>();

  for (const u of perception.ownUnits) {
    const prov = perception.provinces[u.provinceId];
    if (prov && prov.owner === factionId && (prov.underAttack || getHostileUnitsInProvince(perception, prov.id).length > 0)) {
      protectedDefenseUnitIds.add(u.id);
    }
  }

  for (const m of moves) {
    if (!validOwnUnitIds.has(m.unitId)) continue;
    if (moveTargetsByUnit.has(m.unitId)) continue;
    const unit = perception.ownUnits.find((u) => u.id === m.unitId);
    if (!unit || unit.toProvinceId) continue;
    const destProv = perception.provinces[m.targetProvinceId];
    const destOwner = destProv?.owner ?? null;
    // Allow moving into coalition ally territory only for active defense, threatened frontlines, or shared-war rallies
    if (
      destOwner &&
      destOwner !== factionId &&
      perception.diplomacy[destOwner] === 'coalition' &&
      !coalitionAllyProvSet.has(m.targetProvinceId)
    ) {
      continue;
    }
    const route = findRoute(unit.provinceId, m.targetProvinceId, UNIT_DEFS[unit.type].domain, perception);
    if (route && route.length > 0) {
      moveTargetsByUnit.set(m.unitId, m.targetProvinceId);
    }
  }

  // U4 & U6: Proactive Coalition Relief Expedition (can override non-urgent strategy moves when an ally is under attack)
  const reliefMoves = coordinateCoalitionReliefMoves(
    perception,
    coalitionTargets,
    moveTargetsByUnit,
    protectedDefenseUnitIds
  );
  for (const m of reliefMoves) {
    moveTargetsByUnit.set(m.unitId, m.targetProvinceId);
  }
  if (reliefMoves.length > 0 && plan) {
    const firstProv = PROVINCE_MAP[reliefMoves[0].targetProvinceId];
    const allyOwner = perception.provinces[reliefMoves[0].targetProvinceId]?.owner;
    const allyName = allyOwner && allyOwner !== factionId ? getFactionDef(allyOwner).name : 'coalition ally';
    const provLabel = firstProv?.name ?? reliefMoves[0].targetProvinceId;
    if (coalitionTargets.underAttack.length > 0) {
      plan.strategyNote = `Dispatching ${reliefMoves.length} relief unit${reliefMoves.length > 1 ? 's' : ''} to defend ${allyName} at ${provLabel}`;
    } else if (coalitionTargets.threatenedFrontline.length > 0) {
      plan.strategyNote = `Sending ${reliefMoves.length} reinforcement unit${reliefMoves.length > 1 ? 's' : ''} to ${allyName}'s front at ${provLabel}`;
    }
  }

  const assignedUnitIds = new Set<string>(moveTargetsByUnit.keys());
  for (const [unitId, targetProvinceId] of moveTargetsByUnit.entries()) {
    actions.push({
      kind: 'move',
      factionId,
      unitId,
      targetProvinceId,
    });
  }

  // U4 & U6: Hospital healing pull + remaining spare coalition aid
  const extraSupportMoves = coordinateCoalitionAndHospitalMoves(perception, assignedUnitIds);
  for (const m of extraSupportMoves) {
    actions.push({
      kind: 'move',
      factionId,
      unitId: m.unitId,
      targetProvinceId: m.targetProvinceId,
    });
    assignedUnitIds.add(m.unitId);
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
    const route = findRoute(unit.provinceId, destId, 'land', perception);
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
      const aaReloadBonus = (p.aaCooldownSec ?? 0) > 0 ? 45 : 0;
      const score =
        (p.isCapital ? 80 : 0) +
        p.vpValue * 2.5 +
        enemies.length * 28 +
        (p.buildings?.industry ?? 0) * 10 +
        (p.buildings?.silo ?? 0) * 20 +
        aaReloadBonus;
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

// ============================================================================
// STAGE U6: 8 STRATEGIC FOCUSES, 6 LIFECYCLE STAGES, ESPIONAGE & COALITION AID
// ============================================================================

export interface StrategicFocusSpec {
  id: StrategicFocusId;
  label: string;
  naval: boolean;
  techOrder: string[];
  unitOrder: UnitType[];
  buildOrder: BuildingType[];
}

export const STRATEGIC_FOCUS_DEFS: Record<StrategicFocusId, StrategicFocusSpec> = {
  tank_spearhead: {
    id: 'tank_spearhead',
    label: 'Tank Spearhead',
    naval: false,
    techOrder: ['arm_mbt', 'inf_mechanized', 'arm_ifv', 'arm_veteran', 'heli_attack', 'off_tank', 'elt_tank'],
    unitOrder: ['tank', 'mechanized', 'attack_heli', 'tank_destroyer', 'infantry'],
    buildOrder: ['industry', 'army_base', 'local_industry', 'hospital', 'airbase', 'fort'],
  },
  anti_tank_defense: {
    id: 'anti_tank_defense',
    label: 'Anti-Tank Defense',
    naval: false,
    techOrder: ['arm_td', 'inf_national_guard', 'sup_towed_arty', 'inf_motorized', 'sup_mobile_aa', 'off_infantry'],
    unitOrder: ['tank_destroyer', 'towed_artillery', 'infantry', 'mobile_aa', 'mechanized', 'tank'],
    buildOrder: ['fort', 'industry', 'hospital', 'recruiting', 'army_base', 'antiair'],
  },
  rocket_and_sam: {
    id: 'rocket_and_sam',
    label: 'Rocket & SAM Shield',
    naval: false,
    techOrder: ['sup_mobile_sam', 'sup_mobile_arty', 'sup_mlrs', 'sup_theater_defense', 'msl_guided', 'msl_ballistic', 'sup_mobile_radar'],
    unitOrder: ['sam', 'artillery', 'towed_artillery', 'mobile_aa', 'theater_defense', 'infantry'],
    buildOrder: ['industry', 'silo', 'antiair', 'army_base', 'hospital', 'fort'],
  },
  fighters: {
    id: 'fighters',
    label: 'Air Superiority & Strike',
    naval: false,
    techOrder: ['ftr_air_sup', 'ftr_strike', 'ftr_veteran', 'hvy_awacs', 'ftr_stealth_air', 'off_fixed_wing'],
    unitOrder: ['fighter', 'strike_fighter', 'stealth_fighter', 'awacs', 'bomber', 'mechanized'],
    buildOrder: ['airbase', 'industry', 'local_industry', 'hospital', 'army_base', 'antiair'],
  },
  helicopter_assault: {
    id: 'helicopter_assault',
    label: 'Helicopter Assault',
    naval: false,
    techOrder: ['heli_attack', 'heli_gunship', 'heli_veteran', 'inf_airborne', 'inf_naval', 'off_rotary', 'elt_attack_heli'],
    unitOrder: ['attack_heli', 'gunship', 'naval_infantry', 'infantry', 'recon', 'tank'],
    buildOrder: ['airbase', 'army_base', 'industry', 'hospital', 'recruiting', 'local_industry'],
  },
  mixed_fleet: {
    id: 'mixed_fleet',
    label: 'Mixed Coastal Fleet',
    naval: true,
    techOrder: ['nav_patrol', 'nav_corvette', 'nav_frigate', 'inf_naval', 'nav_destroyer', 'off_naval'],
    unitOrder: ['frigate', 'corvette', 'naval_infantry', 'destroyer', 'fighter', 'infantry'],
    buildOrder: ['navalbase', 'industry', 'hospital', 'local_industry', 'airbase', 'army_base'],
  },
  heavy_fleet: {
    id: 'heavy_fleet',
    label: 'Heavy Carrier Fleet',
    naval: true,
    techOrder: ['nav_corvette', 'nav_destroyer', 'nav_cruiser', 'nav_heli_carrier', 'nav_carrier', 'hvy_naval_patrol', 'off_naval'],
    unitOrder: ['destroyer', 'cruiser', 'frigate', 'carrier', 'strike_fighter', 'naval_infantry'],
    buildOrder: ['navalbase', 'industry', 'airbase', 'local_industry', 'hospital', 'army_base'],
  },
  submarines: {
    id: 'submarines',
    label: 'Submarine Raiders',
    naval: true,
    techOrder: ['sub_attack', 'sub_veteran', 'elt_aip_sub', 'sub_ballistic', 'nav_patrol', 'off_naval'],
    unitOrder: ['submarine', 'ssbn', 'frigate', 'corvette', 'infantry', 'towed_artillery'],
    buildOrder: ['navalbase', 'industry', 'local_industry', 'silo', 'hospital', 'army_base'],
  },
};

export const ALL_STRATEGIC_FOCUSES: StrategicFocusId[] = [
  'tank_spearhead',
  'anti_tank_defense',
  'rocket_and_sam',
  'fighters',
  'helicopter_assault',
  'mixed_fleet',
  'heavy_fleet',
  'submarines',
];

const BOT_BASE_FOCUS_MAP: Partial<Record<BotStrategyId, { land: StrategicFocusId; naval: StrategicFocusId }>> = {
  maharghya: { land: 'fighters', naval: 'heavy_fleet' },
  legend_3: { land: 'fighters', naval: 'heavy_fleet' },
  legend: { land: 'rocket_and_sam', naval: 'heavy_fleet' },
  legend_2: { land: 'tank_spearhead', naval: 'mixed_fleet' },
  conquest_heuristic: { land: 'anti_tank_defense', naval: 'mixed_fleet' },
  starter_python_plus: { land: 'anti_tank_defense', naval: 'mixed_fleet' },
  starter_python: { land: 'anti_tank_defense', naval: 'mixed_fleet' },
  starter_cpp: { land: 'tank_spearhead', naval: 'mixed_fleet' },
  kuldeep: { land: 'tank_spearhead', naval: 'submarines' },
  apex_bot: { land: 'rocket_and_sam', naval: 'submarines' },
  omni_bot: { land: 'anti_tank_defense', naval: 'mixed_fleet' },
  killer_bot: { land: 'tank_spearhead', naval: 'submarines' },
  killer_bot_2: { land: 'helicopter_assault', naval: 'submarines' },
  uno_v3: { land: 'fighters', naval: 'submarines' },
  uno_v4: { land: 'helicopter_assault', naval: 'mixed_fleet' },
  standard: { land: 'tank_spearhead', naval: 'mixed_fleet' },
};

export function selectStrategicFocus(
  perception: CountryView,
  botId?: BotStrategyId
): StrategicFocusId {
  const ownProvs = getOwnProvinces(perception);
  const coastalCount = ownProvs.filter((p) => p.isCoastal).length;
  const hasCoast = coastalCount > 0;
  const multiPort = coastalCount >= 2;
  const isIslandLike = hasCoast && coastalCount >= Math.ceil(ownProvs.length * 0.65);

  // Landlocked countries (Nepal, Bhutan, Afghanistan) must NEVER select naval focuses
  if (hasCoast && (perception.doctrine === 'naval' || isIslandLike)) {
    const botPair = botId ? BOT_BASE_FOCUS_MAP[botId] : undefined;
    if (perception.militaryDoctrine === 'eastern') return 'submarines';
    if (multiPort && perception.militaryDoctrine === 'western') return 'heavy_fleet';
    return botPair?.naval ?? (multiPort ? 'heavy_fleet' : 'mixed_fleet');
  }

  // Hostile neighbor composition can dynamically nudge focus
  const visibleEnemies = perception.visibleEnemyUnits;
  const enemyArmor = visibleEnemies.filter((u) => u.type === 'tank' || u.type === 'mechanized').length;
  const enemyAir = visibleEnemies.filter((u) => u.type === 'fighter' || u.type === 'bomber' || u.type === 'attack_heli').length;

  if (enemyArmor >= 3 && perception.militaryDoctrine !== 'eastern') {
    return 'anti_tank_defense';
  }
  if (enemyAir >= 3 && perception.resources.electronics >= 140) {
    return perception.militaryDoctrine === 'eastern' ? 'rocket_and_sam' : 'fighters';
  }

  if (botId && BOT_BASE_FOCUS_MAP[botId]) {
    const candidate = BOT_BASE_FOCUS_MAP[botId]!.land;
    if (hasCoast && multiPort && perception.resources.components >= 240 && botId === 'uno_v4') {
      return 'mixed_fleet';
    }
    return candidate;
  }

  if (perception.militaryDoctrine === 'western') {
    return perception.resources.fuel >= 220 ? 'helicopter_assault' : 'fighters';
  }
  if (perception.militaryDoctrine === 'eastern') {
    return perception.doctrine === 'fortified' ? 'rocket_and_sam' : 'tank_spearhead';
  }
  return perception.doctrine === 'fortified' ? 'anti_tank_defense' : 'fighters';
}

export function determineAiStage(
  perception: CountryView,
  memory?: BotMemory
): AiLifecycleStage {
  const ownProvs = getOwnProvinces(perception);
  const avgHpRatio =
    perception.ownUnits.length > 0
      ? perception.ownUnits.reduce((sum, u) => sum + u.hp / Math.max(1, u.maxHp), 0) /
        perception.ownUnits.length
      : 1;
  const recentLosses = memory?.recentLosses ?? 0;
  const combatPressure = memory?.combatPressure ?? 0;
  const activeWars = Object.values(perception.diplomacy).filter((s) => s === 'war').length;

  if (recentLosses >= 2 || avgHpRatio < 0.72 || combatPressure >= 2.2) {
    return 'replace_losses';
  }

  const totalEconLvls = ownProvs.reduce(
    (s, p) => s + (p.buildings?.industry ?? 0) + (p.buildings?.local_industry ?? 0),
    0
  );
  if (perception.day <= 1 && totalEconLvls < ownProvs.length && perception.ownUnits.length <= ownProvs.length + 2) {
    return 'open';
  }

  const unlockedHighLv = Object.values(perception.tech.levels ?? {}).some((lv) => lv >= 2);
  if (perception.day >= 4 && unlockedHighLv && perception.ownUnits.length >= Math.max(4, ownProvs.length)) {
    return 'upgrade';
  }

  if (totalEconLvls < Math.max(2, ownProvs.length) && activeWars === 0) {
    return 'grow_economy';
  }

  if (perception.ownUnits.length < Math.max(5, ownProvs.length + 1) && combatPressure < 1.2) {
    return 'mass_core';
  }

  return 'invade';
}

export function pickDoctrineFocusTech(
  perception: CountryView,
  focus: StrategicFocusId,
  stage: AiLifecycleStage
): string | null {
  if (perception.tech.activeSlots.length >= 2) return null;
  const early = getDoctrineEarlyTechIds(perception.militaryDoctrine);
  const focusSpec = STRATEGIC_FOCUS_DEFS[focus];

  // Early game prioritizes Doctrine chart early units first, then Focus core techs
  const ordered =
    perception.day <= 2
      ? [...early, ...focusSpec.techOrder]
      : [...focusSpec.techOrder, ...early];

  for (const tid of ordered) {
    if (canStartResearchPerceived(perception, tid)) {
      return tid;
    }
  }

  // In upgrade/midgame stage, push already-unlocked focus/doctrine nodes from Lv.1 -> Lv.2-7
  if (stage === 'upgrade' || perception.day >= 3) {
    const upgradeCandidates = [...new Set([...ordered, ...perception.tech.unlocked])];
    for (const tid of upgradeCandidates) {
      if (canStartResearchPerceived(perception, tid)) {
        return tid;
      }
    }
    for (const n of TECH_NODES) {
      if (canStartResearchPerceived(perception, n.id)) return n.id;
    }
  }
  return null;
}

export function pickFocusLifecycleBuild(
  perception: CountryView,
  stage: AiLifecycleStage
): { provinceId: string; buildingType: BuildingType } | null {
  const ownProvs = getOwnProvinces(perception)
    .filter((p) => (p.productionQueueLen ?? 0) === 0)
    .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
  if (ownProvs.length === 0) return null;

  // Injured cities / injured stationed units prioritize Military Hospital for HP/day healing
  const injuredProv = ownProvs.find((p) => {
    const cityLow = (p.moralePct ?? 100) < 88;
    const unitLow = perception.ownUnits.some((u) => u.provinceId === p.id && u.hp < u.maxHp * 0.85);
    return (cityLow || unitLow || stage === 'replace_losses') && (p.buildings?.hospital ?? 0) < 2;
  });
  if (injuredProv && canStartBuildPerceived(perception, injuredProv.id, 'hospital')) {
    return { provinceId: injuredProv.id, buildingType: 'hospital' };
  }

  // Economic expansion builds Local Industry alongside Arms Industry
  if (stage === 'grow_economy' || stage === 'open' || stage === 'upgrade') {
    for (const p of ownProvs) {
      if ((p.buildings?.local_industry ?? 0) < 2 && canStartBuildPerceived(perception, p.id, 'local_industry')) {
        return { provinceId: p.id, buildingType: 'local_industry' };
      }
    }
  }
  return null;
}

export function pickFocusRecruit(
  perception: CountryView,
  focus: StrategicFocusId,
  rng: () => number
): { provinceId: string; unitType: UnitType } | null {
  const ownProvs = getOwnProvinces(perception)
    .filter((p) => (p.productionQueueLen ?? 0) < 2)
    .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);
  if (ownProvs.length === 0) return null;

  const spec = STRATEGIC_FOCUS_DEFS[focus];
  const orderedProvs = spec.naval
    ? [...ownProvs].sort((a, b) => Number(b.isCoastal) - Number(a.isCoastal) || b.vpValue - a.vpValue)
    : ownProvs;
  const prov = rng() < 0.72 ? orderedProvs[0] : orderedProvs[Math.floor(rng() * orderedProvs.length)];

  for (const ut of spec.unitOrder) {
    if (canRecruitPerceived(perception, prov.id, ut)) {
      return { provinceId: prov.id, unitType: ut };
    }
  }
  return null;
}

export function pickSmartEspionage(
  perception: CountryView,
  focus: StrategicFocusId,
  rng: () => number
): { provinceId: string; spyType: SpyMissionType } | null {
  if (perception.ownSpies.length >= 3 || perception.resources.money < 360) return null;
  if (rng() > 0.45 && perception.ownSpies.length >= 1) return null;

  const ownProvs = getOwnProvinces(perception);
  const capital = ownProvs.find((p) => p.isCapital) ?? ownProvs[0];
  const activeWars = Object.entries(perception.diplomacy)
    .filter(([, s]) => s === 'war')
    .map(([fid]) => fid);

  // 1. Counter-Ops on own capital if at war or threatened
  if (
    capital &&
    (activeWars.length > 0 || perception.day >= 2) &&
    !perception.ownSpies.some((s) => s.type === 'counter_ops' && s.provinceId === capital.id) &&
    perception.resources.money >= SPY_MISSION_DEFS.counter_ops.costMoney + 220
  ) {
    return { provinceId: capital.id, spyType: 'counter_ops' };
  }

  // 2. Intelligence network on hostile frontier/capital to pierce Fog of War legitimately
  const enemyProvs = Object.values(perception.provinces).filter(
    (p) =>
      !p.isSea &&
      p.owner &&
      p.owner !== perception.factionId &&
      p.owner !== NEUTRAL_FACTION_ID &&
      perception.diplomacy[p.owner] !== 'coalition' &&
      (isHostilePerceived(perception, p.owner) || (perception.relations[p.owner] ?? 0) < 0)
  );
  if (enemyProvs.length === 0) return null;

  const existingTargets = new Set(perception.ownSpies.map((s) => s.provinceId));
  const intelTarget = enemyProvs
    .filter((p) => !existingTargets.has(p.id))
    .sort((a, b) => Number(!a.isVisible) - Number(!b.isVisible) || Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue)[0];

  if (
    intelTarget &&
    perception.ownSpies.filter((s) => s.type === 'intelligence').length < 2 &&
    perception.resources.money >= SPY_MISSION_DEFS.intelligence.costMoney + 200
  ) {
    return { provinceId: intelTarget.id, spyType: 'intelligence' };
  }

  // 3. Wartime sabotage / corruption against visible enemy high-value cities
  if (activeWars.length > 0) {
    const warTarget = enemyProvs
      .filter((p) => isHostilePerceived(perception, p.owner) && !existingTargets.has(p.id))
      .sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue)[0];
    if (warTarget) {
      const spyType: SpyMissionType =
        focus === 'fighters' || focus === 'rocket_and_sam' ? 'sabotage' : 'corruption';
      if (perception.resources.money >= SPY_MISSION_DEFS[spyType].costMoney + 260) {
        return { provinceId: warTarget.id, spyType };
      }
    }
  }
  return null;
}

export interface CoalitionReliefTargets {
  allyIds: FactionId[];
  hasSharedWar: boolean;
  underAttack: PerceivedProvince[];
  threatenedFrontline: PerceivedProvince[];
  counterAttack: PerceivedProvince[];
  allyCapitals: PerceivedProvince[];
}

export function getCoalitionReliefTargets(perception: CountryView): CoalitionReliefTargets {
  const allyIds = Object.entries(perception.diplomacy)
    .filter(([fid, status]) => fid !== perception.factionId && fid !== NEUTRAL_FACTION_ID && status === 'coalition')
    .map(([fid]) => fid as FactionId);
  if (allyIds.length === 0) {
    return {
      allyIds: [],
      hasSharedWar: false,
      underAttack: [],
      threatenedFrontline: [],
      counterAttack: [],
      allyCapitals: [],
    };
  }
  const allySet = new Set<string>(allyIds);
  const hasSharedWar = Object.values(perception.diplomacy).some((s) => s === 'war');

  const underAttack: PerceivedProvince[] = [];
  const threatenedFrontline: PerceivedProvince[] = [];
  const allyCapitals: PerceivedProvince[] = [];

  for (const p of Object.values(perception.provinces)) {
    if (p.isSea || !p.owner || !allySet.has(p.owner)) continue;
    if (p.isCapital) allyCapitals.push(p);
    const enemiesHere = getHostileUnitsInProvince(perception, p.id);
    if (p.underAttack || enemiesHere.length > 0) {
      underAttack.push(p);
      continue;
    }
    const bordersThreat = p.neighbors.some((nId) => {
      const np = perception.provinces[nId];
      if (!np || np.isSea) return false;
      return isHostilePerceived(perception, np.owner) || getHostileUnitsInProvince(perception, nId).length > 0;
    });
    if (bordersThreat) {
      threatenedFrontline.push(p);
    }
  }

  const byUrgency = (a: PerceivedProvince, b: PerceivedProvince) =>
    Number(b.isCapital) - Number(a.isCapital) ||
    getHostileUnitsInProvince(perception, b.id).length - getHostileUnitsInProvince(perception, a.id).length ||
    b.vpValue - a.vpValue;

  underAttack.sort(byUrgency);
  threatenedFrontline.sort(byUrgency);
  allyCapitals.sort((a, b) => b.vpValue - a.vpValue);

  const counterAttackIds = new Set<string>();
  const counterAttack: PerceivedProvince[] = [];
  for (const allyProv of [...underAttack, ...threatenedFrontline]) {
    for (const nId of allyProv.neighbors) {
      if (counterAttackIds.has(nId)) continue;
      const np = perception.provinces[nId];
      if (!np || np.isSea || !isHostilePerceived(perception, np.owner)) continue;
      counterAttackIds.add(nId);
      counterAttack.push(np);
    }
  }
  counterAttack.sort((a, b) => Number(b.isCapital) - Number(a.isCapital) || b.vpValue - a.vpValue);

  return {
    allyIds,
    hasSharedWar,
    underAttack,
    threatenedFrontline,
    counterAttack,
    allyCapitals,
  };
}

function coordinateCoalitionReliefMoves(
  perception: CountryPerception,
  targets: CoalitionReliefTargets,
  existingMoves: Map<string, string>,
  protectedDefenseUnitIds: Set<string>
): Array<{ unitId: string; targetProvinceId: string }> {
  const dispatches: Array<{ unitId: string; targetProvinceId: string }> = [];
  if (targets.allyIds.length === 0) return dispatches;

  const hasUrgent = targets.underAttack.length > 0;
  const hasFrontline = targets.threatenedFrontline.length > 0 && targets.hasSharedWar;
  const hasRally = targets.hasSharedWar && targets.allyCapitals.length > 0;
  if (!hasUrgent && !hasFrontline && !hasRally) return dispatches;

  const allyProvTargetIds = new Set<string>(
    hasUrgent
      ? targets.underAttack.map((p) => p.id)
      : [
          ...targets.underAttack.map((p) => p.id),
          ...targets.threatenedFrontline.map((p) => p.id),
        ]
  );

  // Own capital guard: keep at least 1 healthy unit in own capital if we have multiple spare healthy units
  const ownCapital = getOwnProvinces(perception).find((p) => p.isCapital);
  const capitalHealthyUnits = ownCapital
    ? perception.ownUnits.filter(
        (u) => u.provinceId === ownCapital.id && !u.toProvinceId && u.hp >= u.maxHp * 0.55
      )
    : [];
  const reservedCapitalGuardId =
    capitalHealthyUnits.length >= 2 || (capitalHealthyUnits.length === 1 && perception.ownUnits.length <= 2)
      ? capitalHealthyUnits[0].id
      : null;

  // Candidate spare healthy units (never strip actively attacked own provinces, never suicide heavily damaged units)
  const candidates = perception.ownUnits.filter((u) => {
    if (u.toProvinceId) return false;
    if (protectedDefenseUnitIds.has(u.id)) return false;
    if (reservedCapitalGuardId && u.id === reservedCapitalGuardId) return false;
    if (u.hp < u.maxHp * 0.55) return false;
    const assignedDest = existingMoves.get(u.id);
    if (assignedDest && allyProvTargetIds.has(assignedDest)) return false;
    // If NOT urgent, only use idle units (don't override active strategy moves)
    if (!hasUrgent && assignedDest) return false;
    // Don't pull a unit off an active attack against an enemy province unless an ally is under urgent attack
    if (assignedDest) {
      const destOwner = perception.provinces[assignedDest]?.owner ?? null;
      const attackingOwnFront = isHostilePerceived(perception, destOwner);
      if (attackingOwnFront && !hasUrgent) return false;
    }
    return true;
  });

  if (candidates.length === 0) return dispatches;

  const targetList = hasUrgent
    ? targets.underAttack
    : hasFrontline
      ? targets.threatenedFrontline
      : targets.allyCapitals;

  const maxDispatches = hasUrgent
    ? Math.max(1, Math.min(4, Math.ceil(candidates.length * 0.6)))
    : hasFrontline
      ? Math.max(1, Math.min(3, Math.ceil(candidates.length * 0.4)))
      : 1;

  // If a healthy unit is ALREADY sitting inside a threatened/calm allied province during urgent/frontline war,
  // allow it to counter-attack an adjacent hostile province threatening the ally.
  const allySet = new Set<string>(targets.allyIds);
  const scored: Array<{ unit: PerceivedUnit; destId: string; hops: number; score: number }> = [];

  for (const unit of candidates) {
    const domain = UNIT_DEFS[unit.type].domain;
    const curProv = perception.provinces[unit.provinceId];
    const alreadyInAllyTerritory = Boolean(curProv?.owner && allySet.has(curProv.owner));

    // If stationed inside allied territory and not currently fighting inside an attacked city, counter-attack adjacent aggressor
    if (alreadyInAllyTerritory && curProv && !curProv.underAttack && getHostileUnitsInProvince(perception, curProv.id).length === 0) {
      if (domain === 'land' || domain === 'air') {
        const adjEnemy = targets.counterAttack.find((ep) => curProv.neighbors.includes(ep.id));
        if (adjEnemy) {
          scored.push({ unit, destId: adjEnemy.id, hops: 1, score: -10 });
          continue;
        }
      }
    }

    const maxHops = domain === 'sea' ? 6 : 8;
    const destCandidates =
      domain === 'sea'
        ? targetList
            .filter((p) => p.isCoastal)
            .map((p) => p.id)
        : targetList.map((p) => p.id);

    if (destCandidates.length === 0) continue;

    // Avoid sending more units to a province the unit is already standing in
    const filteredDests = destCandidates.filter((id) => id !== unit.provinceId);
    if (filteredDests.length === 0) continue;

    const best = findShortestDomainTarget(unit.provinceId, filteredDests, domain, perception);
    if (!best || best.hops > maxHops) continue;

    const isIdle = !existingMoves.has(unit.id);
    // Prefer closer, idle units with higher strength
    const score = best.hops * 10 - (isIdle ? 12 : 0) - Math.min(8, estimateUnitStrength(unit) * 0.15);
    scored.push({ unit, destId: best.targetId, hops: best.hops, score });
  }

  scored.sort((a, b) => a.score - b.score || a.hops - b.hops);

  for (const item of scored) {
    if (dispatches.length >= maxDispatches) break;
    dispatches.push({ unitId: item.unit.id, targetProvinceId: item.destId });
  }

  return dispatches;
}

function coordinateCoalitionAndHospitalMoves(
  perception: CountryPerception,
  alreadyAssigned: Set<string>
): Array<{ unitId: string; targetProvinceId: string }> {
  const extra: Array<{ unitId: string; targetProvinceId: string }> = [];
  const idleUnits = perception.ownUnits.filter(
    (u) => !u.toProvinceId && !alreadyAssigned.has(u.id) && getHostileUnitsInProvince(perception, u.provinceId).length === 0
  );
  if (idleUnits.length === 0) return extra;

  const ownProvs = getOwnProvinces(perception);
  const hospitalProvs = ownProvs
    .filter((p) => (p.buildings?.hospital ?? 0) >= 1 || p.isCapital)
    .sort((a, b) => (b.buildings?.hospital ?? 0) - (a.buildings?.hospital ?? 0) || b.vpValue - a.vpValue);

  const targets = getCoalitionReliefTargets(perception);
  const allyFallbackIds =
    targets.underAttack.length > 0
      ? targets.underAttack.map((p) => p.id)
      : targets.hasSharedWar
        ? targets.threatenedFrontline.map((p) => p.id)
        : [];

  for (const unit of idleUnits) {
    const domain = UNIT_DEFS[unit.type].domain;

    // Pull heavily damaged idle land units back to Hospital / homogeneous HP-pool stack
    if (domain === 'land' && unit.hp < unit.maxHp * 0.52 && hospitalProvs.length > 0) {
      const sameTypeHealthyHub = ownProvs.find(
        (p) =>
          p.id !== unit.provinceId &&
          ((p.buildings?.hospital ?? 0) >= 1 ||
            perception.ownUnits.some(
              (o) => o.id !== unit.id && o.provinceId === p.id && o.type === unit.type && o.hp > o.maxHp * 0.8
            ))
      );
      const dest = sameTypeHealthyHub ?? hospitalProvs[0];
      if (dest && dest.id !== unit.provinceId) {
        const route = findRoute(unit.provinceId, dest.id, 'land', perception);
        if (route && route.length > 0 && route.length <= 3) {
          extra.push({ unitId: unit.id, targetProvinceId: dest.id });
          continue;
        }
      }
    }

    // Dispatch spare healthy units to rescue Coalition ally provinces under attack or threatened
    if (allyFallbackIds.length > 0 && unit.hp >= unit.maxHp * 0.65 && (domain === 'land' || domain === 'air')) {
      const destList = allyFallbackIds.filter((id) => id !== unit.provinceId);
      if (destList.length > 0) {
        const target = findShortestDomainTarget(unit.provinceId, destList, domain, perception);
        if (target && target.hops <= 8) {
          extra.push({ unitId: unit.id, targetProvinceId: target.targetId });
        }
      }
    }
  }
  return extra;
}

