import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_STRATEGIC_FOCUSES,
  COUNTRY_BOTS,
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  STRATEGIC_FOCUS_DEFS,
  buildView,
  computeAiActions,
  computeVisibleProvinces,
  createEmptyBotMemory,
  determineAiStage,
  getBotCampaignPlan,
  selectStrategicFocus,
} from './ai';
import { awardOfficerXp, getOfficerBonusValue } from './officers';
import {
  MAX_SPIES_PER_NATION,
  SAVE_SCHEMA_VERSION,
  assignOfficer,
  buyMarketResource,
  createInitialGameState,
  deploySpyMission,
  dispatchImmediateCoalitionRelief,
  issueAttackOrder,
  issueMoveOrder,
  issueStackMoveOrder,
  launchMissile,
  migrateCampaignSave,
  poolHomogeneousProvinceHp,
  recallSpyMission,
  recruitOfficer,
  sellMarketResource,
  setArmyLoadout,
  setDiplomacy,
  setProvinceRallyPoint,
  splitArmy,
  startBuilding,
  startRecruiting,
  startResearch,
  stepSimulation,
  stopUnitOrder,
  appendWaypointOrder,
  toggleArmyBoost,
} from './engine';
import { runBotTournament, runHeadlessMatch } from './headless';
import {
  AA_RELOAD_SEC,
  ARENA_LIST,
  BUILDING_DEFS,
  COUNTRY_LIST,
  DOCTRINE_CONFIG,
  FACTION_DEFS,
  GEO_DATA,
  HEALING_RATES_PER_DAY,
  MAP_BOUNDS,
  MAX_RESEARCH_SLOTS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  RESOURCE_KEYS,
  RIVER_CROSSING_MODIFIER,
  SECONDS_PER_GAME_HOUR,
  TECH_BRANCHES,
  TECH_NODES,
  TERRAIN_MODIFIERS,
  TOTAL_LAND_VP,
  UNIT_DEFS,
  UNIT_LIST,
  VP_TARGET,
  createMulberry32,
  getDoctrineEarlyTechIds,
  getEffectiveTechUnlockDay,
  getFactionDef,
  getNationTechLevel,
  getTechLevelCost,
  getTechMaxLevel,
  isPlayableFaction,
} from './mapData';
import {
  areCoalitionAllies,
  canAfford,
  canRecruitUnit,
  computeAttackDamage,
  cosineSimilarity,
  estimateEdgeTravelSec,
  estimateRouteEtaSec,
  evaluateGameOutcome,
  findBestCombatTarget,
  findRoute,
  formatDuration,
  getAntiAirInterceptChance,
  getArmyCombatStats,
  getCoalitionVictoryPoints,
  getDoctrineAttackMult,
  getDoctrineUnitStats,
  getGlobalRankings,
  getNationIncomePerHour,
  getProvinceHealingPerDay,
  getProvinceIncomePerHour,
  getRangedTargetProvinces,
  getSpectatorStandings,
  getSpectatorWinner,
  getTeamUpRemainingSec,
  getVictoryPoints,
  isAirliftEdge,
  isHostile,
  isIslandProvince,
  isTeamUpActive,
} from './rules';

const REQUIRED_COUNTRIES = [
  'india',
  'pakistan',
  'bangladesh',
  'nepal',
  'bhutan',
  'sri_lanka',
  'maldives',
  'afghanistan',
  'china',
  'myanmar',
  'russia',
  'kazakhstan',
  'mongolia',
  'uzbekistan',
  'turkmenistan',
  'kyrgyzstan',
  'tajikistan',
  'iran',
  'oman',
  'uae',
  'north_korea',
  'south_korea',
  'japan',
  'taiwan',
  'laos',
  'vietnam',
  'thailand',
  'cambodia',
  'malaysia',
  'brunei',
  'philippines',
  'indonesia',
];

const REQUIRED_SEA_ZONES = [
  'sea_hormuz',
  'sea_malacca',
  'sea_java',
  'sea_banda',
  'sea_philippine',
  'sea_yellow',
  'sea_japan',
  'sea_east_china',
];

test('Stage 1: 32 India-POV Natural Earth countries, sea chokepoints, rivers/lakes/landforms, and symmetric borders', () => {
  assert.equal(PLAYABLE_FACTIONS.length, 32);
  assert.equal(COUNTRY_LIST.length, 32);

  for (const cid of REQUIRED_COUNTRIES) {
    assert.ok(PLAYABLE_FACTIONS.includes(cid), `Missing playable country ${cid}`);
    assert.equal(isPlayableFaction(cid), true);
    const def = getFactionDef(cid);
    assert.ok(def.flagStyle && def.flagStyle.bands.length > 0);
    assert.ok(PROVINCE_MAP[def.capitalId]?.isCapital, `Missing capital for ${cid}: ${def.capitalId}`);
    assert.equal(PROVINCE_MAP[def.capitalId]?.initialOwner, cid);
  }

  for (const sid of REQUIRED_SEA_ZONES) {
    assert.ok(PROVINCE_MAP[sid]?.isSea, `Missing sea zone ${sid}`);
  }
  assert.equal(PROVINCE_MAP.sea_hormuz.countryLabel, 'Chokepoint');
  assert.equal(PROVINCE_MAP.sea_malacca.countryLabel, 'Chokepoint');
  assert.equal(
    PROVINCE_DEFS.filter((p) => p.isSea).length,
    13,
    'Expected 13 strategic sea zones including chokepoints'
  );

  for (const legacy of ['usa', 'crimson', 'eurasia', 'pacific']) {
    assert.ok(!PLAYABLE_FACTIONS.includes(legacy));
    assert.equal(FACTION_DEFS[legacy], undefined);
  }

  assert.equal(isPlayableFaction(NEUTRAL_FACTION_ID), false);
  assert.ok((GEO_DATA.rivers?.length ?? 0) > 0, 'Natural Earth rivers should be loaded');
  assert.ok((GEO_DATA.landforms?.length ?? 0) > 0, 'Natural Earth landforms should be loaded');
  assert.equal(PROVINCE_MAP.ind_ladakh.initialOwner, 'india');
  assert.equal(PROVINCE_MAP.ind_jk.initialOwner, 'india');
  assert.equal(PROVINCE_MAP.ind_northeast.initialOwner, 'india');

  for (const p of PROVINCE_DEFS) {
    for (const nId of p.neighbors) {
      assert.ok(PROVINCE_MAP[nId]?.neighbors.includes(p.id), `Asymmetric land link ${p.id} <-> ${nId}`);
    }
    for (const sId of p.seaNeighbors ?? []) {
      assert.ok((PROVINCE_MAP[sId]?.seaNeighbors ?? []).includes(p.id), `Asymmetric sea link ${p.id} <-> ${sId}`);
    }
  }

  assert.ok(VP_TARGET >= TOTAL_LAND_VP * 0.35 && VP_TARGET <= TOTAL_LAND_VP * 0.7);
});

test('Stage 2: 7-resource economy, market buy/sell pricing, and hourly income ticks', () => {
  assert.deepEqual(RESOURCE_KEYS, [
    'supplies',
    'components',
    'fuel',
    'electronics',
    'rare',
    'manpower',
    'money',
  ]);
  const state = createInitialGameState('india', 'Econ');
  state.phase = 'playing';
  for (const n of Object.values(state.nations)) n.aiTimer = 9999;

  const startMoney = state.nations.india.resources.money;
  const startSup = state.nations.india.resources.supplies;
  const buyRes = buyMarketResource(state, 'india', 'supplies', 50);
  assert.equal(buyRes.ok, true);
  assert.equal(state.nations.india.resources.supplies, startSup + 50);
  assert.ok(state.nations.india.resources.money < startMoney);

  const sellRes = sellMarketResource(state, 'india', 'supplies', 50);
  assert.equal(sellRes.ok, true);
  assert.equal(state.nations.india.resources.supplies, startSup);

  const hourly = getNationIncomePerHour(state, 'india');
  assert.ok(hourly.money > 0 && hourly.electronics > 0 && hourly.components > 0);
  const moneyBeforeTick = state.nations.india.resources.money;
  state.speed = 1;
  state.simTimeSec = SECONDS_PER_GAME_HOUR - 0.01;
  stepSimulation(state, 0.05);
  assert.ok(
    Math.abs(state.nations.india.resources.money - moneyBeforeTick - hourly.money) < 0.05
  );
});

test('Stage 3: 11 research tabs, Day unlock gates, prerequisite checks, and 2 concurrent slots', () => {
  assert.equal(TECH_BRANCHES.length, 11);
  assert.ok(TECH_NODES.length >= 55);
  assert.equal(MAX_RESEARCH_SLOTS, 2);

  const state = createInitialGameState('india', 'TechTest');
  state.phase = 'playing';
  state.nations.india.resources = {
    supplies: 3000,
    components: 3000,
    fuel: 3000,
    electronics: 3000,
    rare: 2000,
    manpower: 2000,
    money: 5000,
  };

  // Day 1 node succeeds
  assert.equal(startResearch(state, 'india', 'inf_motorized').ok, true);
  // Day 4 node blocked on Day 1
  const d4 = startResearch(state, 'india', 'inf_special_forces');
  assert.equal(d4.ok, false);

  // Rule change explanation (U2 Doctrines): India defaults to Western Doctrine, which shifts
  // arm_mbt to Day 2 (+1) while granting early Day-1 access to arm_recon instead.
  assert.equal(startResearch(state, 'india', 'arm_mbt').ok, false);
  // Second concurrent Day 1 slot succeeds using Western's early arm_recon
  assert.equal(startResearch(state, 'india', 'arm_recon').ok, true);
  // Third slot rejected
  assert.equal(startResearch(state, 'india', 'nav_patrol').ok, false);

  // Complete both over simulation ticks
  state.speed = 10;
  for (let i = 0; i < 60; i++) {
    stepSimulation(state, 0.05);
  }
  assert.ok(state.nations.india.tech.unlocked.includes('inf_motorized'));
  assert.ok(state.nations.india.tech.unlocked.includes('arm_recon'));
  assert.equal(state.nations.india.tech.activeSlots.length, 0);
});

test('Stage 4: Named armies, Split, Loadout, Boost, Route ETA, Rally Points, and Insurgency', () => {
  const state = createInitialGameState('india', 'ArmyTest');
  state.phase = 'playing';
  state.peaceTimerSec = 0;
  for (const n of Object.values(state.nations)) n.aiTimer = 9999;

  const corps = state.units.find((u) => u.owner === 'india' && u.size >= 2)!;
  assert.ok(corps && corps.name.includes('Corps'));

  // Split detachment
  const splitRes = splitArmy(state, 'india', corps.id);
  assert.equal(splitRes.ok, true);
  assert.ok(splitRes.newUnitId);

  // Loadout requires research first
  assert.equal(setArmyLoadout(state, 'india', corps.id, 'medical_care').ok, false);
  state.nations.india.tech.unlocked.push('loadout_medical');
  assert.equal(setArmyLoadout(state, 'india', corps.id, 'medical_care').ok, true);

  // Boost multiplies speed & shortens route ETA
  assert.equal(issueMoveOrder(state, corps.id, 'pak_islamabad').ok, true);
  const baseEta = estimateRouteEtaSec(corps, state.nations.india);
  const baseStats = getArmyCombatStats(corps, state.nations.india, state);
  assert.equal(toggleArmyBoost(state, 'india', corps.id).ok, true);
  const boostedEta = estimateRouteEtaSec(corps, state.nations.india);
  const boostedStats = getArmyCombatStats(corps, state.nations.india, state);
  assert.ok(boostedEta < baseEta);
  assert.ok(boostedStats.speed > baseStats.speed);

  // Rally points
  const rally = setProvinceRallyPoint(state, 'india', 'ind_delhi', 'ind_up');
  assert.equal(rally.ok, true);
  assert.equal(state.provinces.ind_delhi.rallyProvinceId, 'ind_up');

  // Un-garrisoned low morale (<34%) triggers insurgency
  state.units = [];
  state.provinces.pak_sindh.owner = 'india';
  state.provinces.pak_sindh.hp = 20;
  state.speed = 1;
  state.simTimeSec = SECONDS_PER_GAME_HOUR - 0.01;
  stepSimulation(state, 0.05);
  assert.equal(
    state.provinces.pak_sindh.owner,
    'neutral',
    'Un-garrisoned <34% morale city must rebel to neutral insurgents'
  );
});

test('Stage 4: Anti-air, missile silos, war-crime morale drop, officers, and v1 save migration', () => {
  const state = createInitialGameState('india', 'MissileTest');
  state.phase = 'playing';
  state.peaceTimerSec = 0;

  const baseChance = getAntiAirInterceptChance(state, 'pak_islamabad', 'pakistan');
  state.provinces.pak_islamabad.buildings.antiair = 2;
  assert.ok(getAntiAirInterceptChance(state, 'pak_islamabad', 'pakistan') > baseChance);

  state.provinces.ind_delhi.buildings.silo = 2;
  state.nations.india.resources = {
    supplies: 1000,
    components: 1000,
    fuel: 1000,
    electronics: 1000,
    rare: 500,
    manpower: 500,
    money: 2000,
  };
  state.nations.india.tech.unlocked.push('msl_nuclear');

  const homeBefore = state.provinces.ind_up.hp;
  const nuke = launchMissile(state, 'india', 'ind_delhi', 'pak_islamabad', 'nuclear', () => 0.99);
  assert.equal(nuke.ok, true);
  assert.equal(nuke.intercepted, false);
  assert.ok(state.provinces.ind_up.hp < homeBefore, 'Nuclear strike triggers war-crime home morale drop');

  // Officer recruitment & leveling
  assert.equal(recruitOfficer(state, 'india', 'thunderhead', 'ind_delhi').ok, true);
  const officer = state.officers.find((o) => o.id === 'thunderhead')!;
  assert.equal(awardOfficerXp(officer, 120), true);
  assert.ok(getOfficerBonusValue(officer) > 0.1);
  assert.equal(assignOfficer(state, 'india', 'thunderhead', 'ind_up').ok, true);

  // Legacy v1 migration
  const migrated = migrateCampaignSave({
    phase: 'playing',
    commanderName: 'OldCmdr',
    playerFaction: 'india',
    speed: 2,
    provinces: state.provinces,
    nations: Object.fromEntries(
      Object.entries(state.nations).map(([fid, n]) => [
        fid,
        {
          ...n,
          resources: { funds: 750, supplies: 400, fuel: 300, manpower: 250, rare: 120 },
          tech: { unlocked: ['inf_motorized'], activeId: 'arm_mbt', remainingSec: 8, totalSec: 16 },
        },
      ])
    ),
    units: state.units,
  });
  assert.ok(migrated);
  assert.equal(migrated.saveVersion, SAVE_SCHEMA_VERSION);
  assert.equal(migrated.speed, 4);
  assert.equal(migrated.nations.india.resources.money, 750);
  assert.equal(migrated.nations.india.tech.activeSlots[0]?.techId, 'arm_mbt');
});

test('Stage 5: Fog-safe buildView hides unseen provinces, buildings, queues, and distant enemies', () => {
  const state = createInitialGameState('india', 'FogTest');
  state.provinces.chn_beijing.productionQueue.push({
    id: 'secret_q',
    kind: 'building',
    buildingType: 'industry',
    remainingSec: 40,
    totalSec: 40,
  });

  const pakView = buildView(state, 'pakistan', createEmptyBotMemory());
  assert.equal((pakView as unknown as { state?: unknown }).state, undefined);
  assert.equal(pakView.provinces.pak_islamabad.isVisible, true);
  assert.equal(pakView.provinces.pak_islamabad.productionQueueLen, 0);

  for (const hiddenId of ['ind_odisha', 'chn_beijing', 'chn_east', 'mmr_yangon', 'bgd_dhaka']) {
    assert.equal(pakView.provinces[hiddenId].isVisible, false);
    assert.equal(pakView.provinces[hiddenId].owner, null);
    assert.equal(pakView.provinces[hiddenId].buildings, null);
    assert.equal(pakView.provinces[hiddenId].productionQueueLen, null);
  }

  for (const enemy of pakView.visibleEnemyUnits) {
    assert.ok(pakView.visibleProvinceIds.has(enemy.provinceId));
  }
});

test('Stage 5: All 16 CountryBot instances run cleanly, block illegal actions, survive elimination & errors', () => {
  assert.equal(BOT_STRATEGY_LIST.length, 16);
  const rng = createMulberry32(99);

  for (const botMeta of BOT_STRATEGY_LIST) {
    const bot = COUNTRY_BOTS[botMeta.id];
    assert.ok(bot && bot.id === botMeta.id);

    const state = createInitialGameState('india', 'BotCheck', 4, {
      gameMode: 'spectator',
      botAssignments: { pakistan: bot.id },
      seed: 1234,
    });
    const mem = createEmptyBotMemory();
    const view = buildView(state, 'pakistan', mem);
    const orders = bot.decide(view, mem, rng);
    assert.ok(Array.isArray(orders));

    // Illegal orders attempted by a rogue bot must be rejected by player rules
    assert.equal(startResearch(state, 'pakistan', 'msl_icbm').ok, false);
    assert.equal(startBuilding(state, 'pakistan', 'ind_delhi', 'industry').ok, false);
    assert.equal(startRecruiting(state, 'pakistan', 'ind_delhi', 'infantry').ok, false);
  }

  // Eliminated country does not crash bot or simulation
  const elimState = createInitialGameState('india', 'ElimTest', 4, {
    gameMode: 'spectator',
    botAssignments: { bhutan: 'maharghya' },
  });
  for (const p of Object.values(elimState.provinces)) {
    if (p.owner === 'bhutan') p.owner = 'india';
  }
  elimState.units = elimState.units.filter((u) => u.owner !== 'bhutan');
  const elimActions = computeAiActions(elimState, 'bhutan', () => 0.5, 'maharghya');
  assert.equal(elimActions.length, 0);

  // Bot error isolation: throwing inside bot.decide logs [Bot Error Isolation] and never crashes simulation
  const crashState = createInitialGameState('india', 'CrashTest', 4, {
    gameMode: 'spectator',
    botAssignments: { nepal: 'kuldeep' },
  });
  crashState.phase = 'playing';
  const origDecide = COUNTRY_BOTS.kuldeep.decide;
  let capturedIsolation = false;
  const origErr = console.error;
  console.error = (...args: unknown[]) => {
    if (String(args[0] ?? '').includes('[Bot Error Isolation]')) {
      capturedIsolation = true;
    } else {
      origErr(...args);
    }
  };
  try {
    COUNTRY_BOTS.kuldeep.decide = () => {
      throw new Error('Synthetic bot exception');
    };
    crashState.simTimeSec = SECONDS_PER_GAME_HOUR - 0.01;
    stepSimulation(crashState, 0.05);
    assert.equal(capturedIsolation, true, 'Bot exception must be caught and isolated');
  } finally {
    COUNTRY_BOTS.kuldeep.decide = origDecide;
    console.error = origErr;
  }
});

test('Stage 5: MAHARGHYA, KULDEEP, and starter_cpp exhibit distinct decisions and flanking plans', () => {
  const kState = createInitialGameState('india', 'KuldeepTest', 4, {
    gameMode: 'spectator',
    botAssignments: { china: 'kuldeep' },
  });
  const kMem = createEmptyBotMemory();
  const kActs = computeAiActions(kState, 'china', () => 0.1, 'kuldeep', kMem);
  assert.ok(kActs.some((a) => a.kind === 'research' && a.techId === 'inf_motorized'));
  const kBuild = kActs.find((a) => a.kind === 'build');
  assert.equal(kBuild?.buildingType, 'industry');

  const mState = createInitialGameState('india', 'MaharghyaTest', 4, {
    gameMode: 'spectator',
    botAssignments: { pakistan: 'maharghya' },
  });
  mState.peaceTimerSec = 0;
  mState.nations.india.diplomacy.pakistan = 'war';
  mState.nations.pakistan.diplomacy.india = 'war';
  const mMem = createEmptyBotMemory();
  mMem.enemySightings.air_s1 = {
    unitId: 'air_s1',
    type: 'bomber',
    owner: 'india',
    provinceId: 'ind_odisha',
    hp: 100,
    maxHp: 115,
    hourSeen: 0,
  };
  mMem.enemySightings.air_s2 = {
    unitId: 'air_s2',
    type: 'fighter',
    owner: 'india',
    provinceId: 'ind_odisha',
    hp: 95,
    maxHp: 105,
    hourSeen: 0,
  };
  const mActs = computeAiActions(mState, 'pakistan', () => 0.1, 'maharghya', mMem);
  assert.ok(mActs.some((a) => a.kind === 'research' && a.techId === 'ftr_air_sup'));

  // Flank weak neighbor + stall pivot
  const flankState = createInitialGameState('india', 'LegendLeader', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'legend_3' },
  });
  for (const fid of PLAYABLE_FACTIONS) {
    if (fid !== 'india') {
      flankState.nations.india.diplomacy[fid] = fid === 'nepal' ? 'war' : 'peace';
      flankState.nations[fid].diplomacy.india = fid === 'nepal' ? 'war' : 'peace';
    }
  }
  flankState.units = flankState.units.filter((u) => u.owner !== 'nepal' && u.owner !== 'india');
  flankState.provinces.npl_kathmandu.buildings.fort = 2;
  const baseUnit = createInitialGameState('india', 'tmp').units[0];
  for (let i = 0; i < 4; i++) {
    flankState.units.push({
      ...baseUnit,
      id: `npl_${i}`,
      owner: 'nepal',
      type: 'infantry',
      provinceId: 'npl_kathmandu',
      toProvinceId: null,
      path: [],
    });
  }
  flankState.units.push(
    {
      ...baseUnit,
      id: 'ind_t1',
      owner: 'india',
      type: 'tank',
      provinceId: 'ind_up',
      toProvinceId: null,
      path: [],
    },
    {
      ...baseUnit,
      id: 'ind_rear',
      owner: 'india',
      type: 'infantry',
      provinceId: 'ind_east',
      toProvinceId: null,
      path: [],
    }
  );
  computeAiActions(flankState, 'india', () => 0.1, 'legend_3');
  const plan = getBotCampaignPlan(flankState, 'india');
  assert.equal(plan?.targetProvinceId, 'npl_west');
});

test('Stage 6: Seeded determinism — identical seeds produce identical outcomes and standings', () => {
  const m1 = runHeadlessMatch({ seed: 777123, maxDays: 3, vpTarget: VP_TARGET, subStepsPerHour: 2 });
  const m2 = runHeadlessMatch({ seed: 777123, maxDays: 3, vpTarget: VP_TARGET, subStepsPerHour: 2 });
  assert.ok(m1.daysElapsed >= 2 || m1.standings[0].vp >= VP_TARGET);
  assert.equal(m1.winnerFactionId, m2.winnerFactionId);
  assert.equal(m1.daysElapsed, m2.daysElapsed);
  assert.deepEqual(m1.standings, m2.standings);
});

test('Stage 6: 100+ headless matches with swapped starting positions finish with 0 errors and 0 stalls', () => {
  const allBots = BOT_STRATEGY_LIST.map((b) => b.id);
  const tournament = runBotTournament({
    bots: allBots,
    matchesPerBot: 7, // 16 * 7 = 112 headless matches across swapped positions
    baseSeed: 5000,
    maxDays: 2,
    vpTarget: 140,
  });

  assert.ok(tournament.totalMatches >= 100, `Expected >= 100 matches, got ${tournament.totalMatches}`);
  assert.equal(tournament.totalErrors, 0, 'Headless bots must complete with 0 errors');
  assert.equal(tournament.totalStalls, 0, 'Headless bots must complete with 0 stalls');
  for (const row of tournament.results) {
    assert.ok(row.avgVp > 0, `${row.botId} should hold positive VP`);
  }
});

test('Stage U0: AI vs AI spectator live interference preserves manual transit orders while bots keep running', () => {
  const state = createInitialGameState('india', 'LiveInterference', 4, {
    gameMode: 'spectator',
    botAssignments: {
      india: 'legend_3',
      china: 'kuldeep',
    },
    seed: 4242,
  });
  state.phase = 'playing';

  // Switch focused nation to China and issue manual move + research + diplomacy interference
  state.playerFaction = 'china';
  const chnUnit = state.units.find((u) => u.owner === 'china' && !u.toProvinceId)!;
  assert.ok(chnUnit);
  const moveTarget = PROVINCE_MAP[chnUnit.provinceId].neighbors[0];
  const moveRes = issueMoveOrder(state, chnUnit.id, moveTarget, 'china');
  assert.equal(moveRes.ok, true);
  const expectedTo = chnUnit.toProvinceId;
  assert.ok(expectedTo);

  const techRes = startResearch(state, 'china', 'inf_motorized');
  assert.equal(techRes.ok, true);
  const diploRes = setDiplomacy(state, 'china', 'pakistan', 'pact');
  assert.equal(diploRes.ok, true);

  // Advance across an hourly AI tick: China's bot still acts on other idle slots/units,
  // while the manually ordered unit keeps its exact in-transit destination.
  state.simTimeSec = SECONDS_PER_GAME_HOUR - 0.01;
  stepSimulation(state, 0.05);

  assert.equal(chnUnit.toProvinceId, expectedTo, 'Bot must not override manual in-transit move');
  assert.equal(state.nations.china.diplomacy.pakistan, 'pact');
  assert.ok(state.nations.china.tech.activeSlots.some((s) => s.techId === 'inf_motorized'));
});

test('Stage U1: 28 spawnable unit types, Lv.1-7 multi-tier research scaling, and v3-to-v4 migration', () => {
  const chartUnits = [
    'naval_infantry',
    'tank_destroyer',
    'towed_artillery',
    'mobile_aa',
    'strike_fighter',
    'frigate',
    'destroyer',
  ] as const;

  assert.equal(UNIT_LIST.length, 28);
  for (const ut of chartUnits) {
    assert.ok(UNIT_DEFS[ut], `Missing chart unit ${ut}`);
    assert.ok(UNIT_DEFS[ut].maxHp > 0 && UNIT_DEFS[ut].speed > 0, `Chart unit ${ut} must have valid stats`);
  }
  assert.equal(UNIT_DEFS.tank_destroyer.requiresTech, 'arm_td');
  assert.equal(UNIT_DEFS.frigate.requiresTech, 'nav_frigate');
  assert.equal(UNIT_DEFS.destroyer.requiresTech, 'nav_destroyer');

  const state = createInitialGameState('india', 'TierTest');
  state.phase = 'playing';
  state.simTimeSec = 6 * 24 * SECONDS_PER_GAME_HOUR;
  state.day = 7;
  state.nations.india.resources = {
    supplies: 9000,
    components: 9000,
    fuel: 9000,
    electronics: 9000,
    rare: 9000,
    manpower: 9000,
    money: 20000,
  };

  assert.equal(getTechMaxLevel('inf_motorized'), 7);
  assert.equal(getNationTechLevel(state.nations.india, 'inf_motorized'), 0);

  // Level 1 -> Level 2 upgrade progression increases cost
  const c1 = getTechLevelCost('inf_motorized', 1).money ?? 0;
  const c2 = getTechLevelCost('inf_motorized', 2).money ?? 0;
  assert.ok(c2 > c1);

  assert.equal(startResearch(state, 'india', 'inf_motorized').ok, true);
  state.speed = 10;
  for (let i = 0; i < 60; i++) stepSimulation(state, 0.05);
  assert.equal(getNationTechLevel(state.nations.india, 'inf_motorized'), 1);

  assert.equal(startResearch(state, 'india', 'inf_motorized').ok, true);
  for (let i = 0; i < 120; i++) stepSimulation(state, 0.05);
  assert.equal(getNationTechLevel(state.nations.india, 'inf_motorized'), 2);

  // Verify spawnability of a newly added chart unit once researched + army_base built
  state.nations.india.tech.unlocked.push('arm_td');
  state.nations.india.tech.levels = {
    ...(state.nations.india.tech.levels ?? {}),
    arm_td: 1,
  };
  state.provinces.ind_delhi.buildings.army_base = 2;
  assert.equal(canRecruitUnit('tank_destroyer', state.provinces.ind_delhi, state.nations.india).ok, true);
  assert.equal(startRecruiting(state, 'india', 'ind_delhi', 'tank_destroyer').ok, true);

  // Legacy v3 migration to v4 adds levels, militaryDoctrine, and new buildings cleanly
  const migrated = migrateCampaignSave({
    saveVersion: 3,
    phase: 'playing',
    commanderName: 'V3',
    playerFaction: 'india',
    speed: 4,
    provinces: state.provinces,
    nations: Object.fromEntries(
      Object.entries(state.nations).map(([fid, n]) => [
        fid,
        {
          ...n,
          militaryDoctrine: undefined,
          tech: { unlocked: ['inf_motorized'], activeSlots: [] },
        },
      ])
    ),
    units: state.units,
  });
  assert.ok(migrated);
  assert.equal(migrated.saveVersion, SAVE_SCHEMA_VERSION);
  assert.equal(getNationTechLevel(migrated.nations.india, 'inf_motorized'), 1);
  assert.ok(migrated.nations.india.militaryDoctrine);
});

test('Stage U2: European baseline vs Western & Eastern doctrines, early research & unit modifiers', () => {
  // European baseline has zero unlock-day offsets
  assert.deepEqual(DOCTRINE_CONFIG.european.unlockOffsets, {});
  assert.deepEqual(getDoctrineEarlyTechIds('western'), [
    'arm_recon',
    'sup_theater_defense',
    'heli_attack',
    'hvy_awacs',
    'inf_airborne',
  ]);
  assert.deepEqual(getDoctrineEarlyTechIds('european'), [
    'inf_mechanized',
    'arm_td',
    'ftr_strike',
    'sup_mobile_aa',
    'sup_mobile_arty',
  ]);
  assert.deepEqual(getDoctrineEarlyTechIds('eastern'), [
    'arm_mbt',
    'sup_mobile_sam',
    'heli_gunship',
    'inf_motorized',
    'sup_towed_arty',
  ]);

  assert.equal(getEffectiveTechUnlockDay('arm_recon', 2, 'western'), 1);
  assert.equal(getEffectiveTechUnlockDay('arm_recon', 2, 'european'), 2);
  assert.equal(getEffectiveTechUnlockDay('arm_mbt', 1, 'eastern'), 1);
  assert.equal(getEffectiveTechUnlockDay('arm_mbt', 1, 'western'), 2);

  // Separate from AiDoctrine (botId)
  const state = createInitialGameState('india', 'DoctrineSep', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'kuldeep', china: 'maharghya' },
    doctrineAssignments: { india: 'western', china: 'eastern', nepal: 'european' },
  });
  assert.equal(state.nations.india.militaryDoctrine, 'western');
  assert.equal(state.nations.india.botId, 'kuldeep');
  assert.equal(state.nations.china.militaryDoctrine, 'eastern');
  assert.equal(state.nations.china.botId, 'maharghya');

  // Unit stat modifiers differ across doctrines
  const westTank = getDoctrineUnitStats('western', 'tank');
  const eastTank = getDoctrineUnitStats('eastern', 'tank');
  assert.ok(westTank.hpMult > eastTank.hpMult, 'Western MBTs get +10% HP');
  assert.ok(eastTank.speedMult > westTank.speedMult, 'Eastern MBTs get +10% Speed');
  assert.ok(
    getDoctrineAttackMult('eastern', 'tank', 'tank') >
      getDoctrineAttackMult('western', 'tank', 'tank')
  );
});

test('Stage U3: Terrain speed/defense, river crossings, and 10 city infrastructure buildings', () => {
  assert.equal(Object.keys(BUILDING_DEFS).length, 10);
  assert.ok(TERRAIN_MODIFIERS.mountain.landSpeedMult < 1);
  assert.ok(TERRAIN_MODIFIERS.mountain.defenseBonus > 0);
  assert.ok(RIVER_CROSSING_MODIFIER.speedMult < 1 && RIVER_CROSSING_MODIFIER.attackMult < 1);

  const state = createInitialGameState('india', 'TerrainTest');
  const infantry = state.units.find((u) => u.owner === 'india' && u.type === 'infantry')!;
  const baseEta = estimateEdgeTravelSec('ind_up', 'ind_east', infantry, state.nations.india);
  // Amphibious Combat Vehicle research removes the river-crossing speed penalty
  state.nations.india.tech.unlocked.push('arm_amphibious');
  const amphibEta = estimateEdgeTravelSec('ind_up', 'ind_east', infantry, state.nations.india);
  assert.ok(amphibEta < baseEta, 'Amphibious tech should speed river/border crossings');
  assert.ok(PROVINCE_MAP.ind_ladakh.terrain === 'mountain');

  const attacker = { ...infantry, provinceId: 'ind_delhi', toProvinceId: null };
  const defender = { ...infantry, id: 'def_1', owner: 'pakistan' as const, provinceId: 'ind_ladakh' };
  const mtnDmg = computeAttackDamage(
    attacker,
    defender,
    state.nations.india,
    state.nations.pakistan,
    state.provinces.ind_ladakh,
    state
  );
  const plainsDef = { ...defender, provinceId: 'ind_up' };
  const plainsDmg = computeAttackDamage(
    attacker,
    plainsDef,
    state.nations.india,
    state.nations.pakistan,
    state.provinces.ind_up,
    state
  );
  assert.ok(mtnDmg < plainsDmg, 'Mountain defense multiplier reduces incoming damage');
});

test('Stage U4: AA reload saturation window, homogeneous HP pool, hospital healing, and Coalition Mutual Defense', () => {
  const state = createInitialGameState('india', 'CombatU4');
  state.phase = 'playing';
  state.peaceTimerSec = 0;
  for (const n of Object.values(state.nations)) n.aiTimer = 9999;

  // 1. AA reload cooldown enables saturation missile strikes
  assert.equal(AA_RELOAD_SEC, 6);
  state.provinces.pak_islamabad.buildings.antiair = 3;
  const samUnit = {
    ...state.units[0],
    id: 'pak_sam',
    owner: 'pakistan' as const,
    type: 'sam' as const,
    provinceId: 'pak_islamabad',
    toProvinceId: null,
    aaCooldownSec: 0,
  };
  state.units.push(samUnit);
  const chanceReady = getAntiAirInterceptChance(state, 'pak_islamabad', 'pakistan');
  samUnit.aaCooldownSec = AA_RELOAD_SEC;
  const chanceReloading = getAntiAirInterceptChance(state, 'pak_islamabad', 'pakistan');
  assert.ok(chanceReady > chanceReloading, 'Reloading AA unit must reduce intercept defense');

  // 2. Homogeneous province HP pool equalizes HP across same owner+type+province (Officers excluded)
  const baseInf = state.units.find((u) => u.owner === 'india' && u.type === 'infantry')!;
  const cloneA = { ...baseInf, id: 'pool_a', provinceId: 'ind_up', toProvinceId: null, hp: 50, maxHp: 100, size: 1 };
  const cloneB = { ...baseInf, id: 'pool_b', provinceId: 'ind_up', toProvinceId: null, hp: 70, maxHp: 100, size: 1 };
  state.units = [cloneA, cloneB];
  poolHomogeneousProvinceHp(state);
  assert.equal(cloneA.hp, 60);
  assert.equal(cloneB.hp, 60);

  // 3. Healing per day scales with Hospital level (+ Fort bonus) and gives 50% in coalition allied cities
  state.provinces.ind_delhi.buildings.hospital = 2;
  const delhiFortBonus =
    (state.provinces.ind_delhi.buildings.fort ?? 0) > 0 ? HEALING_RATES_PER_DAY.fortBonus : 0;
  const homeHeal = getProvinceHealingPerDay(state, state.provinces.ind_delhi, 'india', 'land');
  assert.equal(
    homeHeal,
    HEALING_RATES_PER_DAY.cityBase + 2 * HEALING_RATES_PER_DAY.hospitalPerLevel + delhiFortBonus
  );

  state.nations.india.diplomacy.nepal = 'coalition';
  state.nations.nepal.diplomacy.india = 'coalition';
  state.nations.india.relations.nepal = 40;
  state.nations.nepal.relations.india = 40;
  state.provinces.npl_kathmandu.buildings.hospital = 2;
  const nplFortBonus =
    (state.provinces.npl_kathmandu.buildings.fort ?? 0) > 0 ? HEALING_RATES_PER_DAY.fortBonus : 0;
  const alliedExpected =
    (HEALING_RATES_PER_DAY.cityBase + 2 * HEALING_RATES_PER_DAY.hospitalPerLevel + nplFortBonus) *
    HEALING_RATES_PER_DAY.coalitionAlliedShare;
  const alliedHeal = getProvinceHealingPerDay(state, state.provinces.npl_kathmandu, 'india', 'land');
  assert.equal(alliedHeal, alliedExpected);

  // 4. Coalition Mutual Defense: allies cannot attack each other, and attacking an ally causes all coalition partners to declare war
  const indAttacker = cloneA;
  state.units.push({ ...baseInf, id: 'npl_ally', owner: 'nepal', provinceId: 'npl_west', toProvinceId: null });
  indAttacker.provinceId = 'ind_up';
  const friendlyFire = issueAttackOrder(state, 'india', indAttacker.id, 'npl_west');
  assert.equal(friendlyFire.ok, false);

  // China attacks Nepal -> India (Nepal's coalition ally) must automatically enter 'war' with China
  state.nations.india.diplomacy.china = 'peace';
  state.nations.china.diplomacy.india = 'peace';
  state.nations.nepal.diplomacy.china = 'peace';
  state.nations.china.diplomacy.nepal = 'peace';
  const warRes = setDiplomacy(state, 'china', 'nepal', 'war');
  assert.equal(warRes.ok, true);
  assert.equal(areCoalitionAllies(state, 'india', 'nepal'), true);
  assert.equal(state.nations.india.diplomacy.china, 'war');
  assert.equal(state.nations.china.diplomacy.india, 'war');
});

test('Stage U5: Espionage missions expand Fog-of-War perception safely and enforce cap/coalition rules', () => {
  const state = createInitialGameState('india', 'SpyTest');
  state.phase = 'playing';
  for (const n of Object.values(state.nations)) n.aiTimer = 9999;
  state.nations.india.resources.money = 5000;

  assert.equal(computeVisibleProvinces(state, 'india').has('chn_beijing'), false);

  // Coalition allies cannot be spied on offensively
  state.nations.india.diplomacy.nepal = 'coalition';
  state.nations.nepal.diplomacy.india = 'coalition';
  assert.equal(deploySpyMission(state, 'india', 'npl_kathmandu', 'intelligence').ok, false);

  // Intelligence cell in Beijing reveals Beijing through Fog of War
  const intel = deploySpyMission(state, 'india', 'chn_beijing', 'intelligence');
  assert.equal(intel.ok, true);
  assert.ok(computeVisibleProvinces(state, 'india').has('chn_beijing'));

  const mem = createEmptyBotMemory();
  const view = buildView(state, 'india', mem);
  assert.equal(view.provinces.chn_beijing.isVisible, true);
  assert.equal((view as unknown as { state?: unknown }).state, undefined);

  assert.equal(recallSpyMission(state, 'india', intel.spyId!).ok, true);
  assert.equal(computeVisibleProvinces(state, 'india').has('chn_beijing'), false);
  assert.equal(MAX_SPIES_PER_NATION, 6);
});

test('Stage U6: 8 Strategic Focuses cover all doctrines/coasts and bots exercise all 6 stages cleanly', () => {
  assert.equal(ALL_STRATEGIC_FOCUSES.length, 8);
  assert.equal(Object.keys(STRATEGIC_FOCUS_DEFS).length, 8);

  const state = createInitialGameState('india', 'FocusU6', 4, {
    gameMode: 'spectator',
    seed: 9001,
  });

  // Landlocked countries never receive naval focuses
  const mem = createEmptyBotMemory();
  for (const landlocked of ['nepal', 'bhutan', 'afghanistan'] as const) {
    const viewL = buildView(state, landlocked, mem);
    const focus = selectStrategicFocus(viewL, state.nations[landlocked].botId);
    assert.ok(!['mixed_fleet', 'heavy_fleet', 'submarines'].includes(focus));
  }

  // All 6 lifecycle stages can be determined cleanly
  const view = buildView(state, 'india', mem);
  const stageOpen = determineAiStage(view, mem);
  assert.equal(stageOpen, 'open');

  // Verify day-5 high-econ view promotes beyond open
  const lateView = {
    ...view,
    day: 5,
    resources: { ...view.resources, money: 3000, supplies: 2500 },
  };
  const stageLate = determineAiStage(lateView, mem);
  assert.notEqual(stageLate, 'open');
});

test('Army commands: multi-hop waypoint chaining and stop order', () => {
  const state = createInitialGameState('india', 'CmdTest');
  const unit = state.units.find((u) => u.owner === 'india' && u.provinceId === 'ind_delhi' && !u.toProvinceId);
  assert.ok(unit, 'expected stationary Delhi unit');

  const wp1 = appendWaypointOrder(state, unit.id, 'ind_rajasthan', 'india');
  assert.equal(wp1.ok, true);
  assert.equal(unit.toProvinceId, 'ind_rajasthan');

  const wp2 = appendWaypointOrder(state, unit.id, 'ind_up', 'india');
  assert.equal(wp2.ok, true);
  assert.ok(unit.path.includes('ind_up'));

  const stop = stopUnitOrder(state, unit.id, 'india');
  assert.equal(stop.ok, true);
  assert.equal(unit.toProvinceId, null);
  assert.equal(unit.path.length, 0);
});

test('Coalition aid: allies dispatch armies to help attacked coalition members and preserve player control', () => {
  const state = createInitialGameState('india', 'CoalitionAid');
  state.phase = 'playing';
  state.peaceTimerSec = 0;
  for (const n of Object.values(state.nations)) n.aiTimer = 9999;

  // Ally India (player) with Nepal (AI)
  state.nations.india.diplomacy.nepal = 'coalition';
  state.nations.nepal.diplomacy.india = 'coalition';
  state.nations.india.relations.nepal = 85;
  state.nations.nepal.relations.india = 85;
  state.nations.india.diplomacy.china = 'peace';
  state.nations.china.diplomacy.india = 'peace';
  state.nations.nepal.diplomacy.china = 'peace';
  state.nations.china.diplomacy.nepal = 'peace';

  // Ensure Nepal has 2 spare healthy land units (so 1 can guard capital and 1 dispatches to reinforce India)
  const template = state.units.find((u) => u.owner === 'india' && u.type === 'infantry')!;
  state.units = [
    { ...template, id: 'ind_guard', owner: 'india', provinceId: 'ind_delhi', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
    { ...template, id: 'npl_cap_guard', owner: 'nepal', provinceId: 'npl_kathmandu', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
    { ...template, id: 'npl_relief', owner: 'nepal', provinceId: 'npl_west', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
    { ...template, id: 'chn_raider', owner: 'china', provinceId: 'ind_up', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
  ];
  state.provinces.ind_up.underAttackTimer = 4.0;

  // China declares war on India -> Nepal must declare war AND dispatch relief army to India
  const warRes = setDiplomacy(state, 'china', 'india', 'war');
  assert.equal(warRes.ok, true);
  assert.equal(state.nations.nepal.diplomacy.china, 'war');

  const nplReliefUnit = state.units.find((u) => u.id === 'npl_relief')!;
  assert.ok(nplReliefUnit.toProvinceId, 'Nepal relief unit must be dispatched immediately to help India');
  const finalDest =
    nplReliefUnit.path.length > 0 ? nplReliefUnit.path[nplReliefUnit.path.length - 1] : nplReliefUnit.toProvinceId;
  assert.equal(state.provinces[finalDest!].owner, 'india', 'Relief unit destination must be an Indian province');
  assert.ok(
    state.events.some((e) => e.text.includes('COALITION AID:') && e.text.includes('Nepal')),
    'COALITION AID event must be emitted'
  );

  // Human player's unit must never be auto-dispatched
  const playerAuto = dispatchImmediateCoalitionRelief(state, 'india', 'nepal', 'china');
  assert.equal(playerAuto.length, 0);

  // Verify AI hourly turn dispatches coalition partner forces to defend attacked ally (even if strategy would keep them idle)
  const state2 = createInitialGameState('pakistan', 'CoalitionAidAI');
  state2.phase = 'playing';
  state2.nations.nepal.diplomacy.india = 'coalition';
  state2.nations.india.diplomacy.nepal = 'coalition';
  state2.nations.nepal.diplomacy.china = 'war';
  state2.nations.china.diplomacy.nepal = 'war';
  state2.nations.india.diplomacy.china = 'war';
  state2.nations.china.diplomacy.india = 'war';
  state2.units = [
    { ...template, id: 'ind_def', owner: 'india', provinceId: 'ind_up', toProvinceId: null, path: [], hp: 90, maxHp: 95 },
    { ...template, id: 'chn_inv', owner: 'china', provinceId: 'ind_up', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
    { ...template, id: 'npl_h1', owner: 'nepal', provinceId: 'npl_kathmandu', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
    { ...template, id: 'npl_h2', owner: 'nepal', provinceId: 'npl_west', toProvinceId: null, path: [], hp: 95, maxHp: 95 },
  ];
  state2.provinces.ind_up.underAttackTimer = 4.0;
  const aiMoves = computeAiActions(state2, 'nepal', () => 0.5).filter((a) => a.kind === 'move');
  assert.ok(
    aiMoves.some((m) => m.targetProvinceId === 'ind_up'),
    'AI coalition ally must dispatch an army move to reinforce the attacked ally province'
  );
});

test('Opening 1-minute Team-Up Truce blocks all war, fighting, missiles, and captures while allowing diplomacy', () => {
  const state = createInitialGameState('india', 'TruceCmdr', 10);
  state.phase = 'playing';

  // Starts with 60s truce and zero active wars
  assert.equal(isTeamUpActive(state), true);
  assert.equal(getTeamUpRemainingSec(state), 60);
  for (const a of PLAYABLE_FACTIONS) {
    for (const b of PLAYABLE_FACTIONS) {
      assert.notEqual(state.nations[a].diplomacy[b], 'war', `Expected no initial war between ${a} and ${b}`);
    }
  }

  // Hostile actions are blocked during the truce
  const indUnit = state.units.find((u) => u.owner === 'india')!;
  assert.equal(setDiplomacy(state, 'india', 'pakistan', 'war').ok, false);
  assert.equal(issueAttackOrder(state, 'india', indUnit.id, 'pak_islamabad').ok, false);
  assert.equal(issueMoveOrder(state, indUnit.id, 'pak_islamabad', 'india').ok, false);
  state.provinces.ind_delhi.buildings.silo = 2;
  assert.equal(launchMissile(state, 'india', 'ind_delhi', 'pak_islamabad', 'conventional').ok, false);
  assert.equal(findBestCombatTarget(indUnit, state), null);
  assert.equal(isHostile(state, 'india', 'pakistan'), false);

  // Team-up diplomacy still works freely
  state.nations.india.relations.nepal = 50;
  state.nations.nepal.relations.india = 50;
  assert.equal(setDiplomacy(state, 'india', 'nepal', 'coalition').ok, true);

  // Countdown runs on real unpaused seconds even at 10x speed
  stepSimulation(state, 30, { stepCapSec: 30 });
  assert.equal(isTeamUpActive(state), true);
  assert.equal(getTeamUpRemainingSec(state), 30);

  // Completing the remaining 30 seconds ends the truce and unlocks war
  stepSimulation(state, 30, { stepCapSec: 30 });
  assert.equal(isTeamUpActive(state), false);
  assert.equal(getTeamUpRemainingSec(state), 0);
  assert.ok(state.events.some((e) => e.text.includes('Team-Up Truce ended')));
  assert.equal(setDiplomacy(state, 'india', 'pakistan', 'war').ok, true);
});

test('Island troop movement requires an Airport / Airfield (airbase) for airlift across water', () => {
  const state = createInitialGameState('sri_lanka', 'IslandCmdr');
  state.phase = 'playing';
  state.peaceTimerSec = 0;

  // Island detection matches real map landmasses
  for (const island of [
    'lka_colombo',
    'mdv_male',
    'ind_andaman',
    'twn_taipei',
    'jpn_tokyo',
    'jpn_fukuoka',
    'phl_manila',
    'phl_davao',
    'idn_medan',
    'idn_kalimantan',
    'brn_bsb',
  ]) {
    assert.equal(isIslandProvince(island), true, `Expected ${island} to be detected as an island`);
  }
  assert.equal(isIslandProvince('ind_delhi'), false);
  assert.equal(isIslandProvince('chn_beijing'), false);
  assert.equal(isIslandProvince('tha_bangkok'), false);

  // Island capital with airbase Lv.1 can airlift to another airfield capital (e.g., Malé or New Delhi)
  const lkaInf = state.units.find((u) => u.owner === 'sri_lanka' && u.type === 'infantry')!;
  const routeToMale = findRoute('lka_colombo', 'mdv_male', 'land', state);
  assert.ok(routeToMale && routeToMale.length === 1 && routeToMale[0] === 'mdv_male');
  assert.equal(isAirliftEdge('lka_colombo', 'mdv_male'), true);

  // Removing Colombo's airfield blocks leaving the island with a clear Airport/Airfield message
  state.provinces.lka_colombo.buildings.airbase = 0;
  assert.equal(findRoute('lka_colombo', 'mdv_male', 'land', state), null);
  const blocked = issueMoveOrder(state, lkaInf.id, 'mdv_male', 'sri_lanka');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.toLowerCase().includes('airfield'));

  // Non-capital island (Port Blair / ind_andaman) starts without an airfield -> blocked until built
  const baseInf = { ...lkaInf, id: 'andaman_inf', owner: 'india' as const, provinceId: 'ind_andaman', toProvinceId: null, path: [] };
  state.units.push(baseInf);
  assert.equal(issueMoveOrder(state, baseInf.id, 'tha_bangkok', 'india').ok, false);

  // Building an Airfield (airbase Lv.1) on Port Blair immediately unlocks airlift off the island
  state.provinces.ind_andaman.buildings.airbase = 1;
  const airliftOrder = issueMoveOrder(state, baseInf.id, 'tha_bangkok', 'india');
  assert.equal(airliftOrder.ok, true);
  assert.ok(airliftOrder.message.toLowerCase().includes('airlift'));
  assert.equal(baseInf.toProvinceId, 'tha_bangkok');
});
