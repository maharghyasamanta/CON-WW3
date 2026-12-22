import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNTRY_BOTS,
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  buildView,
  computeAiActions,
  createEmptyBotMemory,
  getBotCampaignPlan,
} from './ai';
import { awardOfficerXp, getOfficerBonusValue } from './officers';
import {
  SAVE_SCHEMA_VERSION,
  assignOfficer,
  buyMarketResource,
  createInitialGameState,
  issueMoveOrder,
  issueStackMoveOrder,
  launchMissile,
  migrateCampaignSave,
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
  toggleArmyBoost,
} from './engine';
import { runBotTournament, runHeadlessMatch } from './headless';
import {
  ARENA_LIST,
  COUNTRY_LIST,
  FACTION_DEFS,
  GEO_DATA,
  MAP_BOUNDS,
  MAX_RESEARCH_SLOTS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  RESOURCE_KEYS,
  SECONDS_PER_GAME_HOUR,
  TECH_BRANCHES,
  TECH_NODES,
  TOTAL_LAND_VP,
  VP_TARGET,
  createMulberry32,
  getFactionDef,
  isPlayableFaction,
} from './mapData';
import {
  canAfford,
  computeAttackDamage,
  cosineSimilarity,
  estimateRouteEtaSec,
  evaluateGameOutcome,
  findBestCombatTarget,
  findRoute,
  formatDuration,
  getAntiAirInterceptChance,
  getArmyCombatStats,
  getCoalitionVictoryPoints,
  getGlobalRankings,
  getNationIncomePerHour,
  getProvinceIncomePerHour,
  getRangedTargetProvinces,
  getSpectatorStandings,
  getSpectatorWinner,
  getVictoryPoints,
  isHostile,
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
];

test('Stage 1: 10 India-POV Natural Earth countries, rivers/lakes/landforms, and symmetric borders', () => {
  assert.equal(PLAYABLE_FACTIONS.length, 10);
  assert.equal(COUNTRY_LIST.length, 10);

  for (const cid of REQUIRED_COUNTRIES) {
    assert.ok(PLAYABLE_FACTIONS.includes(cid));
    assert.equal(isPlayableFaction(cid), true);
    const def = getFactionDef(cid);
    assert.ok(def.flagStyle && def.flagStyle.bands.length > 0);
    assert.ok(PROVINCE_MAP[def.capitalId]?.isCapital);
    assert.equal(PROVINCE_MAP[def.capitalId]?.initialOwner, cid);
  }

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
      assert.ok(PROVINCE_MAP[nId]?.neighbors.includes(p.id));
    }
    for (const sId of p.seaNeighbors ?? []) {
      assert.ok((PROVINCE_MAP[sId]?.seaNeighbors ?? []).includes(p.id));
    }
  }

  assert.ok(VP_TARGET >= TOTAL_LAND_VP * 0.4 && VP_TARGET <= TOTAL_LAND_VP * 0.7);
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

  // Second concurrent Day 1 slot succeeds
  assert.equal(startResearch(state, 'india', 'arm_mbt').ok, true);
  // Third slot rejected
  assert.equal(startResearch(state, 'india', 'nav_patrol').ok, false);

  // Complete both over simulation ticks
  state.speed = 10;
  for (let i = 0; i < 60; i++) {
    stepSimulation(state, 0.05);
  }
  assert.ok(state.nations.india.tech.unlocked.includes('inf_motorized'));
  assert.ok(state.nations.india.tech.unlocked.includes('arm_mbt'));
  assert.equal(state.nations.india.tech.activeSlots.length, 0);
});

test('Stage 4: Named armies, Split, Loadout, Boost, Route ETA, Rally Points, and Insurgency', () => {
  const state = createInitialGameState('india', 'ArmyTest');
  state.phase = 'playing';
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
