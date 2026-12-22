import { DEFAULT_BOT_ASSIGNMENTS, computeAiActions } from './ai';
import {
  ALL_FACTION_IDS,
  BUILDING_DEFS,
  DEFAULT_PLAYER_FACTION,
  INITIAL_RELATIONS,
  MISSILE_DEFS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SECONDS_PER_GAME_HOUR,
  TECH_NODES,
  UNIT_DEFS,
  VP_TARGET,
  getFactionDef,
} from './mapData';
import { awardOfficerXp, getOfficerDef } from './officers';
import {
  canAfford,
  canCaptureProvince,
  canRecruitUnit,
  computeAttackDamage,
  computeHeading,
  deductCost,
  evaluateGameOutcome,
  findBestCombatTarget,
  findRoute,
  getAntiAirInterceptChance,
  getBuildingCost,
  getProvinceCount,
  getProvinceDistanceHops,
  getProvinceIncomePerHour,
  getSpectatorStandings,
  getSpectatorWinner,
  getTechModifiers,
  getVictoryPoints,
  isHostile,
} from './rules';
import {
  BotStrategyId,
  BuildingType,
  DiplomaticStatus,
  FactionId,
  GameEvent,
  GameMode,
  GameSpeed,
  GameState,
  MissileKind,
  NationState,
  ProvinceState,
  UnitEntity,
  UnitType,
  VisualEffect,
} from './types';

export const SAVE_STORAGE_KEY = 'iron_meridian_ww3_save_v1';
export const SAVE_SCHEMA_VERSION = 2;

export interface SimEventHooks {
  onCombat?: (heavy: boolean) => void;
  onCapture?: (byPlayer: boolean) => void;
  onSonar?: () => void;
  onAlert?: () => void;
  onVictory?: () => void;
}

function nextId(state: GameState, prefix: string): string {
  state.nextEntitySeq += 1;
  return `${prefix}_${state.nextEntitySeq}`;
}

function pushEvent(
  state: GameState,
  text: string,
  tone: GameEvent['tone'],
  provinceId?: string
) {
  const ev: GameEvent = {
    id: nextId(state, 'ev'),
    day: state.day,
    hour: state.hour,
    text,
    tone,
    provinceId,
  };
  state.events = [ev, ...state.events].slice(0, 28);
}

function pushEffect(state: GameState, effect: Omit<VisualEffect, 'id' | 'age'>) {
  // Keep pool bounded for crisp 60fps
  if (state.effects.length > 90) {
    state.effects.shift();
  }
  state.effects.push({
    ...effect,
    id: nextId(state, 'fx'),
    age: 0,
  });
}

function spawnUnit(
  state: GameState,
  owner: FactionId,
  type: UnitType,
  provinceId: string
): UnitEntity {
  const prov = PROVINCE_MAP[provinceId];
  const def = UNIT_DEFS[type];
  const nation = state.nations[owner];
  const hpMult = nation ? getTechModifiers(nation).hpMult[type] ?? 1 : 1;
  const maxHp = Math.round(def.maxHp * hpMult);
  const jitterLat = (Math.random() - 0.5) * 0.35;
  const jitterLng = (Math.random() - 0.5) * 0.4;

  const unit: UnitEntity = {
    id: nextId(state, 'u'),
    type,
    owner,
    provinceId,
    lat: (prov?.lat ?? 0) + jitterLat,
    lng: (prov?.lng ?? 0) + jitterLng,
    heading: owner === DEFAULT_PLAYER_FACTION ? -0.15 : 2.95,
    hp: maxHp,
    maxHp,
    path: [],
    moveProgress: 0,
    fromProvinceId: null,
    toProvinceId: null,
    attackCooldown: 0.4 + Math.random() * 0.4,
    hitFlash: 0,
    vetRank: 0,
    kills: 0,
    targetUnitId: null,
    smokeTimer: Math.random() * 0.4,
  };
  state.units.push(unit);
  return unit;
}

export interface CreateGameOptions {
  gameMode?: GameMode;
  botAssignments?: Partial<Record<FactionId, BotStrategyId>>;
}

export function createInitialGameState(
  playerFaction: FactionId = DEFAULT_PLAYER_FACTION,
  commanderName = 'Commander',
  initialSpeed: GameSpeed = 1,
  options?: CreateGameOptions
): GameState {
  const gameMode: GameMode = options?.gameMode ?? 'campaign';
  const botAssignments = options?.botAssignments;
  const safePlayerFaction = PLAYABLE_FACTIONS.includes(playerFaction)
    ? playerFaction
    : DEFAULT_PLAYER_FACTION;
  const nations = {} as Record<FactionId, NationState>;
  const allFactions: FactionId[] = [...ALL_FACTION_IDS];

  for (const f of allFactions) {
    const relations = {} as Record<FactionId, number>;
    const diplomacy = {} as Record<FactionId, DiplomaticStatus>;
    for (const other of allFactions) {
      if (f === other) {
        relations[other] = 100;
        diplomacy[other] = 'coalition';
      } else if (f === NEUTRAL_FACTION_ID || other === NEUTRAL_FACTION_ID) {
        relations[other] = 0;
        diplomacy[other] = 'peace';
      } else if (f === safePlayerFaction || other === safePlayerFaction) {
        relations[other] = -15;
        diplomacy[other] = 'peace';
      } else {
        relations[other] = -5;
        diplomacy[other] = 'peace';
      }
    }

    const tier = getFactionDef(f).initialForceTier ?? 'regional';
    const isPlayer = f === safePlayerFaction;
    const baseFunds = tier === 'major' ? 620 : tier === 'regional' ? 500 : 440;
    nations[f] = {
      id: f,
      resources: {
        funds: isPlayer ? baseFunds + 120 : baseFunds,
        supplies: isPlayer ? 360 : tier === 'major' ? 310 : 250,
        fuel: isPlayer ? 280 : tier === 'major' ? 240 : 190,
        manpower: isPlayer ? 220 : tier === 'major' ? 190 : 150,
        rare: isPlayer ? 130 : tier === 'major' ? 105 : 80,
      },
      tech: {
        unlocked: [],
        activeId: null,
        remainingSec: 0,
        totalSec: 0,
      },
      relations,
      diplomacy,
      aiTimer: 0,
      botId: botAssignments?.[f] ?? DEFAULT_BOT_ASSIGNMENTS[f] ?? 'standard',
      missilesLaunched: 0,
      nukesLaunched: 0,
      unitsDestroyed: 0,
      unitsLost: 0,
      provincesCaptured: 0,
    };
  }

  // Apply data-driven initial diplomatic posture
  for (const rel of INITIAL_RELATIONS) {
    if (!nations[rel.a] || !nations[rel.b]) continue;
    nations[rel.a].relations[rel.b] = rel.relation;
    nations[rel.b].relations[rel.a] = rel.relation;
    nations[rel.a].diplomacy[rel.b] = rel.status;
    nations[rel.b].diplomacy[rel.a] = rel.status;
  }

  // Ensure the player starts in an active flashpoint border war
  const playerDef = getFactionDef(safePlayerFaction);
  const existingWar = PLAYABLE_FACTIONS.find(
    (fid) => fid !== safePlayerFaction && nations[safePlayerFaction].diplomacy[fid] === 'war'
  );
  const defaultEnemy: FactionId =
    existingWar ??
    (playerDef.defaultRival && nations[playerDef.defaultRival] && playerDef.defaultRival !== safePlayerFaction
      ? playerDef.defaultRival
      : PLAYABLE_FACTIONS.find((fid) => fid !== safePlayerFaction) ?? safePlayerFaction);

  if (defaultEnemy !== safePlayerFaction && nations[defaultEnemy]) {
    nations[safePlayerFaction].diplomacy[defaultEnemy] = 'war';
    nations[safePlayerFaction].relations[defaultEnemy] = -80;
    nations[defaultEnemy].diplomacy[safePlayerFaction] = 'war';
    nations[defaultEnemy].relations[safePlayerFaction] = -80;
  }

  const provinces: Record<string, ProvinceState> = {};
  for (const def of PROVINCE_DEFS) {
    provinces[def.id] = {
      id: def.id,
      owner: def.initialOwner,
      hp: 100,
      maxHp: 100,
      buildings: {
        industry: def.isCapital ? 1 : 0,
        airbase: def.isCapital ? 1 : 0,
        navalbase: def.isCapital && def.isCoastal ? 1 : 0,
        fort: def.isCapital ? 1 : 0,
        antiair: 0,
        silo: 0,
      },
      captureProgress: 0,
      capturingBy: null,
      underAttackTimer: 0,
      productionQueue: [],
    };
  }

  const state: GameState = {
    saveVersion: SAVE_SCHEMA_VERSION,
    phase: 'title',
    gameMode,
    commanderName: commanderName.trim() || 'Commander',
    playerFaction: safePlayerFaction,
    simTimeSec: 0,
    day: 1,
    hour: 6,
    speed: initialSpeed,
    vpTarget: VP_TARGET,
    nations,
    provinces,
    units: [],
    officers: [],
    effects: [],
    events: [],
    selectedProvinceId: playerDef.capitalId || (PROVINCE_DEFS.find((p) => p.initialOwner === safePlayerFaction)?.id ?? null),
    selectedUnitId: null,
    trauma: 0,
    endSnapshot: null,
    nextEntitySeq: 1,
  };

  // Seed starting forces dynamically for every country in PLAYABLE_FACTIONS
  for (const fid of PLAYABLE_FACTIONS) {
    const fDef = getFactionDef(fid);
    const owned = PROVINCE_DEFS.filter((p) => p.initialOwner === fid && !p.isSea);
    if (owned.length === 0) continue;
    const capId = owned.some((p) => p.id === fDef.capitalId) ? fDef.capitalId : owned[0].id;
    const capDef = PROVINCE_MAP[capId];
    const tier = fDef.initialForceTier ?? 'regional';

    spawnUnit(state, fid, 'infantry', capId);
    if (tier === 'major') {
      spawnUnit(state, fid, 'tank', capId);
      spawnUnit(state, fid, 'artillery', capId);
      spawnUnit(state, fid, 'fighter', capId);
      // Place modest garrisons on up to 3 border/coastal hubs (preferring provinces bordering rivals)
      const extras = owned
        .filter((p) => p.id !== capId)
        .sort((a, b) => {
          const aHostile = a.neighbors.some((nid) => PROVINCE_MAP[nid]?.initialOwner !== fid && PROVINCE_MAP[nid]?.initialOwner !== NEUTRAL_FACTION_ID) ? 1 : 0;
          const bHostile = b.neighbors.some((nid) => PROVINCE_MAP[nid]?.initialOwner !== fid && PROVINCE_MAP[nid]?.initialOwner !== NEUTRAL_FACTION_ID) ? 1 : 0;
          return bHostile - aHostile || b.vpValue - a.vpValue;
        })
        .slice(0, 3);
      for (const extra of extras) {
        spawnUnit(state, fid, 'infantry', extra.id);
        if (extra.isCoastal && extra.seaNeighbors && extra.seaNeighbors.length > 0 && extras[0] === extra) {
          spawnUnit(state, fid, 'cruiser', extra.seaNeighbors[0]);
        } else {
          spawnUnit(state, fid, 'tank', extra.id);
        }
      }
      if (capDef?.isCoastal && capDef.seaNeighbors && capDef.seaNeighbors.length > 0) {
        spawnUnit(state, fid, 'cruiser', capDef.seaNeighbors[0]);
      } else {
        const coastal = owned.find((p) => p.isCoastal && p.seaNeighbors && p.seaNeighbors.length > 0);
        if (coastal && coastal.seaNeighbors) {
          spawnUnit(state, fid, 'submarine', coastal.seaNeighbors[0]);
        }
      }
    } else if (tier === 'regional') {
      spawnUnit(state, fid, 'tank', capId);
      spawnUnit(state, fid, 'artillery', capId);
      spawnUnit(state, fid, 'fighter', capId);
      const secondary = owned.find((p) => p.id !== capId);
      if (secondary) spawnUnit(state, fid, 'infantry', secondary.id);
    } else {
      spawnUnit(state, fid, 'infantry', capId);
      spawnUnit(state, fid, 'artillery', capId);
      if (capDef?.isCoastal && capDef.seaNeighbors && capDef.seaNeighbors.length > 0) {
        spawnUnit(state, fid, 'submarine', capDef.seaNeighbors[0]);
      }
    }
  }

  // Give player starting capital / sea zone an ambient radar ping
  const playerCapDef = state.selectedProvinceId ? PROVINCE_MAP[state.selectedProvinceId] : undefined;
  const pingTarget =
    playerCapDef?.seaNeighbors && playerCapDef.seaNeighbors.length > 0
      ? PROVINCE_MAP[playerCapDef.seaNeighbors[0]]
      : playerCapDef;
  if (pingTarget) {
    pushEffect(state, {
      kind: 'sonar',
      lat: pingTarget.lat,
      lng: pingTarget.lng,
      life: 2.2,
      radius: 32,
      color: playerDef.accentColor,
    });
  }

  pushEvent(
    state,
    gameMode === 'spectator'
      ? `Spectator theater live: 10 AI commanders deployed across South & East Asia.`
      : `Theater alert: ${playerDef.name} forces mobilized against ${getFactionDef(defaultEnemy).name}.`,
    'alert',
    state.selectedProvinceId ?? undefined
  );

  return state;
}

export function startRecruiting(
  state: GameState,
  factionId: FactionId,
  provinceId: string,
  unitType: UnitType
): { ok: boolean; message: string } {
  const pState = state.provinces[provinceId];
  const nation = state.nations[factionId];
  if (!pState || !nation || pState.owner !== factionId) {
    return { ok: false, message: 'Province not under your command' };
  }
  const check = canRecruitUnit(unitType, pState, nation);
  if (!check.ok) {
    return { ok: false, message: check.reason ?? 'Cannot recruit unit' };
  }
  const def = UNIT_DEFS[unitType];
  nation.resources = deductCost(nation.resources, def.cost);
  pState.productionQueue.push({
    id: nextId(state, 'q'),
    kind: 'unit',
    unitType,
    remainingSec: def.buildSec,
    totalSec: def.buildSec,
  });
  if (factionId === state.playerFaction) {
    pushEvent(state, `Queued ${def.name} at ${PROVINCE_MAP[provinceId].name}.`, 'info', provinceId);
  }
  return { ok: true, message: `${def.name} queued` };
}

export function startBuilding(
  state: GameState,
  factionId: FactionId,
  provinceId: string,
  buildingType: BuildingType
): { ok: boolean; message: string } {
  const pState = state.provinces[provinceId];
  const nation = state.nations[factionId];
  const pDef = PROVINCE_MAP[provinceId];
  if (!pState || !nation || !pDef || pState.owner !== factionId || pDef.isSea) {
    return { ok: false, message: 'Cannot construct here' };
  }
  if (buildingType === 'navalbase' && !pDef.isCoastal) {
    return { ok: false, message: 'Naval base requires a coastal province' };
  }
  const currentLvl = pState.buildings[buildingType] ?? 0;
  const bDef = BUILDING_DEFS[buildingType];
  if (currentLvl >= bDef.maxLevel) {
    return { ok: false, message: `${bDef.short} already max level` };
  }
  const alreadyQueued = pState.productionQueue.some(
    (q) => q.kind === 'building' && q.buildingType === buildingType
  );
  if (alreadyQueued) {
    return { ok: false, message: `${bDef.short} upgrade in progress` };
  }
  const cost = getBuildingCost(buildingType, currentLvl);
  if (!canAfford(nation.resources, cost)) {
    return { ok: false, message: 'Insufficient resources' };
  }
  nation.resources = deductCost(nation.resources, cost);
  pState.productionQueue.push({
    id: nextId(state, 'qb'),
    kind: 'building',
    buildingType,
    remainingSec: bDef.buildSec,
    totalSec: bDef.buildSec,
  });
  if (factionId === state.playerFaction) {
    pushEvent(state, `Upgrading ${bDef.name} in ${pDef.name}.`, 'info', provinceId);
  }
  return { ok: true, message: `${bDef.name} started` };
}

export function issueMoveOrder(
  state: GameState,
  unitId: string,
  targetProvinceId: string
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return { ok: false, message: 'Unit not found' };
  const domain = UNIT_DEFS[unit.type].domain;
  const startId = unit.toProvinceId ?? unit.provinceId;
  const route = findRoute(startId, targetProvinceId, domain);
  if (!route) {
    return { ok: false, message: `No ${domain} route to destination` };
  }
  if (route.length === 0) return { ok: true, message: 'Already at destination' };
  if (unit.toProvinceId) {
    unit.path = route;
  } else {
    unit.fromProvinceId = unit.provinceId;
    unit.toProvinceId = route[0];
    unit.path = route.slice(1);
    unit.moveProgress = 0;
  }
  return { ok: true, message: `Ordered to ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}` };
}

export function issueStackMoveOrder(
  state: GameState,
  sourceProvinceId: string,
  factionId: FactionId,
  targetProvinceId: string
): { ok: boolean; message: string; moved: number } {
  const stackUnits = state.units.filter(
    (u) => u.owner === factionId && u.provinceId === sourceProvinceId && !u.toProvinceId
  );
  let moved = 0;
  for (const u of stackUnits) {
    const res = issueMoveOrder(state, u.id, targetProvinceId);
    if (res.ok) moved += 1;
  }
  if (moved === 0) {
    return { ok: false, message: 'No units could reach target', moved: 0 };
  }
  return {
    ok: true,
    message: `Dispatched ${moved} unit${moved === 1 ? '' : 's'} to ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}`,
    moved,
  };
}

export function startResearch(
  state: GameState,
  factionId: FactionId,
  techId: string
): { ok: boolean; message: string } {
  const nation = state.nations[factionId];
  const node = TECH_NODES.find((t) => t.id === techId);
  if (!nation || !node) return { ok: false, message: 'Technology not found' };
  if (nation.tech.unlocked.includes(techId)) return { ok: false, message: 'Already unlocked' };
  if (nation.tech.activeId) return { ok: false, message: 'Research already in progress' };
  if (node.requires && !nation.tech.unlocked.includes(node.requires)) {
    return { ok: false, message: 'Requires prerequisite research' };
  }
  if (nation.resources.funds < node.costFunds || nation.resources.rare < node.costRare) {
    return { ok: false, message: 'Insufficient funds or rare materials' };
  }
  nation.resources.funds -= node.costFunds;
  nation.resources.rare -= node.costRare;
  nation.tech.activeId = techId;
  nation.tech.remainingSec = node.researchSec;
  nation.tech.totalSec = node.researchSec;
  if (factionId === state.playerFaction) {
    pushEvent(state, `Research initiated: ${node.name}.`, 'tech');
  }
  return { ok: true, message: `Researching ${node.name}` };
}

export function setDiplomacy(
  state: GameState,
  actor: FactionId,
  target: FactionId,
  status: DiplomaticStatus
): { ok: boolean; message: string } {
  if (actor === target || target === 'neutral') return { ok: false, message: 'Invalid nation' };
  const aNat = state.nations[actor];
  const tNat = state.nations[target];
  if (!aNat || !tNat) return { ok: false, message: 'Nation unavailable' };

  if (status === 'coalition' && tNat.relations[actor] < 20) {
    return { ok: false, message: 'Improve relations above +20 first' };
  }
  if (status === 'pact' && tNat.relations[actor] < -10) {
    return { ok: false, message: 'Relations too hostile for pact' };
  }
  if (status === 'peace' && aNat.diplomacy[target] === 'war') {
    if (aNat.resources.funds < 100) {
      return { ok: false, message: 'Ceasefire tribute requires 100 funds' };
    }
    aNat.resources.funds -= 100;
  }

  aNat.diplomacy[target] = status;
  tNat.diplomacy[actor] = status;

  if (status === 'war') {
    aNat.relations[target] = -90;
    tNat.relations[actor] = -90;
    pushEvent(state, `${getFactionDef(actor).name} declared WAR on ${getFactionDef(target).name}!`, 'diplomacy');
  } else if (status === 'peace') {
    aNat.relations[target] = Math.max(aNat.relations[target], 0);
    tNat.relations[actor] = Math.max(tNat.relations[actor], 0);
    pushEvent(state, `Ceasefire signed with ${getFactionDef(target).name}.`, 'diplomacy');
  } else if (status === 'pact') {
    aNat.relations[target] = Math.max(aNat.relations[target], 25);
    tNat.relations[actor] = Math.max(tNat.relations[actor], 25);
    pushEvent(state, `Non-aggression pact sealed with ${getFactionDef(target).name}.`, 'diplomacy');
  } else if (status === 'coalition') {
    aNat.relations[target] = 85;
    tNat.relations[actor] = 85;
    pushEvent(state, `${getFactionDef(target).name} joined your Coalition!`, 'diplomacy');
  }
  return { ok: true, message: `Status set to ${status.toUpperCase()}` };
}

export function sendTribute(
  state: GameState,
  actor: FactionId,
  target: FactionId
): { ok: boolean; message: string } {
  const aNat = state.nations[actor];
  const tNat = state.nations[target];
  if (!aNat || !tNat || actor === target || target === 'neutral') {
    return { ok: false, message: 'Invalid recipient' };
  }
  if (aNat.resources.funds < 120) {
    return { ok: false, message: 'Requires 120 funds' };
  }
  aNat.resources.funds -= 120;
  tNat.resources.funds += 120;
  aNat.relations[target] = Math.min(100, aNat.relations[target] + 24);
  tNat.relations[actor] = Math.min(100, tNat.relations[actor] + 24);
  pushEvent(
    state,
    `${getFactionDef(actor).name} sent diplomatic aid to ${getFactionDef(target).name} (+24 relations).`,
    'diplomacy'
  );
  return { ok: true, message: 'Relations improved (+24)' };
}

export function launchMissile(
  state: GameState,
  factionId: FactionId,
  fromProvId: string,
  targetProvId: string,
  kind: MissileKind,
  rng: () => number = Math.random
): { ok: boolean; message: string; intercepted?: boolean } {
  const fromState = state.provinces[fromProvId];
  const fromDef = PROVINCE_MAP[fromProvId];
  const targetState = state.provinces[targetProvId];
  const targetDef = PROVINCE_MAP[targetProvId];
  const nation = state.nations[factionId];
  const mDef = MISSILE_DEFS[kind];

  if (!fromState || !fromDef || !targetState || !targetDef || !nation || !mDef) {
    return { ok: false, message: 'Invalid strike coordinates' };
  }
  if (fromState.owner !== factionId) {
    return { ok: false, message: 'Launch silo not under your command' };
  }
  if (fromProvId === targetProvId || targetDef.isSea) {
    return { ok: false, message: 'Select a valid land target province' };
  }
  if ((fromState.buildings.silo ?? 0) < mDef.minSiloLevel) {
    return { ok: false, message: `Requires Missile Silo Lv.${mDef.minSiloLevel}` };
  }
  if (mDef.requiresTech && !nation.tech.unlocked.includes(mDef.requiresTech)) {
    return { ok: false, message: 'Requires Strategic Warhead Program research' };
  }
  const dist = getProvinceDistanceHops(fromProvId, targetProvId);
  if (dist > mDef.rangeHops) {
    return { ok: false, message: `Target out of range (${dist}/${mDef.rangeHops} hops)` };
  }
  if (!canAfford(nation.resources, mDef.cost)) {
    return { ok: false, message: 'Insufficient resources for launch' };
  }

  nation.resources = deductCost(nation.resources, mDef.cost);
  nation.missilesLaunched = (nation.missilesLaunched ?? 0) + 1;
  if (kind === 'nuclear') {
    nation.nukesLaunched = (nation.nukesLaunched ?? 0) + 1;
  }

  // Launch trajectory effect
  pushEffect(state, {
    kind: 'missile',
    lat: fromDef.lat,
    lng: fromDef.lng,
    targetLat: targetDef.lat,
    targetLng: targetDef.lng,
    life: kind === 'nuclear' ? 1.1 : 0.75,
    radius: kind === 'nuclear' ? 7 : 5,
    color: kind === 'nuclear' ? '#facc15' : '#fb923c',
  });

  // Diplomatic fallout
  const targetOwner = targetState.owner;
  if (targetOwner !== NEUTRAL_FACTION_ID && targetOwner !== factionId && state.nations[targetOwner]) {
    nation.relations[targetOwner] = Math.max(-100, nation.relations[targetOwner] + mDef.targetRelationPenalty);
    state.nations[targetOwner].relations[factionId] = Math.max(
      -100,
      state.nations[targetOwner].relations[factionId] + mDef.targetRelationPenalty
    );
    if (kind === 'nuclear' && nation.diplomacy[targetOwner] !== 'war') {
      nation.diplomacy[targetOwner] = 'war';
      state.nations[targetOwner].diplomacy[factionId] = 'war';
    }
  }
  if (mDef.globalRelationPenalty < 0) {
    for (const fid of PLAYABLE_FACTIONS) {
      if (fid === factionId || fid === targetOwner) continue;
      nation.relations[fid] = Math.max(-100, nation.relations[fid] + mDef.globalRelationPenalty);
      state.nations[fid].relations[factionId] = Math.max(
        -100,
        state.nations[fid].relations[factionId] + mDef.globalRelationPenalty
      );
    }
  }

  // Check AA / SAM interception at target
  const interceptChance =
    targetOwner !== factionId && targetOwner !== NEUTRAL_FACTION_ID
      ? getAntiAirInterceptChance(state, targetProvId, targetOwner)
      : 0;
  if (interceptChance > 0 && rng() < interceptChance) {
    pushEffect(state, {
      kind: 'intercept',
      lat: targetDef.lat,
      lng: targetDef.lng,
      life: 0.9,
      radius: 24,
      color: '#38bdf8',
    });
    pushEvent(
      state,
      `${getFactionDef(targetOwner).shortName} air defenses intercepted ${kind === 'nuclear' ? 'a nuclear warhead' : 'a missile'} over ${targetDef.name}!`,
      'combat',
      targetProvId
    );
    return { ok: true, intercepted: true, message: `Missile intercepted over ${targetDef.name}!` };
  }

  // Apply morale, building & unit damage
  let dmgMult = 1;
  for (const off of state.officers) {
    if (off.owner === factionId && off.provinceId === fromProvId) {
      const oDef = getOfficerDef(off.id);
      if (oDef && oDef.bonusKind === 'range') {
        dmgMult += oDef.bonusPerLevel * off.level;
        const leveled = awardOfficerXp(off, kind === 'nuclear' ? 60 : 30);
        if (leveled) {
          pushEvent(state, `${oDef.callsign} promoted to Lv.${off.level}!`, 'info', fromProvId);
        }
      }
    }
  }

  const totalUnitDmg = Math.round(mDef.unitDamage * dmgMult);
  let destroyedCount = 0;
  for (const u of state.units) {
    if (u.hp <= 0 || u.provinceId !== targetProvId || u.owner === factionId) continue;
    u.hp -= totalUnitDmg;
    u.hitFlash = 1;
    if (u.hp <= 0) {
      destroyedCount += 1;
      nation.unitsDestroyed += 1;
      if (state.nations[u.owner]) state.nations[u.owner].unitsLost += 1;
    }
  }
  state.units = state.units.filter((u) => u.hp > 0);

  // Damage province infrastructure (highest levels first)
  let remainingLevels = mDef.buildingDamage;
  const bKeys: BuildingType[] = ['silo', 'airbase', 'industry', 'fort', 'antiair', 'navalbase'];
  for (const bk of bKeys) {
    if (remainingLevels <= 0) break;
    const cur = targetState.buildings[bk] ?? 0;
    if (cur > 0) {
      const cut = Math.min(cur, remainingLevels);
      targetState.buildings[bk] = cur - cut;
      remainingLevels -= cut;
    }
  }

  targetState.hp = Math.max(10, targetState.hp - mDef.moralePenalty);
  targetState.underAttackTimer = 6.0;
  state.trauma = Math.min(1, state.trauma + (kind === 'nuclear' ? 0.9 : 0.45));

  pushEffect(state, {
    kind: kind === 'nuclear' ? 'nuke' : 'explosion',
    lat: targetDef.lat,
    lng: targetDef.lng,
    life: kind === 'nuclear' ? 2.1 : 1.0,
    radius: kind === 'nuclear' ? 54 : 26,
    color: kind === 'nuclear' ? '#fef08a' : '#f97316',
  });

  pushEvent(
    state,
    kind === 'nuclear'
      ? `NUCLEAR STRIKE: ${getFactionDef(factionId).name} hit ${targetDef.name} (${destroyedCount} units lost, morale ${Math.round(targetState.hp)}%).`
      : `Missile strike: ${getFactionDef(factionId).shortName} hit ${targetDef.name} (${destroyedCount} units lost, morale ${Math.round(targetState.hp)}%).`,
    'alert',
    targetProvId
  );

  return {
    ok: true,
    intercepted: false,
    message: `${kind === 'nuclear' ? 'Nuclear' : 'Ballistic'} strike impacted ${targetDef.name}!`,
  };
}

export function recruitOfficer(
  state: GameState,
  factionId: FactionId,
  officerId: string,
  provinceId: string
): { ok: boolean; message: string } {
  const oDef = getOfficerDef(officerId);
  const nation = state.nations[factionId];
  const pState = state.provinces[provinceId];
  const pDef = PROVINCE_MAP[provinceId];
  if (!oDef || !nation || !pState || !pDef) return { ok: false, message: 'Invalid officer or province' };
  if (pState.owner !== factionId || pDef.isSea) {
    return { ok: false, message: 'Select an owned land province for assignment' };
  }
  if (state.officers.some((o) => o.id === officerId)) {
    return { ok: false, message: `${oDef.callsign} is already in service` };
  }
  if (nation.resources.funds < oDef.costFunds || nation.resources.rare < oDef.costRare) {
    return { ok: false, message: 'Insufficient funds or rare materials' };
  }
  nation.resources.funds -= oDef.costFunds;
  nation.resources.rare -= oDef.costRare;
  state.officers.push({
    id: officerId,
    owner: factionId,
    provinceId,
    level: 1,
    xp: 0,
  });
  pushEvent(state, `${oDef.name} ("${oDef.callsign}") assigned to ${pDef.name}.`, 'info', provinceId);
  return { ok: true, message: `${oDef.callsign} assigned to ${pDef.name}` };
}

export function assignOfficer(
  state: GameState,
  factionId: FactionId,
  officerId: string,
  provinceId: string
): { ok: boolean; message: string } {
  const officer = state.officers.find((o) => o.id === officerId && o.owner === factionId);
  const pState = state.provinces[provinceId];
  const pDef = PROVINCE_MAP[provinceId];
  if (!officer) return { ok: false, message: 'Officer not under your command' };
  if (!pState || !pDef || pState.owner !== factionId || pDef.isSea) {
    return { ok: false, message: 'Target must be an owned land province' };
  }
  officer.provinceId = provinceId;
  const oDef = getOfficerDef(officerId);
  return { ok: true, message: `${oDef?.callsign ?? officerId} relocated to ${pDef.name}` };
}

export function stepSimulation(state: GameState, rawDt: number, hooks: SimEventHooks = {}) {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);

  // Decay camera shake & visual effects even while paused-sim isn't active
  state.trauma = Math.max(0, state.trauma - dt * 1.8);
  for (let i = state.effects.length - 1; i >= 0; i--) {
    state.effects[i].age += dt;
    if (state.effects[i].age >= state.effects[i].life) {
      state.effects.splice(i, 1);
    }
  }

  if (state.phase !== 'playing' || state.speed === 0) return;

  const simDt = dt * state.speed;
  const prevHourIndex = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);
  state.simTimeSec += simDt;
  const newHourIndex = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);

  // Update day & hour
  const totalHours = 6 + newHourIndex;
  state.day = 1 + Math.floor(totalHours / 24);
  state.hour = totalHours % 24;

  // 1. Resource income & repair tick for EVERY elapsed game hour (handles 4x/10x & dt spikes cleanly)
  const hoursPassed = newHourIndex - prevHourIndex;
  if (hoursPassed > 0) {
    for (let h = 0; h < hoursPassed; h++) {
      for (const pState of Object.values(state.provinces)) {
        if (pState.owner === NEUTRAL_FACTION_ID) continue;
        const def = PROVINCE_MAP[pState.id];
        if (!def || def.isSea) continue;
        const nation = state.nations[pState.owner];
        if (!nation) continue;
        const inc = getProvinceIncomePerHour(def, pState, nation, state);
        nation.resources.funds += inc.funds;
        nation.resources.supplies += inc.supplies;
        nation.resources.fuel += inc.fuel;
        nation.resources.manpower += inc.manpower;
        nation.resources.rare += inc.rare;

        // Gradual morale recovery when province is secure
        if (pState.underAttackTimer <= 0 && pState.hp < pState.maxHp) {
          pState.hp = Math.min(pState.maxHp, pState.hp + 1.5);
        }
      }

      // Passive hourly XP for officers stationed in owned provinces
      for (const off of state.officers) {
        const pState = state.provinces[off.provinceId];
        if (!pState || pState.owner !== off.owner) continue;
        const leveled = awardOfficerXp(off, 15);
        if (leveled) {
          const oDef = getOfficerDef(off.id);
          pushEvent(
            state,
            `${oDef?.callsign ?? off.id} promoted to Lv.${off.level}.`,
            'info',
            off.provinceId
          );
        }
      }

      // Friendly garrison repair & unit regeneration when stationed on friendly territory
      for (const unit of state.units) {
        if (unit.hp >= unit.maxHp) continue;
        const pState = state.provinces[unit.provinceId];
        if (!pState || pState.owner !== unit.owner || pState.underAttackTimer > 0) continue;
        const bonus = pState.buildings.fort > 0 ? 1.5 : 0;
        unit.hp = Math.min(unit.maxHp, unit.hp + 2.5 + bonus);
      }

      // Fog-safe AI commanders act ONCE per game hour using their assigned bot strategy
      for (const factionId of PLAYABLE_FACTIONS) {
        if (state.gameMode !== 'spectator' && factionId === state.playerFaction) continue;
        const acts = computeAiActions(state, factionId);
        for (const a of acts) {
          if (a.kind === 'research' && a.techId) startResearch(state, factionId, a.techId);
          if (a.kind === 'build' && a.provinceId && a.buildingType) {
            startBuilding(state, factionId, a.provinceId, a.buildingType);
          }
          if (a.kind === 'recruit' && a.provinceId && a.unitType) {
            startRecruiting(state, factionId, a.provinceId, a.unitType);
          }
          if (a.kind === 'move' && a.unitId && a.targetProvinceId) {
            issueMoveOrder(state, a.unitId, a.targetProvinceId);
          }
          if (a.kind === 'diplomacy' && a.targetFactionId && a.diplomacyStatus) {
            setDiplomacy(state, factionId, a.targetFactionId, a.diplomacyStatus);
          }
          if (a.kind === 'tribute' && a.targetFactionId) {
            sendTribute(state, factionId, a.targetFactionId);
          }
          if (a.kind === 'officer' && a.officerId && a.provinceId) {
            recruitOfficer(state, factionId, a.officerId, a.provinceId);
          }
          if (a.kind === 'assign_officer' && a.officerId && a.provinceId) {
            assignOfficer(state, factionId, a.officerId, a.provinceId);
          }
          if (a.kind === 'missile' && a.provinceId && a.targetProvinceId && a.missileKind) {
            launchMissile(state, factionId, a.provinceId, a.targetProvinceId, a.missileKind);
          }
        }
      }
    }

    // Periodic sonar pings from submarines
    for (const unit of state.units) {
      if (unit.type === 'submarine' && Math.random() < 0.25) {
        pushEffect(state, {
          kind: 'sonar',
          lat: unit.lat,
          lng: unit.lng,
          life: 1.9,
          radius: 26,
          color: unit.owner === state.playerFaction ? '#38bdf8' : '#f87171',
        });
        if (unit.owner === state.playerFaction && Math.random() < 0.15) {
          hooks.onSonar?.();
        }
      }
    }
  }

  // 2. Research progression
  for (const factionId of PLAYABLE_FACTIONS) {
    const nation = state.nations[factionId];
    if (!nation.tech.activeId) continue;
    nation.tech.remainingSec -= simDt;
    if (nation.tech.remainingSec <= 0) {
      const doneId = nation.tech.activeId;
      nation.tech.unlocked.push(doneId);
      nation.tech.activeId = null;
      nation.tech.remainingSec = 0;
      nation.tech.totalSec = 0;
      const node = TECH_NODES.find((t) => t.id === doneId);
      if (factionId === state.playerFaction && node) {
        pushEvent(state, `Research completed: ${node.name}.`, 'tech');
        hooks.onCapture?.(true);
      }
    }
  }

  // 3. Province queues & timers
  for (const pState of Object.values(state.provinces)) {
    pState.underAttackTimer = Math.max(0, pState.underAttackTimer - simDt);
    if (pState.productionQueue.length > 0) {
      const item = pState.productionQueue[0];
      item.remainingSec -= simDt;
      if (item.remainingSec <= 0) {
        pState.productionQueue.shift();
        if (item.kind === 'unit' && item.unitType) {
          spawnUnit(state, pState.owner, item.unitType, pState.id);
          if (pState.owner === state.playerFaction) {
            pushEvent(
              state,
              `${UNIT_DEFS[item.unitType].name} deployed in ${PROVINCE_MAP[pState.id].name}.`,
              'info',
              pState.id
            );
          }
        } else if (item.kind === 'building' && item.buildingType) {
          pState.buildings[item.buildingType] = Math.min(
            BUILDING_DEFS[item.buildingType].maxLevel,
            (pState.buildings[item.buildingType] ?? 0) + 1
          );
          if (pState.owner === state.playerFaction) {
            pushEvent(
              state,
              `${BUILDING_DEFS[item.buildingType].name} Lv.${pState.buildings[item.buildingType]} online in ${PROVINCE_MAP[pState.id].name}.`,
              'info',
              pState.id
            );
          }
        }
      }
    }
  }

  // 4. Unit movement & combat
  let playedCombatSound = false;
  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    unit.hitFlash = Math.max(0, unit.hitFlash - dt * 5);
    unit.attackCooldown = Math.max(0, unit.attackCooldown - simDt);
    unit.smokeTimer -= simDt;

    // Movement
    if (unit.toProvinceId) {
      const fromDef = PROVINCE_MAP[unit.fromProvinceId ?? unit.provinceId];
      const toDef = PROVINCE_MAP[unit.toProvinceId];
      if (fromDef && toDef) {
        const nation = state.nations[unit.owner];
        const speedMult = nation ? getTechModifiers(nation).speedMult : 1;
        const speed = UNIT_DEFS[unit.type].speed * speedMult;
        // Regional edge travel time calibrated to South/East Asia degree scale (Stage 4 rescales to 1 day = 1 hr)
        const dLat = toDef.lat - fromDef.lat;
        const dLng = toDef.lng - fromDef.lng;
        const distDeg = Math.max(2.5, Math.hypot(dLat, dLng * 0.89));
        const edgeSec = distDeg / (speed * 7.5);

        unit.moveProgress += simDt / edgeSec;
        const t = Math.min(1, unit.moveProgress);
        unit.lat = fromDef.lat + dLat * t;
        let curLng = fromDef.lng + dLng * t;
        if (curLng > 180) curLng -= 360;
        if (curLng < -180) curLng += 360;
        unit.lng = curLng;
        unit.heading = computeHeading(fromDef.lat, fromDef.lng, toDef.lat, toDef.lng);

        if (unit.smokeTimer <= 0 && (unit.type === 'bomber' || unit.type === 'cruiser')) {
          unit.smokeTimer = 0.28;
          pushEffect(state, {
            kind: 'smoke',
            lat: unit.lat,
            lng: unit.lng,
            life: 1.1,
            radius: unit.type === 'bomber' ? 3.5 : 5,
            color: unit.type === 'bomber' ? 'rgba(226,232,240,0.45)' : 'rgba(241,245,249,0.4)',
          });
        }

        if (unit.moveProgress >= 1) {
          const overflow = unit.moveProgress - 1;
          unit.provinceId = unit.toProvinceId;
          unit.fromProvinceId = null;
          if (unit.path.length > 0) {
            const nextId = unit.path.shift()!;
            unit.fromProvinceId = unit.provinceId;
            unit.toProvinceId = nextId;
            unit.moveProgress = Math.min(0.95, overflow);
          } else {
            unit.toProvinceId = null;
            unit.moveProgress = 0;
          }
        }
      }
    }

    // Combat check: melee same province OR ranged bombardment (artillery, bombers, cruisers)
    if (unit.attackCooldown <= 0) {
      const target = findBestCombatTarget(unit, state);
      if (target) {
        const isRangedShot = target.provinceId !== unit.provinceId;
        const dmgBase = computeAttackDamage(
          unit,
          target,
          state.nations[unit.owner],
          state.nations[target.owner],
          state.provinces[target.provinceId],
          state
        );
        const dmg = isRangedShot ? Math.max(4, Math.round(dmgBase * 0.65)) : dmgBase;
        target.hp -= dmg;
        target.hitFlash = 1;
        unit.attackCooldown = isRangedShot ? 2.4 : 1.35;
        unit.heading = computeHeading(unit.lat, unit.lng, target.lat, target.lng);
        const provState = state.provinces[target.provinceId];
        if (provState) provState.underAttackTimer = 4.0;

        // Air-raid anti-air interception counter-fire from fixed AA sites & SAMs
        if (UNIT_DEFS[unit.type].domain === 'air' && provState && provState.owner === target.owner) {
          const aaChance = getAntiAirInterceptChance(state, target.provinceId, target.owner);
          if (aaChance > 0 && Math.random() < aaChance * 0.5) {
            const aaDmg = Math.round(10 + aaChance * 20);
            unit.hp -= aaDmg;
            unit.hitFlash = 1;
            pushEffect(state, {
              kind: 'intercept',
              lat: unit.lat,
              lng: unit.lng,
              life: 0.45,
              radius: 14,
              color: '#38bdf8',
            });
          }
        }

        pushEffect(state, {
          kind:
            unit.type === 'bomber' ||
            unit.type === 'cruiser' ||
            unit.type === 'artillery' ||
            isRangedShot
              ? 'missile'
              : 'shell',
          lat: unit.lat,
          lng: unit.lng,
          targetLat: target.lat,
          targetLng: target.lng,
          life: isRangedShot ? 0.58 : 0.36,
          radius: 4,
          color: unit.type === 'artillery' ? '#fde047' : '#fb923c',
        });
        pushEffect(state, {
          kind: 'explosion',
          lat: target.lat,
          lng: target.lng,
          life: 0.55,
          radius: target.hp <= 0 ? 18 : 9,
          color: '#f97316',
        });

        if (target.hp <= 0) {
          unit.kills += 1;
          unit.vetRank = Math.min(3, Math.floor(unit.kills / 2));
          state.nations[unit.owner].unitsDestroyed += 1;
          state.nations[target.owner].unitsLost += 1;
          for (const off of state.officers) {
            if (off.owner === unit.owner && off.provinceId === unit.provinceId) {
              const leveled = awardOfficerXp(off, 35);
              if (leveled) {
                const oDef = getOfficerDef(off.id);
                pushEvent(state, `${oDef?.callsign ?? off.id} promoted to Lv.${off.level}!`, 'info', unit.provinceId);
              }
            }
          }
          state.trauma = Math.min(1, state.trauma + (target.owner === state.playerFaction || unit.owner === state.playerFaction ? 0.3 : 0.08));
          pushEffect(state, {
            kind: 'smoke',
            lat: target.lat,
            lng: target.lng,
            life: 1.8,
            radius: 15,
            color: 'rgba(30,41,59,0.75)',
          });
          if (unit.owner === state.playerFaction || target.owner === state.playerFaction) {
            pushEvent(
              state,
              `${getFactionDef(unit.owner).shortName} ${UNIT_DEFS[unit.type].shortName} destroyed ${getFactionDef(target.owner).shortName} ${UNIT_DEFS[target.type].shortName} at ${PROVINCE_MAP[target.provinceId]?.name ?? ''}.`,
              'combat',
              target.provinceId
            );
          }
          if (!playedCombatSound) {
            hooks.onCombat?.(true);
            playedCombatSound = true;
          }
        } else if (!playedCombatSound && (unit.owner === state.playerFaction || target.owner === state.playerFaction)) {
          hooks.onCombat?.(false);
          playedCombatSound = true;
        }
      }
    }
  }

  // Remove destroyed units
  state.units = state.units.filter((u) => u.hp > 0);
  if (state.selectedUnitId && !state.units.some((u) => u.id === state.selectedUnitId)) {
    state.selectedUnitId = null;
  }

  // 5. Province capturing by uncontested land units
  for (const pState of Object.values(state.provinces)) {
    const def = PROVINCE_MAP[pState.id];
    if (!def || def.isSea) continue;
    const occupiers = state.units.filter(
      (u) => u.provinceId === pState.id && !u.toProvinceId && canCaptureProvince(u, pState, state)
    );
    const defenders = state.units.filter(
      (u) =>
        u.hp > 0 &&
        u.provinceId === pState.id &&
        !u.toProvinceId &&
        u.owner === pState.owner &&
        UNIT_DEFS[u.type].domain === 'land'
    );

    if (occupiers.length > 0 && defenders.length === 0) {
      const capOwner = occupiers[0].owner;
      if (pState.capturingBy !== capOwner) {
        pState.capturingBy = capOwner;
        pState.captureProgress = 0;
      }
      const capRate = 22 * Math.min(2.5, occupiers.length);
      pState.captureProgress += capRate * simDt;
      if (pState.captureProgress >= 100) {
        const oldOwner = pState.owner;
        pState.owner = capOwner;
        pState.captureProgress = 0;
        pState.capturingBy = null;
        pState.productionQueue = [];
        state.nations[capOwner].provincesCaptured += 1;
        state.trauma = Math.min(1, state.trauma + (capOwner === state.playerFaction ? 0.25 : 0.15));

        pushEffect(state, {
          kind: 'capture',
          lat: def.lat,
          lng: def.lng,
          life: 1.4,
          radius: 34,
          color: getFactionDef(capOwner).accentColor,
        });

        pushEvent(
          state,
          `${getFactionDef(capOwner).name} captured ${def.name} (${def.vpValue} VP)!`,
          'capture',
          def.id
        );

        if (capOwner === state.playerFaction) {
          hooks.onCapture?.(true);
        } else if (oldOwner === state.playerFaction) {
          hooks.onAlert?.();
        }
      }
    } else if (occupiers.length === 0 && pState.captureProgress > 0) {
      pState.captureProgress = Math.max(0, pState.captureProgress - 15 * simDt);
      if (pState.captureProgress === 0) pState.capturingBy = null;
    }
  }

  // 6. Check victory/defeat or spectator match conclusion (AI runs once per game hour inside step 1 above)
  if (state.gameMode === 'spectator') {
    const winnerId = getSpectatorWinner(state);
    if (winnerId) {
      const standings = getSpectatorStandings(state);
      const winnerRow = standings.find((r) => r.factionId === winnerId) ?? standings[0];
      state.phase = 'gameover';
      state.endSnapshot = {
        outcome: 'spectator_end',
        daysElapsed: state.day,
        victoryPoints: winnerRow.vp,
        vpTarget: state.vpTarget,
        provincesHeld: winnerRow.provinces,
        unitsDestroyed: winnerRow.destroyed,
        techsUnlocked: winnerRow.techs,
        commanderName: winnerRow.botId.toUpperCase(),
        factionName: winnerRow.factionName,
        winnerFactionId: winnerId,
        winnerBotId: winnerRow.botId,
        spectatorStandings: standings,
      };
      hooks.onVictory?.();
    }
    return;
  }

  const outcome = evaluateGameOutcome(state);
  if (outcome) {
    state.phase = 'gameover';
    state.endSnapshot = {
      outcome,
      daysElapsed: state.day,
      victoryPoints: getVictoryPoints(state, state.playerFaction),
      vpTarget: state.vpTarget,
      provincesHeld: getProvinceCount(state, state.playerFaction),
      unitsDestroyed: state.nations[state.playerFaction].unitsDestroyed,
      techsUnlocked: state.nations[state.playerFaction].tech.unlocked.length,
      commanderName: state.commanderName,
      factionName: getFactionDef(state.playerFaction).name,
    };
    hooks.onVictory?.();
  }
}

export function migrateCampaignSave(raw: unknown): GameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<GameState>;
  if (!parsed.provinces || !parsed.nations || !Array.isArray(parsed.units)) return null;

  const validSpeeds: GameSpeed[] = [0, 1, 4, 10];
  let migratedSpeed: GameSpeed = 1;
  if (parsed.speed !== undefined) {
    if (validSpeeds.includes(parsed.speed as GameSpeed)) {
      migratedSpeed = parsed.speed as GameSpeed;
    } else if ((parsed.speed as number) === 2) {
      migratedSpeed = 4;
    }
  }

  const migratedProvinces: Record<string, ProvinceState> = {};
  for (const [id, p] of Object.entries(parsed.provinces)) {
    const b = p.buildings ?? ({} as Partial<Record<BuildingType, number>>);
    migratedProvinces[id] = {
      ...p,
      hp: typeof p.hp === 'number' ? p.hp : 100,
      maxHp: typeof p.maxHp === 'number' ? p.maxHp : 100,
      buildings: {
        industry: b.industry ?? 0,
        airbase: b.airbase ?? 0,
        navalbase: b.navalbase ?? 0,
        fort: b.fort ?? 0,
        antiair: b.antiair ?? 0,
        silo: b.silo ?? 0,
      },
      captureProgress: p.captureProgress ?? 0,
      capturingBy: p.capturingBy ?? null,
      underAttackTimer: p.underAttackTimer ?? 0,
      productionQueue: Array.isArray(p.productionQueue) ? p.productionQueue : [],
    };
  }

  const migratedNations: Record<FactionId, NationState> = {};
  for (const [fid, n] of Object.entries(parsed.nations)) {
    migratedNations[fid] = {
      ...n,
      botId: n.botId ?? DEFAULT_BOT_ASSIGNMENTS[fid] ?? 'standard',
      missilesLaunched: n.missilesLaunched ?? 0,
      nukesLaunched: n.nukesLaunched ?? 0,
      unitsDestroyed: n.unitsDestroyed ?? 0,
      unitsLost: n.unitsLost ?? 0,
      provincesCaptured: n.provincesCaptured ?? 0,
    };
  }

  return {
    ...(parsed as GameState),
    saveVersion: SAVE_SCHEMA_VERSION,
    gameMode: parsed.gameMode === 'spectator' ? 'spectator' : 'campaign',
    speed: migratedSpeed,
    officers: Array.isArray(parsed.officers) ? parsed.officers : [],
    effects: Array.isArray(parsed.effects) ? parsed.effects : [],
    events: Array.isArray(parsed.events) ? parsed.events : [],
    provinces: migratedProvinces,
    nations: migratedNations,
    vpTarget: typeof parsed.vpTarget === 'number' ? parsed.vpTarget : VP_TARGET,
    trauma: typeof parsed.trauma === 'number' ? parsed.trauma : 0,
    endSnapshot: parsed.endSnapshot ?? null,
    nextEntitySeq: typeof parsed.nextEntitySeq === 'number' ? parsed.nextEntitySeq : 100,
  };
}

export function saveCampaign(state: GameState) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({ ...state, saveVersion: SAVE_SCHEMA_VERSION })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadCampaign(): GameState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return migrateCampaignSave(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearCampaignSave() {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // ignore
  }
}
