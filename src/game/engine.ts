import { DEFAULT_BOT_ASSIGNMENTS, computeAiActions } from './ai';
import {
  AA_RELOAD_SEC,
  ALL_FACTION_IDS,
  BUILDING_DEFS,
  DEFAULT_PLAYER_FACTION,
  INITIAL_RELATIONS,
  INSURGENCY_MORALE_THRESHOLD,
  LOADOUT_DEFS,
  MARKET_BASE_PRICES,
  MARKET_LOT_SIZE,
  MISSILE_DEFS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SECONDS_PER_GAME_HOUR,
  SPY_MISSION_DEFS,
  TEAM_UP_DURATION_SEC,
  TECH_MAP,
  UNIT_DEFS,
  VP_TARGET,
  createInitialMarket,
  getEffectiveTechUnlockDay,
  getFactionDef,
  getNationTechLevel,
  getTechLevelCost,
  getTechLevelSec,
  stepSeededRng,
} from './mapData';
import { awardOfficerXp, getOfficerDef } from './officers';
import {
  areCoalitionAllies,
  canAfford,
  canCaptureProvince,
  canRecruitUnit,
  canStartResearchNode,
  computeAttackDamage,
  computeHeading,
  deductCost,
  estimateEdgeTravelSec,
  evaluateGameOutcome,
  findBestCombatTarget,
  findRoute,
  getAirliftFailureReason,
  getAntiAirInterceptChance,
  getBuildingCost,
  getDoctrineUnitStats,
  getMarketBuyCost,
  getMarketSellValue,
  getProvinceCount,
  getProvinceDistanceHops,
  getProvinceHealingPerHour,
  getProvinceIncomePerHour,
  getSpectatorStandings,
  getSpectatorWinner,
  getTeamUpRemainingSec,
  getTechModifiers,
  getVictoryPoints,
  isAirliftEdge,
  isHostile,
  isTeamUpActive,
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
  LoadoutId,
  MilitaryDoctrine,
  MissileKind,
  NationState,
  ProvinceState,
  SpyMission,
  SpyMissionType,
  TradeableResourceKey,
  UnitEntity,
  UnitType,
  VisualEffect,
} from './types';

export const SAVE_STORAGE_KEY = 'iron_meridian_ww3_save_v1';
export const SAVE_SCHEMA_VERSION = 4;
export const MAX_SPIES_PER_NATION = 6;

export interface SimEventHooks {
  onCombat?: (heavy: boolean) => void;
  onCapture?: (byPlayer: boolean) => void;
  onSonar?: () => void;
  onAlert?: () => void;
  onVictory?: () => void;
  stepCapSec?: number;
}

function nextId(state: GameState, prefix: string): string {
  state.nextEntitySeq += 1;
  return `${prefix}_${state.nextEntitySeq}`;
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function formatArmyName(state: GameState, type: UnitType): string {
  state.nextArmySeq = (state.nextArmySeq ?? 0) + 1;
  const def = UNIT_DEFS[type];
  const suffix =
    def.domain === 'sea' ? 'Task Force' : def.domain === 'air' ? 'Air Wing' : 'Corps';
  return `${ordinal(state.nextArmySeq)} ${def.shortName} ${suffix}`;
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
  state.events = [ev, ...state.events].slice(0, 32);
}

function pushEffect(state: GameState, effect: Omit<VisualEffect, 'id' | 'age'>) {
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
  provinceId: string,
  size = 1
): UnitEntity {
  const prov = PROVINCE_MAP[provinceId];
  const def = UNIT_DEFS[type];
  const nation = state.nations[owner];
  const hpMult = nation ? getTechModifiers(nation).hpMult[type] ?? 1 : 1;
  const docStats = getDoctrineUnitStats(nation?.militaryDoctrine, type);
  const maxHp = Math.round((def.maxHp * hpMult * docStats.hpMult + docStats.hpFlat) * size);
  const jitterLat = (stepSeededRng(state) - 0.5) * 0.35;
  const jitterLng = (stepSeededRng(state) - 0.5) * 0.4;

  const unit: UnitEntity = {
    id: nextId(state, 'u'),
    name: formatArmyName(state, type),
    type,
    owner,
    provinceId,
    lat: (prov?.lat ?? 0) + jitterLat,
    lng: (prov?.lng ?? 0) + jitterLng,
    heading: owner === DEFAULT_PLAYER_FACTION ? -0.15 : 2.95,
    hp: maxHp,
    maxHp,
    size,
    loadout: 'standard',
    boostActive: false,
    path: [],
    moveProgress: 0,
    fromProvinceId: null,
    toProvinceId: null,
    attackCooldown: 0.4 + stepSeededRng(state) * 0.4,
    aaCooldownSec: 0,
    hitFlash: 0,
    vetRank: 0,
    kills: 0,
    targetUnitId: null,
    smokeTimer: stepSeededRng(state) * 0.4,
  };
  state.units.push(unit);
  return unit;
}

export function dispatchImmediateCoalitionRelief(
  state: GameState,
  allyId: FactionId,
  defenderId: FactionId,
  attackerId: FactionId,
  hooks?: SimEventHooks
): string[] {
  if (allyId === defenderId || allyId === attackerId) return [];
  if (state.gameMode !== 'spectator' && allyId === state.playerFaction) return [];

  const defenderProvs = Object.values(state.provinces).filter(
    (p) => p.owner === defenderId && !PROVINCE_MAP[p.id]?.isSea
  );
  if (defenderProvs.length === 0) return [];

  const isHostilePresent = (provId: string) =>
    state.units.some((u) => u.hp > 0 && u.provinceId === provId && u.owner === attackerId);

  const urgentTargets = defenderProvs
    .filter((p) => p.underAttackTimer > 0 || isHostilePresent(p.id))
    .sort((a, b) => Number(Boolean(PROVINCE_MAP[b.id]?.isCapital)) - Number(Boolean(PROVINCE_MAP[a.id]?.isCapital)) || (PROVINCE_MAP[b.id]?.vpValue ?? 0) - (PROVINCE_MAP[a.id]?.vpValue ?? 0));

  const frontlineTargets = defenderProvs
    .filter((p) => {
      const def = PROVINCE_MAP[p.id];
      if (!def) return false;
      return def.neighbors.some((nid) => state.provinces[nid]?.owner === attackerId || isHostilePresent(nid));
    })
    .sort((a, b) => Number(Boolean(PROVINCE_MAP[b.id]?.isCapital)) - Number(Boolean(PROVINCE_MAP[a.id]?.isCapital)) || (PROVINCE_MAP[b.id]?.vpValue ?? 0) - (PROVINCE_MAP[a.id]?.vpValue ?? 0));

  const capitalTargets = defenderProvs
    .filter((p) => Boolean(PROVINCE_MAP[p.id]?.isCapital))
    .sort((a, b) => (PROVINCE_MAP[b.id]?.vpValue ?? 0) - (PROVINCE_MAP[a.id]?.vpValue ?? 0));

  const targetPool = urgentTargets.length > 0 ? urgentTargets : frontlineTargets.length > 0 ? frontlineTargets : capitalTargets.length > 0 ? capitalTargets : defenderProvs;

  const ownCapitalId = Object.values(state.provinces).find(
    (p) => p.owner === allyId && PROVINCE_MAP[p.id]?.isCapital
  )?.id;

  const healthyUnits = state.units.filter(
    (u) =>
      u.owner === allyId &&
      u.hp > 0 &&
      u.hp >= u.maxHp * 0.55 &&
      !u.toProvinceId &&
      (state.provinces[u.provinceId]?.underAttackTimer ?? 0) <= 0 &&
      !state.units.some((e) => e.hp > 0 && e.provinceId === u.provinceId && isHostile(state, allyId, e.owner))
  );
  if (healthyUnits.length === 0) return [];

  const capitalHealthy = ownCapitalId ? healthyUnits.filter((u) => u.provinceId === ownCapitalId) : [];
  const reservedGuardId =
    capitalHealthy.length >= 2 || (capitalHealthy.length === 1 && healthyUnits.length <= 2)
      ? capitalHealthy[0].id
      : null;

  const scored = healthyUnits
    .filter((u) => u.id !== reservedGuardId)
    .map((u) => {
      const domain = UNIT_DEFS[u.type].domain;
      const maxHops = domain === 'sea' ? 6 : 8;
      const candidates =
        domain === 'sea'
          ? targetPool.filter((p) => Boolean(PROVINCE_MAP[p.id]?.isCoastal))
          : targetPool;
      let bestTargetId: string | null = null;
      let bestHops = Infinity;
      for (const tp of candidates) {
        if (tp.id === u.provinceId) continue;
        const route = findRoute(u.provinceId, tp.id, domain, state);
        if (route && route.length > 0 && route.length < bestHops && route.length <= maxHops) {
          bestHops = route.length;
          bestTargetId = tp.id;
        }
      }
      return bestTargetId ? { unit: u, targetId: bestTargetId, hops: bestHops } : null;
    })
    .filter((x): x is { unit: UnitEntity; targetId: string; hops: number } => x !== null)
    .sort((a, b) => a.hops - b.hops || b.unit.hp - a.unit.hp);

  const dispatchedUnitIds: string[] = [];
  const maxDispatch = Math.min(2, scored.length);
  for (let i = 0; i < maxDispatch; i++) {
    const pick = scored[i];
    const res = issueMoveOrder(state, pick.unit.id, pick.targetId, allyId);
    if (res.ok) {
      dispatchedUnitIds.push(pick.unit.id);
    }
  }

  if (dispatchedUnitIds.length > 0) {
    const firstTarget = scored[0].targetId;
    const provName = PROVINCE_MAP[firstTarget]?.name ?? firstTarget;
    pushEvent(
      state,
      `COALITION AID: ${getFactionDef(allyId).name} dispatched ${dispatchedUnitIds.length} army unit${dispatchedUnitIds.length > 1 ? 's' : ''} to reinforce ${getFactionDef(defenderId).name} at ${provName}!`,
      defenderId === state.playerFaction ? 'alert' : 'diplomacy',
      firstTarget
    );
    if (defenderId === state.playerFaction) {
      hooks?.onAlert?.();
    }
  }
  return dispatchedUnitIds;
}

export function triggerCoalitionMutualDefense(
  state: GameState,
  attackerId: FactionId,
  defenderId: FactionId,
  hooks?: SimEventHooks
): FactionId[] {
  if (isTeamUpActive(state)) {
    return [];
  }
  if (
    attackerId === defenderId ||
    attackerId === NEUTRAL_FACTION_ID ||
    defenderId === NEUTRAL_FACTION_ID ||
    areCoalitionAllies(state, attackerId, defenderId)
  ) {
    return [];
  }
  const attackerNat = state.nations[attackerId];
  if (!attackerNat) return [];
  const joinedWar: FactionId[] = [];
  for (const allyId of PLAYABLE_FACTIONS) {
    if (allyId === attackerId || allyId === defenderId) continue;
    if (!areCoalitionAllies(state, defenderId, allyId)) continue;
    if (areCoalitionAllies(state, allyId, attackerId)) continue;
    const allyNat = state.nations[allyId];
    if (!allyNat) continue;
    if (allyNat.diplomacy[attackerId] !== 'war') {
      allyNat.diplomacy[attackerId] = 'war';
      attackerNat.diplomacy[allyId] = 'war';
      allyNat.relations[attackerId] = Math.min(allyNat.relations[attackerId] ?? -75, -75);
      attackerNat.relations[allyId] = Math.min(attackerNat.relations[allyId] ?? -75, -75);
      joinedWar.push(allyId);
      pushEvent(
        state,
        `COALITION MUTUAL DEFENSE: ${getFactionDef(allyId).name} declared WAR on ${getFactionDef(attackerId).name} to defend ${getFactionDef(defenderId).name}!`,
        'alert'
      );
      hooks?.onAlert?.();
      dispatchImmediateCoalitionRelief(state, allyId, defenderId, attackerId, hooks);
    }
  }
  return joinedWar;
}

function triggerAntiAirReload(
  state: GameState,
  targetProvinceId: string,
  defenderOwner: FactionId
) {
  const pState = state.provinces[targetProvinceId];
  const pDef = PROVINCE_MAP[targetProvinceId];
  if (!pState || !pDef) return;
  if ((pState.buildings.antiair ?? 0) > 0 && (pState.aaCooldownSec ?? 0) <= 0) {
    pState.aaCooldownSec = AA_RELOAD_SEC;
  }
  const nearbyIds = new Set<string>([targetProvinceId, ...pDef.neighbors]);
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (u.owner !== defenderOwner && !areCoalitionAllies(state, u.owner, defenderOwner)) continue;
    if ((UNIT_DEFS[u.type].antiAirPower ?? 0) <= 0) continue;
    if (nearbyIds.has(u.provinceId) && (u.aaCooldownSec ?? 0) <= 0) {
      u.aaCooldownSec = AA_RELOAD_SEC;
    }
  }
}

export function poolHomogeneousProvinceHp(state: GameState) {
  const groups = new Map<string, UnitEntity[]>();
  for (const u of state.units) {
    if (u.hp <= 0 || u.toProvinceId) continue;
    const key = `${u.owner}|${u.type}|${u.provinceId}`;
    const arr = groups.get(key) ?? [];
    arr.push(u);
    groups.set(key, arr);
  }
  groups.forEach((group) => {
    if (group.length < 2) return;
    let totalHp = 0;
    let totalMax = 0;
    for (const u of group) {
      totalHp += u.hp;
      totalMax += u.maxHp;
    }
    if (totalMax <= 0) return;
    const ratio = Math.max(0, Math.min(1, totalHp / totalMax));
    for (const u of group) {
      u.hp = Math.min(u.maxHp, Number((u.maxHp * ratio).toFixed(2)));
    }
  });
}

export interface CreateGameOptions {
  gameMode?: GameMode;
  botAssignments?: Partial<Record<FactionId, BotStrategyId>>;
  doctrineAssignments?: Partial<Record<FactionId, MilitaryDoctrine>>;
  seed?: number;
}

export function createInitialGameState(
  playerFaction: FactionId = DEFAULT_PLAYER_FACTION,
  commanderName = 'Commander',
  initialSpeed: GameSpeed = 1,
  options?: CreateGameOptions
): GameState {
  const gameMode: GameMode = options?.gameMode ?? 'campaign';
  const botAssignments = options?.botAssignments;
  const doctrineAssignments = options?.doctrineAssignments;
  const rngSeed = typeof options?.seed === 'number' && Number.isFinite(options.seed)
    ? (options.seed >>> 0) || 20260401
    : 20260401;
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

    const fDef = getFactionDef(f);
    const tier = fDef.initialForceTier ?? 'regional';
    const isPlayer = f === safePlayerFaction;
    const baseMoney = tier === 'major' ? 1550 : tier === 'regional' ? 1250 : 1080;
    nations[f] = {
      id: f,
      resources: {
        supplies: isPlayer ? 760 : tier === 'major' ? 700 : 540,
        components: isPlayer ? 540 : tier === 'major' ? 490 : 380,
        fuel: isPlayer ? 560 : tier === 'major' ? 500 : 390,
        electronics: isPlayer ? 400 : tier === 'major' ? 360 : 280,
        rare: isPlayer ? 240 : tier === 'major' ? 210 : 165,
        manpower: isPlayer ? 520 : tier === 'major' ? 460 : 360,
        money: isPlayer ? baseMoney + 250 : baseMoney,
      },
      tech: {
        unlocked: [],
        levels: {},
        activeSlots: [],
      },
      relations,
      diplomacy,
      aiTimer: 0,
      botId: botAssignments?.[f] ?? DEFAULT_BOT_ASSIGNMENTS[f] ?? 'standard',
      militaryDoctrine: doctrineAssignments?.[f] ?? fDef.militaryDoctrine ?? 'european',
      aiStage: 'open',
      missilesLaunched: 0,
      nukesLaunched: 0,
      unitsDestroyed: 0,
      unitsLost: 0,
      provincesCaptured: 0,
    };
  }

  for (const rel of INITIAL_RELATIONS) {
    if (!nations[rel.a] || !nations[rel.b]) continue;
    nations[rel.a].relations[rel.b] = rel.relation;
    nations[rel.b].relations[rel.a] = rel.relation;
    // Start in peace during the opening 1-minute Team-Up Truce (preserve tension via relations).
    const safeStatus: DiplomaticStatus = rel.status === 'war' ? 'peace' : rel.status;
    nations[rel.a].diplomacy[rel.b] = safeStatus;
    nations[rel.b].diplomacy[rel.a] = safeStatus;
  }

  const playerDef = getFactionDef(safePlayerFaction);

  const provinces: Record<string, ProvinceState> = {};
  for (const def of PROVINCE_DEFS) {
    provinces[def.id] = {
      id: def.id,
      owner: def.initialOwner,
      hp: 100,
      maxHp: 100,
      buildings: {
        industry: def.isCapital ? 1 : 0,
        local_industry: 0,
        recruiting: def.isCapital ? 1 : 0,
        army_base: def.isCapital ? 1 : 0,
        airbase: def.isCapital ? 1 : 0,
        navalbase: def.isCapital && def.isCoastal ? 1 : 0,
        hospital: 0,
        fort: def.isCapital ? 1 : 0,
        antiair: 0,
        silo: 0,
      },
      captureProgress: 0,
      capturingBy: null,
      underAttackTimer: 0,
      aaCooldownSec: 0,
      rallyProvinceId: null,
      productionQueue: [],
    };
  }

  const state: GameState = {
    saveVersion: SAVE_SCHEMA_VERSION,
    phase: 'title',
    gameMode,
    commanderName: commanderName.trim() || 'Commander',
    playerFaction: safePlayerFaction,
    rngSeed,
    rngState: rngSeed,
    simTimeSec: 0,
    peaceTimerSec: TEAM_UP_DURATION_SEC,
    day: 1,
    hour: 6,
    speed: initialSpeed,
    vpTarget: VP_TARGET,
    market: createInitialMarket(),
    nations,
    provinces,
    units: [],
    officers: [],
    spies: [],
    effects: [],
    events: [],
    selectedProvinceId:
      playerDef.capitalId ||
      (PROVINCE_DEFS.find((p) => p.initialOwner === safePlayerFaction)?.id ?? null),
    selectedUnitId: null,
    trauma: 0,
    endSnapshot: null,
    nextEntitySeq: 1,
    nextArmySeq: 0,
  };

  for (const fid of PLAYABLE_FACTIONS) {
    const fDef = getFactionDef(fid);
    const owned = PROVINCE_DEFS.filter((p) => p.initialOwner === fid && !p.isSea);
    if (owned.length === 0) continue;
    const capId = owned.some((p) => p.id === fDef.capitalId) ? fDef.capitalId : owned[0].id;
    const capDef = PROVINCE_MAP[capId];
    const tier = fDef.initialForceTier ?? 'regional';

    spawnUnit(state, fid, 'infantry', capId, 2);
    if (tier === 'major') {
      spawnUnit(state, fid, 'tank', capId, 1);
      spawnUnit(state, fid, 'artillery', capId, 1);
      spawnUnit(state, fid, 'fighter', capId, 1);
      const extras = owned
        .filter((p) => p.id !== capId)
        .sort((a, b) => {
          const aHostile = a.neighbors.some(
            (nid) =>
              PROVINCE_MAP[nid]?.initialOwner !== fid &&
              PROVINCE_MAP[nid]?.initialOwner !== NEUTRAL_FACTION_ID
          )
            ? 1
            : 0;
          const bHostile = b.neighbors.some(
            (nid) =>
              PROVINCE_MAP[nid]?.initialOwner !== fid &&
              PROVINCE_MAP[nid]?.initialOwner !== NEUTRAL_FACTION_ID
          )
            ? 1
            : 0;
          return bHostile - aHostile || b.vpValue - a.vpValue;
        })
        .slice(0, 3);
      for (const extra of extras) {
        spawnUnit(state, fid, 'infantry', extra.id, 1);
        if (extra.isCoastal && extra.seaNeighbors && extra.seaNeighbors.length > 0 && extras[0] === extra) {
          spawnUnit(state, fid, 'cruiser', extra.seaNeighbors[0], 1);
        } else {
          spawnUnit(state, fid, 'tank', extra.id, 1);
        }
      }
      if (capDef?.isCoastal && capDef.seaNeighbors && capDef.seaNeighbors.length > 0) {
        spawnUnit(state, fid, 'cruiser', capDef.seaNeighbors[0], 1);
      } else {
        const coastal = owned.find((p) => p.isCoastal && p.seaNeighbors && p.seaNeighbors.length > 0);
        if (coastal && coastal.seaNeighbors) {
          spawnUnit(state, fid, 'submarine', coastal.seaNeighbors[0], 1);
        }
      }
    } else if (tier === 'regional') {
      spawnUnit(state, fid, 'tank', capId, 1);
      spawnUnit(state, fid, 'artillery', capId, 1);
      spawnUnit(state, fid, 'fighter', capId, 1);
      const secondary = owned.find((p) => p.id !== capId);
      if (secondary) spawnUnit(state, fid, 'infantry', secondary.id, 1);
    } else {
      spawnUnit(state, fid, 'infantry', capId, 1);
      spawnUnit(state, fid, 'artillery', capId, 1);
      if (capDef?.isCoastal && capDef.seaNeighbors && capDef.seaNeighbors.length > 0) {
        spawnUnit(state, fid, 'submarine', capDef.seaNeighbors[0], 1);
      }
    }
  }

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
      ? `Team-Up Truce active (1:00): ${PLAYABLE_FACTIONS.length} AI commanders mobilizing & forming coalitions — no war or combat yet.`
      : `Team-Up Truce active (1:00): no war or fighting! Build forces and form pacts or coalitions before the truce ends.`,
    'diplomacy',
    state.selectedProvinceId ?? undefined
  );

  return state;
}

export function buyMarketResource(
  state: GameState,
  factionId: FactionId,
  resource: TradeableResourceKey,
  amount = MARKET_LOT_SIZE
): { ok: boolean; message: string } {
  const nation = state.nations[factionId];
  if (!nation || amount <= 0) return { ok: false, message: 'Invalid market trade' };
  const costMoney = getMarketBuyCost(state.market, resource, amount);
  if (nation.resources.money < costMoney) {
    return { ok: false, message: `Requires ${costMoney} Money` };
  }
  nation.resources.money -= costMoney;
  nation.resources[resource] += amount;

  const base = MARKET_BASE_PRICES[resource];
  const cur = state.market.prices[resource] ?? base;
  state.market.prices[resource] = Number(
    Math.min(base * 2.2, cur * (1 + 0.04 * (amount / MARKET_LOT_SIZE))).toFixed(2)
  );
  state.market.volumeWindow[resource] += amount;
  return { ok: true, message: `Bought ${amount} ${resource} for ${costMoney} Money` };
}

export function sellMarketResource(
  state: GameState,
  factionId: FactionId,
  resource: TradeableResourceKey,
  amount = MARKET_LOT_SIZE
): { ok: boolean; message: string } {
  const nation = state.nations[factionId];
  if (!nation || amount <= 0) return { ok: false, message: 'Invalid market trade' };
  if (nation.resources[resource] < amount) {
    return { ok: false, message: `Requires ${amount} ${resource}` };
  }
  const payout = getMarketSellValue(state.market, resource, amount);
  nation.resources[resource] -= amount;
  nation.resources.money += payout;

  const base = MARKET_BASE_PRICES[resource];
  const cur = state.market.prices[resource] ?? base;
  state.market.prices[resource] = Number(
    Math.max(base * 0.45, cur * (1 - 0.04 * (amount / MARKET_LOT_SIZE))).toFixed(2)
  );
  state.market.volumeWindow[resource] -= amount;
  return { ok: true, message: `Sold ${amount} ${resource} for ${payout} Money` };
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

export function setProvinceRallyPoint(
  state: GameState,
  factionId: FactionId,
  provinceId: string,
  rallyProvinceId: string | null
): { ok: boolean; message: string } {
  const pState = state.provinces[provinceId];
  if (!pState || pState.owner !== factionId) {
    return { ok: false, message: 'Province not under your command' };
  }
  if (rallyProvinceId && !PROVINCE_MAP[rallyProvinceId]) {
    return { ok: false, message: 'Invalid rally destination' };
  }
  pState.rallyProvinceId = rallyProvinceId === provinceId ? null : rallyProvinceId;
  const label = pState.rallyProvinceId
    ? `Rally point set to ${PROVINCE_MAP[pState.rallyProvinceId]?.name}`
    : 'Rally point cleared';
  return { ok: true, message: label };
}

export function issueMoveOrder(
  state: GameState,
  unitId: string,
  targetProvinceId: string,
  actingFactionId?: FactionId
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return { ok: false, message: 'Army not found' };
  if (actingFactionId && unit.owner !== actingFactionId) {
    return { ok: false, message: 'Army not under your command' };
  }
  const destState = state.provinces[targetProvinceId];
  if (
    isTeamUpActive(state) &&
    destState &&
    destState.owner !== NEUTRAL_FACTION_ID &&
    destState.owner !== unit.owner &&
    !areCoalitionAllies(state, unit.owner, destState.owner)
  ) {
    return {
      ok: false,
      message: `Team-Up Truce active (${getTeamUpRemainingSec(state)}s left) — cannot enter foreign borders`,
    };
  }
  const domain = UNIT_DEFS[unit.type].domain;
  const startId = unit.toProvinceId ?? unit.provinceId;
  const route = findRoute(startId, targetProvinceId, domain, state);
  if (!route) {
    if (domain === 'land') {
      const airliftMsg = getAirliftFailureReason(startId, targetProvinceId, state);
      if (airliftMsg) return { ok: false, message: airliftMsg };
    }
    return { ok: false, message: `No ${domain} route to destination` };
  }
  if (route.length === 0) return { ok: true, message: 'Already at destination' };
  const usesAirlift =
    domain === 'land' &&
    route.some((rid, i) => isAirliftEdge(i === 0 ? startId : route[i - 1], rid));
  if (unit.toProvinceId) {
    unit.path = route;
  } else {
    unit.fromProvinceId = unit.provinceId;
    unit.toProvinceId = route[0];
    unit.path = route.slice(1);
    unit.moveProgress = 0;
  }
  return {
    ok: true,
    message: usesAirlift
      ? `${unit.name} airlifting via Airport/Airfield to ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}`
      : `${unit.name} ordered to ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}`,
  };
}

export function appendWaypointOrder(
  state: GameState,
  unitId: string,
  targetProvinceId: string,
  actingFactionId?: FactionId
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return { ok: false, message: 'Army not found' };
  if (actingFactionId && unit.owner !== actingFactionId) {
    return { ok: false, message: 'Army not under your command' };
  }
  const destState = state.provinces[targetProvinceId];
  if (
    isTeamUpActive(state) &&
    destState &&
    destState.owner !== NEUTRAL_FACTION_ID &&
    destState.owner !== unit.owner &&
    !areCoalitionAllies(state, unit.owner, destState.owner)
  ) {
    return {
      ok: false,
      message: `Team-Up Truce active (${getTeamUpRemainingSec(state)}s left) — cannot enter foreign borders`,
    };
  }
  const domain = UNIT_DEFS[unit.type].domain;
  const anchorId =
    unit.path.length > 0
      ? unit.path[unit.path.length - 1]
      : (unit.toProvinceId ?? unit.provinceId);
  if (anchorId === targetProvinceId) {
    return { ok: true, message: 'Waypoint already queued' };
  }
  const route = findRoute(anchorId, targetProvinceId, domain, state);
  if (!route || route.length === 0) {
    if (domain === 'land') {
      const airliftMsg = getAirliftFailureReason(anchorId, targetProvinceId, state);
      if (airliftMsg) return { ok: false, message: airliftMsg };
    }
    return { ok: false, message: `No ${domain} route from last waypoint` };
  }
  if (unit.toProvinceId) {
    unit.path = [...unit.path, ...route];
  } else {
    unit.fromProvinceId = unit.provinceId;
    unit.toProvinceId = route[0];
    unit.path = route.slice(1);
    unit.moveProgress = 0;
  }
  const wpCount = (unit.toProvinceId ? 1 : 0) + unit.path.length;
  return {
    ok: true,
    message: `Waypoint added: ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId} (${wpCount} leg${wpCount === 1 ? '' : 's'})`,
  };
}

export function stopUnitOrder(
  state: GameState,
  unitId: string,
  actingFactionId?: FactionId
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return { ok: false, message: 'Army not found' };
  if (actingFactionId && unit.owner !== actingFactionId) {
    return { ok: false, message: 'Army not under your command' };
  }
  if (!unit.toProvinceId && unit.path.length === 0) {
    return { ok: true, message: `${unit.name} is already holding position` };
  }
  const holdProv = PROVINCE_MAP[unit.provinceId];
  unit.toProvinceId = null;
  unit.fromProvinceId = null;
  unit.path = [];
  unit.moveProgress = 0;
  if (holdProv) {
    unit.lat = holdProv.lat;
    unit.lng = holdProv.lng;
  }
  return {
    ok: true,
    message: `${unit.name} halted at ${holdProv?.name ?? unit.provinceId}`,
  };
}

export function issueAttackOrder(
  state: GameState,
  factionId: FactionId,
  unitId: string,
  targetProvinceId: string
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId && u.owner === factionId);
  if (!unit) return { ok: false, message: 'Army not under your command' };
  const targetState = state.provinces[targetProvinceId];
  if (!targetState) return { ok: false, message: 'Invalid attack target' };
  if (isTeamUpActive(state) && targetState.owner !== factionId) {
    return {
      ok: false,
      message: `Team-Up Truce active (${getTeamUpRemainingSec(state)}s left) — no attacks yet`,
    };
  }
  if (areCoalitionAllies(state, factionId, targetState.owner)) {
    return { ok: false, message: 'Cannot attack a Coalition ally' };
  }
  if (
    targetState.owner !== NEUTRAL_FACTION_ID &&
    targetState.owner !== factionId &&
    !isHostile(state, factionId, targetState.owner)
  ) {
    const res = setDiplomacy(state, factionId, targetState.owner, 'war');
    if (!res.ok) return res;
  } else if (targetState.owner !== NEUTRAL_FACTION_ID && targetState.owner !== factionId) {
    triggerCoalitionMutualDefense(state, factionId, targetState.owner);
  }
  return issueMoveOrder(state, unitId, targetProvinceId, factionId);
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
    const res = issueMoveOrder(state, u.id, targetProvinceId, factionId);
    if (res.ok) moved += 1;
  }
  if (moved === 0) {
    return { ok: false, message: 'No units could reach target', moved: 0 };
  }
  return {
    ok: true,
    message: `Dispatched ${moved} arm${moved === 1 ? 'y' : 'ies'} to ${PROVINCE_MAP[targetProvinceId]?.name ?? targetProvinceId}`,
    moved,
  };
}

export function splitArmy(
  state: GameState,
  factionId: FactionId,
  unitId: string
): { ok: boolean; message: string; newUnitId?: string } {
  const unit = state.units.find((u) => u.id === unitId && u.owner === factionId);
  if (!unit) return { ok: false, message: 'Army not under your command' };
  if (unit.toProvinceId) return { ok: false, message: 'Stop moving before splitting' };
  const canSplitBySize = unit.size >= 2;
  const canSplitByHp = unit.hp >= Math.max(40, Math.round(UNIT_DEFS[unit.type].maxHp * 0.45));
  if (!canSplitBySize && !canSplitByHp) {
    return { ok: false, message: 'Army too depleted to split' };
  }

  let newSize = 1;
  let remainingSize = 1;
  if (unit.size >= 2) {
    newSize = Math.floor(unit.size / 2);
    remainingSize = unit.size - newSize;
  }

  const splitHp = Math.max(15, Math.floor(unit.hp / 2));
  const splitMaxHp = canSplitBySize
    ? Math.max(splitHp, Math.round((unit.maxHp * newSize) / unit.size))
    : Math.max(splitHp, Math.floor(unit.maxHp / 2));

  unit.hp = Math.max(15, unit.hp - splitHp);
  unit.maxHp = Math.max(unit.hp, canSplitBySize ? unit.maxHp - splitMaxHp : unit.maxHp - splitMaxHp);
  unit.size = remainingSize;

  const prov = PROVINCE_MAP[unit.provinceId];
  const det: UnitEntity = {
    id: nextId(state, 'u'),
    name: formatArmyName(state, unit.type),
    type: unit.type,
    owner: unit.owner,
    provinceId: unit.provinceId,
    lat: (prov?.lat ?? unit.lat) + (stepSeededRng(state) - 0.5) * 0.25,
    lng: (prov?.lng ?? unit.lng) + (stepSeededRng(state) - 0.5) * 0.25,
    heading: unit.heading,
    hp: splitHp,
    maxHp: splitMaxHp,
    size: newSize,
    loadout: unit.loadout,
    boostActive: false,
    path: [],
    moveProgress: 0,
    fromProvinceId: null,
    toProvinceId: null,
    attackCooldown: unit.attackCooldown,
    hitFlash: 0,
    vetRank: unit.vetRank,
    kills: 0,
    targetUnitId: null,
    smokeTimer: 0,
  };
  state.units.push(det);
  if (factionId === state.playerFaction) {
    pushEvent(state, `Split detachment ${det.name} in ${prov?.name ?? unit.provinceId}.`, 'info', unit.provinceId);
  }
  return { ok: true, message: `Created ${det.name}`, newUnitId: det.id };
}

export function setArmyLoadout(
  state: GameState,
  factionId: FactionId,
  unitId: string,
  loadout: LoadoutId
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId && u.owner === factionId);
  const nation = state.nations[factionId];
  const def = LOADOUT_DEFS[loadout];
  if (!unit || !nation || !def) return { ok: false, message: 'Invalid loadout selection' };
  if (def.requiresTech && !nation.tech.unlocked.includes(def.requiresTech)) {
    return {
      ok: false,
      message: `Requires ${TECH_MAP[def.requiresTech]?.name ?? def.requiresTech} research`,
    };
  }
  unit.loadout = loadout;
  return { ok: true, message: `${unit.name} equipped ${def.shortName}` };
}

export function toggleArmyBoost(
  state: GameState,
  factionId: FactionId,
  unitId: string
): { ok: boolean; message: string } {
  const unit = state.units.find((u) => u.id === unitId && u.owner === factionId);
  if (!unit) return { ok: false, message: 'Army not under your command' };
  unit.boostActive = !unit.boostActive;
  return {
    ok: true,
    message: unit.boostActive
      ? `${unit.name} Forced March (+35% speed)`
      : `${unit.name} Normal March`,
  };
}

export function startResearch(
  state: GameState,
  factionId: FactionId,
  techId: string
): { ok: boolean; message: string } {
  const nation = state.nations[factionId];
  const node = TECH_MAP[techId];
  if (!nation || !node) return { ok: false, message: 'Technology not found' };
  const check = canStartResearchNode(techId, nation, state.day);
  if (!check.ok) {
    return { ok: false, message: check.reason ?? 'Research unavailable' };
  }
  const targetLevel = check.nextLevel ?? getNationTechLevel(nation, techId) + 1;
  const cost = getTechLevelCost(techId, targetLevel);
  const researchSec = getTechLevelSec(techId, targetLevel);
  const effectiveDay = getEffectiveTechUnlockDay(techId, targetLevel, nation.militaryDoctrine ?? 'european');
  nation.resources = deductCost(nation.resources, cost);
  nation.tech.activeSlots.push({
    techId,
    targetLevel,
    remainingSec: researchSec,
    totalSec: researchSec,
  });
  if (factionId === state.playerFaction) {
    pushEvent(state, `Research initiated: ${node.name} Lv.${targetLevel} (Day ${effectiveDay}).`, 'tech');
  }
  return { ok: true, message: `Researching ${node.name} Lv.${targetLevel}` };
}

export function deploySpyMission(
  state: GameState,
  owner: FactionId,
  provinceId: string,
  type: SpyMissionType
): { ok: boolean; message: string; spyId?: string } {
  const nation = state.nations[owner];
  const pState = state.provinces[provinceId];
  const pDef = PROVINCE_MAP[provinceId];
  const def = SPY_MISSION_DEFS[type];
  if (!nation || !pState || !pDef || pDef.isSea || !def) {
    return { ok: false, message: 'Select a valid land province for espionage deployment' };
  }
  if (!state.spies) state.spies = [];
  const activeCount = state.spies.filter((s) => s.owner === owner && s.active).length;
  if (activeCount >= MAX_SPIES_PER_NATION) {
    return { ok: false, message: `Maximum ${MAX_SPIES_PER_NATION} active agents deployed` };
  }
  if (type === 'counter_ops') {
    if (pState.owner !== owner) {
      return { ok: false, message: 'Counter-Ops agents must operate inside your own province' };
    }
  } else {
    if (pState.owner === owner) {
      return { ok: false, message: 'Deploy offensive spies inside foreign provinces' };
    }
    if (areCoalitionAllies(state, owner, pState.owner)) {
      return { ok: false, message: 'Cannot run offensive espionage against a Coalition ally' };
    }
  }
  if (state.spies.some((s) => s.owner === owner && s.provinceId === provinceId && s.type === type && s.active)) {
    return { ok: false, message: `${def.shortLabel} cell already active in ${pDef.name}` };
  }
  if (nation.resources.money < def.costMoney) {
    return { ok: false, message: `Requires ${def.costMoney} Money` };
  }
  nation.resources.money -= def.costMoney;
  const spy: SpyMission = {
    id: nextId(state, 'spy'),
    owner,
    targetFactionId: pState.owner,
    provinceId,
    type,
    active: true,
    startedDay: state.day,
    upkeepMoneyPerHour: def.upkeepPerHour,
  };
  state.spies.push(spy);
  if (owner === state.playerFaction) {
    pushEvent(state, `${def.label} operative deployed to ${pDef.name}.`, 'info', provinceId);
  }
  return { ok: true, message: `${def.shortLabel} deployed in ${pDef.name}`, spyId: spy.id };
}

export function recallSpyMission(
  state: GameState,
  owner: FactionId,
  spyId: string
): { ok: boolean; message: string } {
  if (!state.spies) return { ok: false, message: 'Operative not found' };
  const idx = state.spies.findIndex((s) => s.id === spyId && s.owner === owner);
  if (idx === -1) return { ok: false, message: 'Operative not under your command' };
  const [removed] = state.spies.splice(idx, 1);
  return {
    ok: true,
    message: `Recalled ${SPY_MISSION_DEFS[removed.type].shortLabel} agent from ${PROVINCE_MAP[removed.provinceId]?.name ?? removed.provinceId}`,
  };
}

export function setDiplomacy(
  state: GameState,
  actor: FactionId,
  target: FactionId,
  status: DiplomaticStatus,
  hooks?: SimEventHooks
): { ok: boolean; message: string } {
  if (actor === target || target === 'neutral') return { ok: false, message: 'Invalid nation' };
  const aNat = state.nations[actor];
  const tNat = state.nations[target];
  if (!aNat || !tNat) return { ok: false, message: 'Nation unavailable' };

  if (status === 'war' && isTeamUpActive(state)) {
    return {
      ok: false,
      message: `Team-Up Truce active (${getTeamUpRemainingSec(state)}s left) — no war declarations yet`,
    };
  }
  if (status === 'war' && areCoalitionAllies(state, actor, target)) {
    return { ok: false, message: 'Coalition partners cannot declare war on each other' };
  }
  if (status === 'coalition' && tNat.relations[actor] < 20) {
    return { ok: false, message: 'Improve relations above +20 first' };
  }
  if (status === 'pact' && tNat.relations[actor] < -10) {
    return { ok: false, message: 'Relations too hostile for pact' };
  }
  if (status === 'peace' && aNat.diplomacy[target] === 'war') {
    if (aNat.resources.money < 220) {
      return { ok: false, message: 'Ceasefire tribute requires 220 Money' };
    }
    aNat.resources.money -= 220;
  }

  aNat.diplomacy[target] = status;
  tNat.diplomacy[actor] = status;

  if (status === 'war') {
    aNat.relations[target] = -90;
    tNat.relations[actor] = -90;
    pushEvent(state, `${getFactionDef(actor).name} declared WAR on ${getFactionDef(target).name}!`, 'diplomacy');
    triggerCoalitionMutualDefense(state, actor, target, hooks);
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
  if (aNat.resources.money < 260) {
    return { ok: false, message: 'Requires 260 Money' };
  }
  aNat.resources.money -= 260;
  tNat.resources.money += 260;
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
  rng: () => number = () => stepSeededRng(state)
): { ok: boolean; message: string; intercepted?: boolean } {
  const fromState = state.provinces[fromProvId];
  const fromDef = PROVINCE_MAP[fromProvId];
  const targetState = state.provinces[targetProvId];
  const targetDef = PROVINCE_MAP[targetProvId];
  const nation = state.nations[factionId];
  const mDef = MISSILE_DEFS[kind];

  if (isTeamUpActive(state)) {
    return {
      ok: false,
      message: `Team-Up Truce active (${getTeamUpRemainingSec(state)}s left) — missiles locked`,
    };
  }
  if (!fromState || !fromDef || !targetState || !targetDef || !nation || !mDef) {
    return { ok: false, message: 'Invalid strike coordinates' };
  }
  const hasSsbnHere = Boolean(
    mDef.allowSubmarineLaunch &&
      state.units.some((u) => u.owner === factionId && u.type === 'ssbn' && u.provinceId === fromProvId && u.hp > 0)
  );
  if (fromState.owner !== factionId && !hasSsbnHere) {
    return { ok: false, message: 'Launch platform not under your command' };
  }
  if (fromProvId === targetProvId || targetDef.isSea) {
    return { ok: false, message: 'Select a valid land target province' };
  }
  if (areCoalitionAllies(state, factionId, targetState.owner)) {
    return { ok: false, message: 'Cannot launch missiles against a Coalition ally' };
  }
  if (!hasSsbnHere && (fromState.buildings.silo ?? 0) < mDef.minSiloLevel) {
    return { ok: false, message: `Requires Missile Silo Lv.${mDef.minSiloLevel}` };
  }
  if (mDef.requiresTech && !nation.tech.unlocked.includes(mDef.requiresTech)) {
    return {
      ok: false,
      message: `Requires ${TECH_MAP[mDef.requiresTech]?.name ?? mDef.requiresTech} research`,
    };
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
  const isNuke = kind === 'nuclear' || kind === 'icbm';
  if (isNuke) {
    nation.nukesLaunched = (nation.nukesLaunched ?? 0) + 1;
  }

  pushEffect(state, {
    kind: 'missile',
    lat: fromDef.lat,
    lng: fromDef.lng,
    targetLat: targetDef.lat,
    targetLng: targetDef.lng,
    life: isNuke ? 1.1 : 0.75,
    radius: isNuke ? 7 : 5,
    color: isNuke ? '#eab308' : '#ea580c',
  });

  // Diplomatic & war crime fallout across attacker's own provinces
  const targetOwner = targetState.owner;
  if (targetOwner !== NEUTRAL_FACTION_ID && targetOwner !== factionId && state.nations[targetOwner]) {
    nation.relations[targetOwner] = Math.max(-100, nation.relations[targetOwner] + mDef.targetRelationPenalty);
    state.nations[targetOwner].relations[factionId] = Math.max(
      -100,
      state.nations[targetOwner].relations[factionId] + mDef.targetRelationPenalty
    );
    if (nation.diplomacy[targetOwner] !== 'war') {
      nation.diplomacy[targetOwner] = 'war';
      state.nations[targetOwner].diplomacy[factionId] = 'war';
    }
    triggerCoalitionMutualDefense(state, factionId, targetOwner);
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
  if (mDef.warCrimePenalty > 0) {
    for (const p of Object.values(state.provinces)) {
      if (p.owner === factionId && !PROVINCE_MAP[p.id]?.isSea) {
        p.hp = Math.max(15, p.hp - mDef.warCrimePenalty);
      }
    }
    pushEvent(
      state,
      `War Crimes Morale Penalty: ${getFactionDef(factionId).name} home morale dropped -${mDef.warCrimePenalty}%.`,
      'alert'
    );
  }

  const interceptChance =
    targetOwner !== factionId && targetOwner !== NEUTRAL_FACTION_ID
      ? getAntiAirInterceptChance(state, targetProvId, targetOwner, true)
      : 0;
  if (interceptChance > 0) {
    triggerAntiAirReload(state, targetProvId, targetOwner);
  }
  if (interceptChance > 0 && rng() < interceptChance) {
    pushEffect(state, {
      kind: 'intercept',
      lat: targetDef.lat,
      lng: targetDef.lng,
      life: 0.9,
      radius: 24,
      color: '#0284c7',
    });
    pushEvent(
      state,
      `${getFactionDef(targetOwner).shortName} air defenses intercepted ${mDef.shortName} over ${targetDef.name}!`,
      'combat',
      targetProvId
    );
    return { ok: true, intercepted: true, message: `Missile intercepted over ${targetDef.name}!` };
  }

  let dmgMult = 1;
  for (const off of state.officers) {
    if (off.owner === factionId && off.provinceId === fromProvId) {
      const oDef = getOfficerDef(off.id);
      if (oDef && oDef.bonusKind === 'range') {
        dmgMult += oDef.bonusPerLevel * off.level;
        const leveled = awardOfficerXp(off, isNuke ? 60 : 30);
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

  let remainingLevels = mDef.buildingDamage;
  const bKeys: BuildingType[] = [
    'silo',
    'airbase',
    'industry',
    'local_industry',
    'hospital',
    'army_base',
    'fort',
    'antiair',
    'recruiting',
    'navalbase',
  ];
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
  state.trauma = Math.min(1, state.trauma + (isNuke ? 0.9 : 0.45));

  pushEffect(state, {
    kind: isNuke ? 'nuke' : 'explosion',
    lat: targetDef.lat,
    lng: targetDef.lng,
    life: isNuke ? 2.1 : 1.0,
    radius: isNuke ? 54 : 26,
    color: isNuke ? '#eab308' : '#ea580c',
  });

  pushEvent(
    state,
    `${mDef.name}: ${getFactionDef(factionId).shortName} hit ${targetDef.name} (${destroyedCount} destroyed, morale ${Math.round(targetState.hp)}%).`,
    'alert',
    targetProvId
  );

  return {
    ok: true,
    intercepted: false,
    message: `${mDef.shortName} strike impacted ${targetDef.name}!`,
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
  if (nation.resources.money < oDef.costMoney || nation.resources.rare < oDef.costRare) {
    return { ok: false, message: 'Insufficient money or rare materials' };
  }
  nation.resources.money -= oDef.costMoney;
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
  const maxStep = hooks.stepCapSec ?? 0.05;
  const dt = Math.min(Math.max(rawDt, 0), maxStep);

  state.trauma = Math.max(0, state.trauma - dt * 1.8);
  for (let i = state.effects.length - 1; i >= 0; i--) {
    state.effects[i].age += dt;
    if (state.effects[i].age >= state.effects[i].life) {
      state.effects.splice(i, 1);
    }
  }

  if (state.phase !== 'playing' || state.speed === 0) return;

  const wasTeamUp = isTeamUpActive(state);
  if (wasTeamUp) {
    state.peaceTimerSec = Math.max(0, (state.peaceTimerSec ?? 0) - dt);
    if (state.peaceTimerSec <= 0) {
      state.peaceTimerSec = 0;
      pushEvent(
        state,
        'Team-Up Truce ended! War declarations, missile strikes, and combat are now live.',
        'alert'
      );
      hooks.onAlert?.();
    }
  }
  const teamUpActive = isTeamUpActive(state);

  const simDt = dt * state.speed;
  const prevHourIndex = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);
  state.simTimeSec += simDt;
  const newHourIndex = Math.floor(state.simTimeSec / SECONDS_PER_GAME_HOUR);

  const totalHours = 6 + newHourIndex;
  state.day = 1 + Math.floor(totalHours / 24);
  state.hour = totalHours % 24;

  const hoursPassed = newHourIndex - prevHourIndex;
  if (hoursPassed > 0) {
    for (let h = 0; h < hoursPassed; h++) {
      // 1a. Resource income + Morale recovery + 34% Insurgency risk
      for (const pState of Object.values(state.provinces)) {
        if (pState.owner === NEUTRAL_FACTION_ID) continue;
        const def = PROVINCE_MAP[pState.id];
        if (!def || def.isSea) continue;
        const nation = state.nations[pState.owner];
        if (!nation) continue;
        const inc = getProvinceIncomePerHour(def, pState, nation, state);
        nation.resources.supplies += inc.supplies;
        nation.resources.components += inc.components;
        nation.resources.fuel += inc.fuel;
        nation.resources.electronics += inc.electronics;
        nation.resources.rare += inc.rare;
        nation.resources.manpower += inc.manpower;
        nation.resources.money += inc.money;

        const garrisonCount = state.units.filter(
          (u) =>
            u.hp > 0 &&
            u.owner === pState.owner &&
            u.provinceId === pState.id &&
            UNIT_DEFS[u.type].domain === 'land'
        ).length;

        if (pState.underAttackTimer <= 0 && pState.hp < pState.maxHp) {
          const garrisonBoost = garrisonCount > 0 ? 1.2 : 0;
          const fortBoost = (pState.buildings.fort ?? 0) * 0.4;
          const hospBoost = (pState.buildings.hospital ?? 0) * 0.4;
          pState.hp = Math.min(pState.maxHp, pState.hp + 1.5 + garrisonBoost + fortBoost + hospBoost);
        }

        // Low-morale (<34%) insurgency check on ungarrisoned captured provinces (paused during Team-Up Truce)
        if (!teamUpActive && pState.hp < INSURGENCY_MORALE_THRESHOLD && garrisonCount === 0 && !def.isCapital) {
          if (stepSeededRng(state) < 0.22) {
            const oldOwner = pState.owner;
            pState.owner = NEUTRAL_FACTION_ID;
            pState.hp = 50;
            pState.productionQueue = [];
            spawnUnit(state, NEUTRAL_FACTION_ID, 'infantry', pState.id, 1);
            pushEvent(
              state,
              `INSURGENCY: ${def.name} rebelled from ${getFactionDef(oldOwner).shortName} (morale < 34% ungarrisoned)!`,
              'alert',
              def.id
            );
            if (oldOwner === state.playerFaction) hooks.onAlert?.();
          }
        }
      }

      // 1b. Officer passive XP
      for (const off of state.officers) {
        const pState = state.provinces[off.provinceId];
        if (!pState || pState.owner !== off.owner) continue;
        const leveled = awardOfficerXp(off, 15);
        if (leveled) {
          const oDef = getOfficerDef(off.id);
          pushEvent(state, `${oDef?.callsign ?? off.id} promoted to Lv.${off.level}.`, 'info', off.provinceId);
        }
      }

      // 1c. Army HP/day + Hospital + Coalition healing, HP pooling & Forced March boost attrition
      for (const unit of state.units) {
        const pState = state.provinces[unit.provinceId];
        const loadoutDef = LOADOUT_DEFS[unit.loadout ?? 'standard'];
        const provHeal = getProvinceHealingPerHour(
          state,
          pState,
          unit.owner,
          UNIT_DEFS[unit.type].domain
        );
        const regen = provHeal + loadoutDef.regenPerHour;
        if (regen > 0 && unit.hp < unit.maxHp) {
          unit.hp = Math.min(unit.maxHp, unit.hp + regen);
        }
        if (unit.boostActive && unit.toProvinceId) {
          unit.hp = Math.max(8, unit.hp - 1.5);
        }
      }
      poolHomogeneousProvinceHp(state);

      // 1c-bis. Hourly Espionage execution & upkeep (strictly fog-integrated)
      if (state.spies && state.spies.length > 0) {
        const capturedIds = new Set<string>();
        for (const spy of state.spies) {
          if (!spy.active) continue;
          const ownerNat = state.nations[spy.owner];
          const pState = state.provinces[spy.provinceId];
          const pDef = PROVINCE_MAP[spy.provinceId];
          if (!ownerNat || !pState || !pDef || pDef.isSea) {
            spy.active = false;
            continue;
          }
          if (ownerNat.resources.money < spy.upkeepMoneyPerHour) {
            spy.active = false;
            spy.lastReport = 'Suspended (insufficient Money upkeep)';
            continue;
          }
          ownerNat.resources.money -= spy.upkeepMoneyPerHour;

          if (spy.type === 'counter_ops') {
            if (pState.owner !== spy.owner) {
              spy.active = false;
              continue;
            }
            const hostiles = state.spies.filter(
              (other) =>
                other.active &&
                other.id !== spy.id &&
                !capturedIds.has(other.id) &&
                other.owner !== spy.owner &&
                other.type !== 'counter_ops' &&
                other.provinceId === spy.provinceId
            );
            for (const targetSpy of hostiles) {
              if (stepSeededRng(state) < 0.28) {
                capturedIds.add(targetSpy.id);
                spy.lastReport = `Captured ${getFactionDef(targetSpy.owner).shortName} ${targetSpy.type} operative!`;
                pushEvent(
                  state,
                  `COUNTER-OPS: ${getFactionDef(spy.owner).shortName} neutralized a ${getFactionDef(targetSpy.owner).shortName} ${targetSpy.type} spy in ${pDef.name}.`,
                  'alert',
                  pDef.id
                );
                if (targetSpy.owner === state.playerFaction || spy.owner === state.playerFaction) {
                  hooks.onAlert?.();
                }
              }
            }
            continue;
          }

          if (pState.owner === spy.owner || pState.owner === NEUTRAL_FACTION_ID || areCoalitionAllies(state, spy.owner, pState.owner)) {
            continue;
          }
          const targetNat = state.nations[pState.owner];
          if (!targetNat) continue;

          if (spy.type === 'intelligence') {
            spy.lastReport = `Recon active over ${pDef.name} (+neighbors)`;
          } else if (teamUpActive) {
            spy.lastReport = 'Standing by (Team-Up Truce active)';
          } else if (spy.type === 'corruption') {
            const drained = Math.min(targetNat.resources.money, 25);
            targetNat.resources.money -= drained;
            pState.hp = Math.max(15, pState.hp - 2);
            spy.lastReport = `Drained $${Math.round(drained)} & dropped morale to ${Math.round(pState.hp)}%`;
          } else if (spy.type === 'sabotage') {
            const hasCounter = state.spies.some(
              (c) => c.active && c.owner === pState.owner && c.type === 'counter_ops' && c.provinceId === spy.provinceId
            );
            const chance = hasCounter ? 0.14 : 0.32;
            if (stepSeededRng(state) < chance) {
              if (pState.productionQueue.length > 0) {
                pState.productionQueue[0].remainingSec += 4;
                spy.lastReport = `Delayed ${pDef.name} mobilization queue`;
              } else {
                const dmgKey = (['local_industry', 'industry', 'hospital', 'army_base', 'airbase', 'recruiting'] as BuildingType[]).find(
                  (bk) => (pState.buildings[bk] ?? 0) > 0
                );
                if (dmgKey) {
                  pState.buildings[dmgKey] -= 1;
                  spy.lastReport = `Damaged ${BUILDING_DEFS[dmgKey].short} in ${pDef.name}`;
                  if (pState.owner === state.playerFaction || spy.owner === state.playerFaction) {
                    pushEvent(
                      state,
                      `SABOTAGE: ${BUILDING_DEFS[dmgKey].short} damaged in ${pDef.name}!`,
                      'alert',
                      pDef.id
                    );
                  }
                }
              }
            }
          }
        }
        if (capturedIds.size > 0) {
          state.spies = state.spies.filter((s) => !capturedIds.has(s.id));
        }
      }

      // 1d. Fog-safe AI commanders act ONCE per game hour with error isolation
      const botRng = () => stepSeededRng(state);
      const loggedCoalitionAidThisHour = new Set<string>();
      for (const factionId of PLAYABLE_FACTIONS) {
        if (state.gameMode !== 'spectator' && factionId === state.playerFaction) continue;
        try {
          const acts = computeAiActions(state, factionId, botRng);
          for (const a of acts) {
            if (a.kind === 'research' && a.techId) startResearch(state, factionId, a.techId);
            else if (a.kind === 'build' && a.provinceId && a.buildingType) {
              startBuilding(state, factionId, a.provinceId, a.buildingType);
            } else if (a.kind === 'recruit' && a.provinceId && a.unitType) {
              startRecruiting(state, factionId, a.provinceId, a.unitType);
            } else if (a.kind === 'move' && a.unitId && a.targetProvinceId) {
              const destProv = state.provinces[a.targetProvinceId];
              const moved = issueMoveOrder(state, a.unitId, a.targetProvinceId, factionId);
              if (
                moved.ok &&
                destProv &&
                destProv.owner !== factionId &&
                areCoalitionAllies(state, factionId, destProv.owner) &&
                destProv.owner === state.playerFaction &&
                !loggedCoalitionAidThisHour.has(`${factionId}:${destProv.id}`)
              ) {
                loggedCoalitionAidThisHour.add(`${factionId}:${destProv.id}`);
                const unitObj = state.units.find((u) => u.id === a.unitId);
                pushEvent(
                  state,
                  `COALITION AID: ${getFactionDef(factionId).name} sent ${unitObj?.name ?? 'forces'} to reinforce ${PROVINCE_MAP[destProv.id]?.name ?? destProv.id}.`,
                  'diplomacy',
                  destProv.id
                );
              }
            } else if (a.kind === 'diplomacy' && a.targetFactionId && a.diplomacyStatus) {
              if (teamUpActive && a.diplomacyStatus === 'war') continue;
              setDiplomacy(state, factionId, a.targetFactionId, a.diplomacyStatus, hooks);
            } else if (a.kind === 'tribute' && a.targetFactionId) {
              sendTribute(state, factionId, a.targetFactionId);
            } else if (a.kind === 'officer' && a.officerId && a.provinceId) {
              recruitOfficer(state, factionId, a.officerId, a.provinceId);
            } else if (a.kind === 'assign_officer' && a.officerId && a.provinceId) {
              assignOfficer(state, factionId, a.officerId, a.provinceId);
            } else if (a.kind === 'missile' && a.provinceId && a.targetProvinceId && a.missileKind) {
              if (teamUpActive) continue;
              launchMissile(state, factionId, a.provinceId, a.targetProvinceId, a.missileKind, botRng);
            } else if (a.kind === 'market_buy' && a.marketResource) {
              buyMarketResource(state, factionId, a.marketResource, a.marketAmount ?? MARKET_LOT_SIZE);
            } else if (a.kind === 'market_sell' && a.marketResource) {
              sellMarketResource(state, factionId, a.marketResource, a.marketAmount ?? MARKET_LOT_SIZE);
            } else if (a.kind === 'loadout' && a.unitId && a.loadout) {
              setArmyLoadout(state, factionId, a.unitId, a.loadout);
            } else if (a.kind === 'spy_deploy' && a.provinceId && a.spyType) {
              deploySpyMission(state, factionId, a.provinceId, a.spyType);
            }
          }
        } catch (err) {
          console.error(`[Bot Error Isolation] ${factionId} skipped hour tick:`, err);
        }
      }
    }

    for (const unit of state.units) {
      if ((unit.type === 'submarine' || unit.type === 'ssbn') && stepSeededRng(state) < 0.25) {
        pushEffect(state, {
          kind: 'sonar',
          lat: unit.lat,
          lng: unit.lng,
          life: 1.9,
          radius: 26,
          color: unit.owner === state.playerFaction ? '#0284c7' : '#dc2626',
        });
        if (unit.owner === state.playerFaction && stepSeededRng(state) < 0.15) {
          hooks.onSonar?.();
        }
      }
    }
  }

  // 2. Concurrent 2-slot Multi-Level Research progression
  for (const factionId of PLAYABLE_FACTIONS) {
    const nation = state.nations[factionId];
    if (!nation.tech.levels) nation.tech.levels = {};
    for (let i = nation.tech.activeSlots.length - 1; i >= 0; i--) {
      const slot = nation.tech.activeSlots[i];
      slot.remainingSec -= simDt;
      if (slot.remainingSec <= 0) {
        nation.tech.activeSlots.splice(i, 1);
        const curLvl = getNationTechLevel(nation, slot.techId);
        const newLvl = Math.max(curLvl + 1, slot.targetLevel ?? 1);
        nation.tech.levels[slot.techId] = newLvl;
        if (!nation.tech.unlocked.includes(slot.techId)) {
          nation.tech.unlocked.push(slot.techId);
        }
        const node = TECH_MAP[slot.techId];
        if (factionId === state.playerFaction && node) {
          pushEvent(state, `Research completed: ${node.name} Lv.${newLvl}.`, 'tech');
          hooks.onCapture?.(true);
        }
      }
    }
  }

  // 3. Province queues, rally points & timers
  for (const pState of Object.values(state.provinces)) {
    pState.underAttackTimer = Math.max(0, pState.underAttackTimer - simDt);
    pState.aaCooldownSec = Math.max(0, (pState.aaCooldownSec ?? 0) - simDt);
    if (pState.productionQueue.length > 0) {
      const item = pState.productionQueue[0];
      item.remainingSec -= simDt;
      if (item.remainingSec <= 0) {
        pState.productionQueue.shift();
        if (item.kind === 'unit' && item.unitType) {
          const deployed = spawnUnit(state, pState.owner, item.unitType, pState.id, 1);
          if (pState.rallyProvinceId && pState.rallyProvinceId !== pState.id) {
            issueMoveOrder(state, deployed.id, pState.rallyProvinceId, pState.owner);
          }
          if (pState.owner === state.playerFaction) {
            pushEvent(
              state,
              `${deployed.name} deployed in ${PROVINCE_MAP[pState.id].name}.`,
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
    unit.aaCooldownSec = Math.max(0, (unit.aaCooldownSec ?? 0) - simDt);
    unit.smokeTimer -= simDt;

    if (unit.toProvinceId) {
      const fromId = unit.fromProvinceId ?? unit.provinceId;
      const fromDef = PROVINCE_MAP[fromId];
      const toDef = PROVINCE_MAP[unit.toProvinceId];
      if (fromDef && toDef) {
        const edgeSec = estimateEdgeTravelSec(fromId, unit.toProvinceId, unit, state.nations[unit.owner]);
        const dLat = toDef.lat - fromDef.lat;
        const dLng = toDef.lng - fromDef.lng;

        unit.moveProgress += simDt / edgeSec;
        const t = Math.min(1, unit.moveProgress);
        unit.lat = fromDef.lat + dLat * t;
        let curLng = fromDef.lng + dLng * t;
        if (curLng > 180) curLng -= 360;
        if (curLng < -180) curLng += 360;
        unit.lng = curLng;
        unit.heading = computeHeading(fromDef.lat, fromDef.lng, toDef.lat, toDef.lng);

        if (unit.smokeTimer <= 0 && (unit.type === 'bomber' || unit.type === 'cruiser' || unit.type === 'carrier' || unit.type === 'destroyer')) {
          unit.smokeTimer = 0.28;
          pushEffect(state, {
            kind: 'smoke',
            lat: unit.lat,
            lng: unit.lng,
            life: 1.1,
            radius: unit.type === 'bomber' ? 3.5 : 5,
            color: 'rgba(100, 116, 139, 0.35)',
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

    if (!teamUpActive && unit.attackCooldown <= 0) {
      const target = findBestCombatTarget(unit, state);
      if (target) {
        triggerCoalitionMutualDefense(state, unit.owner, target.owner, hooks);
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

        if (UNIT_DEFS[unit.type].domain === 'air' && provState && provState.owner === target.owner) {
          const rawAa = getAntiAirInterceptChance(state, target.provinceId, target.owner, true);
          if (rawAa > 0) {
            triggerAntiAirReload(state, target.provinceId, target.owner);
          }
          const aaChance = UNIT_DEFS[unit.type].stealth ? rawAa * 0.5 : rawAa;
          if (aaChance > 0 && stepSeededRng(state) < aaChance * 0.5) {
            const aaDmg = Math.round(10 + aaChance * 20);
            unit.hp -= aaDmg;
            unit.hitFlash = 1;
            pushEffect(state, {
              kind: 'intercept',
              lat: unit.lat,
              lng: unit.lng,
              life: 0.45,
              radius: 14,
              color: '#0284c7',
            });
          }
        }

        pushEffect(state, {
          kind:
            unit.type === 'bomber' ||
            unit.type === 'cruiser' ||
            unit.type === 'carrier' ||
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
          color: unit.type === 'artillery' ? '#ca8a04' : '#ea580c',
        });
        pushEffect(state, {
          kind: 'explosion',
          lat: target.lat,
          lng: target.lng,
          life: 0.55,
          radius: target.hp <= 0 ? 18 : 9,
          color: '#ea580c',
        });

        if (target.hp <= 0) {
          unit.kills += 1;
          unit.vetRank = Math.min(3, Math.floor(unit.kills / 2));
          if (state.nations[unit.owner]) state.nations[unit.owner].unitsDestroyed += 1;
          if (state.nations[target.owner]) state.nations[target.owner].unitsLost += 1;
          for (const off of state.officers) {
            if (off.owner === unit.owner && off.provinceId === unit.provinceId) {
              const leveled = awardOfficerXp(off, 35);
              if (leveled) {
                const oDef = getOfficerDef(off.id);
                pushEvent(state, `${oDef?.callsign ?? off.id} promoted to Lv.${off.level}!`, 'info', unit.provinceId);
              }
            }
          }
          state.trauma = Math.min(
            1,
            state.trauma +
              (target.owner === state.playerFaction || unit.owner === state.playerFaction ? 0.3 : 0.08)
          );
          pushEffect(state, {
            kind: 'smoke',
            lat: target.lat,
            lng: target.lng,
            life: 1.8,
            radius: 15,
            color: 'rgba(71, 85, 105, 0.55)',
          });
          if (unit.owner === state.playerFaction || target.owner === state.playerFaction) {
            pushEvent(
              state,
              `${getFactionDef(unit.owner).shortName} ${unit.name} destroyed ${getFactionDef(target.owner).shortName} ${target.name} at ${PROVINCE_MAP[target.provinceId]?.name ?? ''}.`,
              'combat',
              target.provinceId
            );
          }
          if (!playedCombatSound) {
            hooks.onCombat?.(true);
            playedCombatSound = true;
          }
        } else if (
          !playedCombatSound &&
          (unit.owner === state.playerFaction || target.owner === state.playerFaction)
        ) {
          hooks.onCombat?.(false);
          playedCombatSound = true;
        }
      }
    }
  }

  state.units = state.units.filter((u) => u.hp > 0);
  if (state.selectedUnitId && !state.units.some((u) => u.id === state.selectedUnitId)) {
    state.selectedUnitId = null;
  }
  poolHomogeneousProvinceHp(state);

  // 5. Province capturing by uncontested land units (lowers morale so garrisons prevent rebellions)
  if (!teamUpActive) for (const pState of Object.values(state.provinces)) {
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
      triggerCoalitionMutualDefense(state, capOwner, pState.owner, hooks);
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
        pState.rallyProvinceId = null;
        pState.productionQueue = [];
        pState.hp = Math.max(26, Math.min(42, pState.hp - 35));
        if (state.nations[capOwner]) state.nations[capOwner].provincesCaptured += 1;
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
          `${getFactionDef(capOwner).name} captured ${def.name} (${def.vpValue} VP)! Morale ${Math.round(pState.hp)}%.`,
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

  // 6. Victory/defeat or spectator conclusion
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
    const def = PROVINCE_MAP[id];
    migratedProvinces[id] = {
      ...p,
      hp: typeof p.hp === 'number' ? p.hp : 100,
      maxHp: typeof p.maxHp === 'number' ? p.maxHp : 100,
      buildings: {
        industry: b.industry ?? 0,
        local_industry: b.local_industry ?? 0,
        recruiting: b.recruiting ?? (def?.isCapital ? 1 : 0),
        army_base: b.army_base ?? (def?.isCapital ? 1 : 0),
        airbase: b.airbase ?? 0,
        navalbase: b.navalbase ?? 0,
        hospital: b.hospital ?? 0,
        fort: b.fort ?? 0,
        antiair: b.antiair ?? 0,
        silo: b.silo ?? 0,
      },
      captureProgress: p.captureProgress ?? 0,
      capturingBy: p.capturingBy ?? null,
      underAttackTimer: p.underAttackTimer ?? 0,
      aaCooldownSec: p.aaCooldownSec ?? 0,
      rallyProvinceId: p.rallyProvinceId ?? null,
      productionQueue: Array.isArray(p.productionQueue) ? p.productionQueue : [],
    };
  }

  const migratedNations: Record<FactionId, NationState> = {};
  for (const [fid, n] of Object.entries(parsed.nations)) {
    const rawRes = (n.resources ?? {}) as unknown as Partial<Record<string, number>>;
    const legacyTech = (n.tech ?? {}) as {
      unlocked?: string[];
      levels?: Record<string, number>;
      activeId?: string | null;
      remainingSec?: number;
      totalSec?: number;
      activeSlots?: Array<{ techId: string; targetLevel?: number; remainingSec: number; totalSec: number }>;
    };
    const activeSlots = Array.isArray(legacyTech.activeSlots)
      ? legacyTech.activeSlots.map((s) => ({ ...s, targetLevel: s.targetLevel ?? 1 }))
      : legacyTech.activeId
        ? [
            {
              techId: legacyTech.activeId,
              targetLevel: 1,
              remainingSec: legacyTech.remainingSec ?? 15,
              totalSec: legacyTech.totalSec ?? 15,
            },
          ]
        : [];
    const unlockedList = Array.isArray(legacyTech.unlocked) ? legacyTech.unlocked : [];
    const levels: Record<string, number> = { ...(legacyTech.levels ?? {}) };
    for (const tid of unlockedList) {
      if ((levels[tid] ?? 0) < 1) levels[tid] = 1;
    }
    const fDef = getFactionDef(fid);
    migratedNations[fid] = {
      ...n,
      resources: {
        supplies: rawRes.supplies ?? 300,
        components: rawRes.components ?? 240,
        fuel: rawRes.fuel ?? 240,
        electronics: rawRes.electronics ?? 180,
        rare: rawRes.rare ?? 100,
        manpower: rawRes.manpower ?? 200,
        money: rawRes.money ?? rawRes.funds ?? 600,
      },
      tech: {
        unlocked: unlockedList,
        levels,
        activeSlots,
      },
      botId: n.botId ?? DEFAULT_BOT_ASSIGNMENTS[fid] ?? 'standard',
      militaryDoctrine: n.militaryDoctrine ?? fDef.militaryDoctrine ?? 'european',
      aiStage: n.aiStage ?? 'open',
      missilesLaunched: n.missilesLaunched ?? 0,
      nukesLaunched: n.nukesLaunched ?? 0,
      unitsDestroyed: n.unitsDestroyed ?? 0,
      unitsLost: n.unitsLost ?? 0,
      provincesCaptured: n.provincesCaptured ?? 0,
    };
  }

  let seq = 0;
  const migratedUnits: UnitEntity[] = parsed.units.map((u) => {
    seq += 1;
    return {
      ...u,
      name: u.name ?? `${ordinal(seq)} ${UNIT_DEFS[u.type]?.shortName ?? u.type} Corps`,
      size: typeof u.size === 'number' && u.size >= 1 ? u.size : 1,
      loadout: u.loadout ?? 'standard',
      boostActive: Boolean(u.boostActive),
      aaCooldownSec: u.aaCooldownSec ?? 0,
    };
  });

  const seed = typeof parsed.rngSeed === 'number' ? parsed.rngSeed : 20260401;
  return {
    ...(parsed as GameState),
    saveVersion: SAVE_SCHEMA_VERSION,
    gameMode: parsed.gameMode === 'spectator' ? 'spectator' : 'campaign',
    speed: migratedSpeed,
    rngSeed: seed,
    rngState: typeof parsed.rngState === 'number' ? parsed.rngState : seed,
    peaceTimerSec:
      typeof parsed.peaceTimerSec === 'number' && Number.isFinite(parsed.peaceTimerSec)
        ? Math.max(0, parsed.peaceTimerSec)
        : 0,
    market: parsed.market ?? createInitialMarket(),
    officers: Array.isArray(parsed.officers) ? parsed.officers : [],
    spies: Array.isArray(parsed.spies) ? parsed.spies : [],
    effects: Array.isArray(parsed.effects) ? parsed.effects : [],
    events: Array.isArray(parsed.events) ? parsed.events : [],
    provinces: migratedProvinces,
    nations: migratedNations,
    units: migratedUnits,
    vpTarget: typeof parsed.vpTarget === 'number' ? parsed.vpTarget : VP_TARGET,
    trauma: typeof parsed.trauma === 'number' ? parsed.trauma : 0,
    endSnapshot: parsed.endSnapshot ?? null,
    nextEntitySeq: typeof parsed.nextEntitySeq === 'number' ? parsed.nextEntitySeq : 100,
    nextArmySeq: typeof parsed.nextArmySeq === 'number' ? parsed.nextArmySeq : seq,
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
