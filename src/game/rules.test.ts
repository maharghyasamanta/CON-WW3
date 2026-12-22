import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVE_SCHEMA_VERSION,
  assignOfficer,
  createInitialGameState,
  issueMoveOrder,
  issueStackMoveOrder,
  launchMissile,
  migrateCampaignSave,
  recruitOfficer,
  setDiplomacy,
  startRecruiting,
  startResearch,
  stepSimulation,
} from './engine';
import {
  canAfford,
  computeAttackDamage,
  cosineSimilarity,
  evaluateGameOutcome,
  findBestCombatTarget,
  findRoute,
  formatDuration,
  getAntiAirInterceptChance,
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
import {
  awardOfficerXp,
  getOfficerBonusValue,
} from './officers';
import {
  BOT_STRATEGIES,
  BOT_STRATEGY_LIST,
  buildCountryPerception,
  computeAiActions,
  createEmptyBotMemory,
  getBotCampaignPlan,
} from './ai';
import {
  ARENA_LIST,
  COUNTRY_LIST,
  FACTION_DEFS,
  GEO_DATA,
  MAP_BOUNDS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_DEFS,
  PROVINCE_MAP,
  SECONDS_PER_GAME_HOUR,
  TOTAL_LAND_VP,
  VP_TARGET,
  getFactionDef,
  isPlayableFaction,
} from './mapData';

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

test('data-driven countries register all 10 required nations without legacy factions', () => {
  assert.equal(PLAYABLE_FACTIONS.length, 10);
  assert.equal(COUNTRY_LIST.length, 10);

  for (const cid of REQUIRED_COUNTRIES) {
    assert.ok(PLAYABLE_FACTIONS.includes(cid), `Missing country: ${cid}`);
    assert.equal(isPlayableFaction(cid), true);
    const def = getFactionDef(cid);
    assert.ok(def.name.length > 0 && def.shortName.length > 0 && def.color.startsWith('#'));
    assert.ok(def.flagStyle && def.flagStyle.bands.length > 0, `${cid} must define flagStyle`);
    assert.ok(PROVINCE_MAP[def.capitalId], `${cid} capital ${def.capitalId} must exist in PROVINCE_MAP`);
  }

  for (const legacy of ['usa', 'crimson', 'eurasia', 'pacific']) {
    assert.ok(!PLAYABLE_FACTIONS.includes(legacy), `Legacy faction ${legacy} should be removed`);
    assert.equal(FACTION_DEFS[legacy], undefined);
  }

  assert.equal(isPlayableFaction(NEUTRAL_FACTION_ID), false);
  assert.equal(getFactionDef('unknown_country').id, NEUTRAL_FACTION_ID);
});

test('createInitialGameState initializes all data-driven countries and falls back safely', () => {
  const state = createInitialGameState('india', 'Test');
  assert.equal(state.playerFaction, 'india');
  for (const cid of PLAYABLE_FACTIONS) {
    assert.ok(state.nations[cid], `Nation state missing for ${cid}`);
    assert.ok(state.units.some((u) => u.owner === cid), `${cid} should start with at least 1 unit`);
  }
  assert.equal(isHostile(state, 'india', 'pakistan'), true);

  const fallback = createInitialGameState('nonexistent', 'Fallback');
  assert.equal(fallback.playerFaction, 'india');
});

test('South Asia Natural Earth map defines 41 land provinces, 6 sea zones, and India-POV borders', () => {
  const landProvs = PROVINCE_DEFS.filter((p) => !p.isSea);
  const seaProvs = PROVINCE_DEFS.filter((p) => p.isSea);
  assert.equal(landProvs.length, 41);
  assert.equal(seaProvs.length, 6);
  assert.ok(GEO_DATA.countries.length === 10);

  for (const p of landProvs) {
    assert.ok(p.polygons && p.polygons.length > 0, `${p.id} must have Natural Earth polygons`);
    assert.ok(p.polygon.length >= 4, `${p.id} primary polygon ring must be closed`);
    for (const ring of p.polygons) {
      for (const [lat, lng] of ring) {
        assert.ok(
          lat >= MAP_BOUNDS.minLat - 0.5 &&
            lat <= MAP_BOUNDS.maxLat + 0.5 &&
            lng >= MAP_BOUNDS.minLng - 0.5 &&
            lng <= MAP_BOUNDS.maxLng + 0.5,
          `${p.id} vertex (${lat}, ${lng}) out of MAP_BOUNDS`
        );
      }
    }
  }

  // India point-of-view ownership for Ladakh, Jammu & Kashmir, and Northeast (Arunachal Pradesh)
  assert.equal(PROVINCE_MAP.ind_ladakh.initialOwner, 'india');
  assert.equal(PROVINCE_MAP.ind_jk.initialOwner, 'india');
  assert.equal(PROVINCE_MAP.ind_northeast.initialOwner, 'india');

  // Capitals exist, are marked isCapital, and are owned by their country
  for (const cid of PLAYABLE_FACTIONS) {
    const cap = PROVINCE_MAP[getFactionDef(cid).capitalId];
    assert.ok(cap, `${cid} capital missing`);
    assert.equal(cap.isCapital, true, `${cid} capital ${cap.id} must have isCapital: true`);
    assert.equal(cap.initialOwner, cid, `${cid} capital ${cap.id} must be owned by ${cid}`);
  }
});

test('province land and sea adjacency graphs are strictly symmetric', () => {
  for (const p of PROVINCE_DEFS) {
    for (const nId of p.neighbors) {
      const n = PROVINCE_MAP[nId];
      assert.ok(n, `${p.id} references unknown land neighbor ${nId}`);
      assert.notEqual(nId, p.id, `${p.id} has self-loop in neighbors`);
      assert.ok(
        n.neighbors.includes(p.id),
        `Asymmetric land edge: ${p.id} -> ${nId} missing reverse`
      );
    }
    for (const sId of p.seaNeighbors ?? []) {
      const s = PROVINCE_MAP[sId];
      assert.ok(s, `${p.id} references unknown sea neighbor ${sId}`);
      assert.notEqual(sId, p.id, `${p.id} has self-loop in seaNeighbors`);
      assert.ok(
        (s.seaNeighbors ?? []).includes(p.id),
        `Asymmetric sea edge: ${p.id} -> ${sId} missing reverse`
      );
    }
  }
});

test('VP_TARGET is calibrated to South Asia theater total VP', () => {
  const state = createInitialGameState('india', 'Test');
  assert.ok(TOTAL_LAND_VP > 200, `TOTAL_LAND_VP should be substantial (got ${TOTAL_LAND_VP})`);
  assert.ok(
    VP_TARGET >= TOTAL_LAND_VP * 0.45 && VP_TARGET <= TOTAL_LAND_VP * 0.65,
    `VP_TARGET (${VP_TARGET}) should be between 45% and 65% of TOTAL_LAND_VP (${TOTAL_LAND_VP})`
  );
  for (const cid of PLAYABLE_FACTIONS) {
    const startVp = getVictoryPoints(state, cid);
    assert.ok(
      startVp < VP_TARGET,
      `${cid} starting VP (${startVp}) must be strictly below VP_TARGET (${VP_TARGET})`
    );
  }
});

test('findRoute respects land, sea, and air domains', () => {
  const landRoute = findRoute('ind_delhi', 'bgd_dhaka', 'land');
  assert.ok(landRoute && landRoute.length > 0, 'Land route should exist between New Delhi and Dhaka');

  const noSeaLand = findRoute('ind_gujarat', 'sea_arabian', 'land');
  assert.equal(noSeaLand, null, 'Land units cannot enter open sea zones');

  const seaRoute = findRoute('ind_west', 'chn_east', 'sea');
  assert.ok(seaRoute && seaRoute.includes('sea_indian_south'), 'Naval units sail between Mumbai and Shanghai');

  const airRoute = findRoute('ind_delhi', 'mdv_male', 'air');
  assert.ok(airRoute && airRoute.length > 0, 'Air units cross oceans and mountains');
});

test('combat math applies rock-paper-scissors bonus and fortifications', () => {
  const state = createInitialGameState('india', 'Test');
  const sub = state.units.find((u) => u.type === 'submarine')!;
  const cruiser = state.units.find((u) => u.type === 'cruiser')!;
  assert.ok(sub && cruiser, 'Starting submarine and cruiser should exist');
  const subVsCruiser = computeAttackDamage(sub, cruiser, state.nations[sub.owner], state.nations[cruiser.owner], undefined);
  assert.ok(subVsCruiser > 30, `Submarine should deal heavy anti-surface damage (got ${subVsCruiser})`);

  const tank = state.units.find((u) => u.type === 'tank' && u.owner === 'india')!;
  const inf = state.units.find((u) => u.type === 'infantry' && u.owner === 'pakistan')!;
  const openDmg = computeAttackDamage(tank, inf, state.nations.india, state.nations.pakistan, {
    ...state.provinces.pak_islamabad,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 0, antiair: 0, silo: 0 },
  });
  const fortDmg = computeAttackDamage(tank, inf, state.nations.india, state.nations.pakistan, {
    ...state.provinces.pak_islamabad,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 3, antiair: 0, silo: 0 },
  });
  assert.ok(fortDmg < openDmg, 'Bunkers should mitigate incoming attack damage');
});

test('recruitment deducts resources and completes queue over simulation ticks', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  const beforeFunds = state.nations.india.resources.funds;
  const beforeCount = state.units.filter((u) => u.owner === 'india').length;

  const res = startRecruiting(state, 'india', 'ind_delhi', 'infantry');
  assert.equal(res.ok, true);
  assert.ok(state.nations.india.resources.funds < beforeFunds, 'Recruitment must deduct funds');

  // Remove hostile Pakistan units so test isolates recruitment completion
  state.units = state.units.filter((u) => u.owner !== 'pakistan');

  for (let i = 0; i < 180; i++) {
    stepSimulation(state, 0.05);
  }
  const afterCount = state.units.filter((u) => u.owner === 'india').length;
  assert.ok(afterCount >= beforeCount + 1, 'Queued infantry should spawn after build time');
});

test('move order routes unit and simulation captures uncontested province', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  state.units = state.units.filter((u) => u.owner === 'india');
  for (const n of Object.values(state.nations)) {
    n.aiTimer = 999;
  }
  const inf = state.units.find((u) => u.owner === 'india' && u.type === 'infantry' && u.provinceId === 'ind_delhi')!;
  assert.ok(inf, 'Starting India infantry in New Delhi should exist');

  const move = issueMoveOrder(state, inf.id, 'pak_islamabad');
  assert.equal(move.ok, true);

  state.speed = 4;
  for (let i = 0; i < 80; i++) {
    stepSimulation(state, 0.05);
  }
  assert.equal(state.provinces.pak_islamabad.owner, 'india', 'Uncontested enemy province should be captured by India');
});

test('air units do not block land capture of uncontested province', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  const indInf = state.units.find((u) => u.owner === 'india' && u.type === 'infantry')!;
  const pakFighter = state.units.find((u) => u.owner === 'pakistan' && u.type === 'fighter')!;
  assert.ok(indInf && pakFighter);
  indInf.provinceId = 'pak_islamabad';
  indInf.toProvinceId = null;
  pakFighter.provinceId = 'pak_islamabad';
  pakFighter.toProvinceId = null;
  state.units = [indInf, pakFighter];
  indInf.attackCooldown = 999;
  pakFighter.attackCooldown = 999;

  state.speed = 4;
  for (let i = 0; i < 40; i++) {
    stepSimulation(state, 0.05);
  }
  assert.equal(state.provinces.pak_islamabad.owner, 'india', 'Airborne defenders should not prevent ground capture');
});

test('victory outcome triggers at VP target', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  state.vpTarget = 10;
  const vp = getVictoryPoints(state, 'india');
  assert.ok(vp >= 10, `India starting VP should exceed test threshold (got ${vp})`);
  assert.equal(evaluateGameOutcome(state), 'victory');
});

test('research unlocks and boosts economy modifiers', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  const res = startResearch(state, 'india', 'defense_1');
  assert.equal(res.ok, true);
  state.speed = 4;
  for (let i = 0; i < 120; i++) {
    stepSimulation(state, 0.05);
  }
  assert.ok(state.nations.india.tech.unlocked.includes('defense_1'), 'Research should complete');
});

test('AI produces valid actions without throwing', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  const actions = computeAiActions(state, 'pakistan', () => 0.2);
  assert.ok(Array.isArray(actions));
  assert.equal(isHostile(state, 'india', 'pakistan'), true);
  assert.ok(canAfford(state.nations.pakistan.resources, { funds: 100 }));
  assert.ok(PROVINCE_MAP.pak_islamabad.isCapital);
});

test('cosineSimilarity computes exact normalized similarity', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0, 0], [1, 0, 0]) * 100), 100);
  assert.equal(Math.round(cosineSimilarity([1, 0], [0, 1]) * 100), 0);
});

test('artillery detects adjacent hostile units for ranged bombardment', () => {
  const state = createInitialGameState('india', 'Test');
  const arty = state.units.find((u) => u.owner === 'india' && u.type === 'artillery')!;
  assert.ok(arty, 'India starting artillery should exist');
  const rangeProvs = getRangedTargetProvinces(arty);
  assert.ok(rangeProvs.includes('pak_islamabad'), 'India artillery in New Delhi should reach adjacent Islamabad');
  assert.ok(!rangeProvs.includes('chn_beijing'), 'Artillery should not reach distant Beijing');
  const target = findBestCombatTarget(arty, state);
  assert.ok(target && target.owner === 'pakistan', 'Artillery should lock onto hostile Pakistan unit');
});

test('fighter gains strong air superiority bonus against bomber', () => {
  const state = createInitialGameState('india', 'Test');
  const fighter = state.units.find((u) => u.owner === 'india' && u.type === 'fighter')!;
  const inf = state.units.find((u) => u.owner === 'pakistan' && u.type === 'infantry')!;
  assert.ok(fighter && inf);
  const bomber = { ...inf, id: 'mock_bomber', type: 'bomber' as const };
  const dmgBomber = computeAttackDamage(fighter, bomber, state.nations.india, state.nations.pakistan, undefined);
  const dmgInf = computeAttackDamage(fighter, inf, state.nations.india, state.nations.pakistan, undefined);
  assert.ok(dmgBomber > dmgInf, `Fighter should deal more damage to bomber (${dmgBomber}) than infantry (${dmgInf})`);
});

test('stack move order dispatches all friendly stationary units in province', () => {
  const state = createInitialGameState('india', 'Test');
  const stationaryBefore = state.units.filter(
    (u) => u.owner === 'india' && u.provinceId === 'ind_delhi' && !u.toProvinceId
  );
  assert.ok(stationaryBefore.length >= 2, 'New Delhi capital should start with a multi-unit stack');
  const res = issueStackMoveOrder(state, 'ind_delhi', 'india', 'ind_up');
  assert.equal(res.ok, true);
  assert.equal(res.moved, stationaryBefore.length);
  for (const u of stationaryBefore) {
    assert.equal(u.toProvinceId, 'ind_up');
  }
});

test('global rankings, income rates, and coalition VP compute accurately', () => {
  const state = createInitialGameState('india', 'Test');
  const inc = getNationIncomePerHour(state, 'india');
  assert.ok(inc.funds > 0 && inc.supplies > 0 && inc.fuel > 0, 'India hourly income must be positive');

  const rankings = getGlobalRankings(state);
  assert.equal(rankings.length, PLAYABLE_FACTIONS.length);
  assert.ok(rankings[0].vp >= rankings[1].vp, 'Rankings must be sorted descending by VP');

  const soloVp = getVictoryPoints(state, 'india');
  state.nations.india.relations.china = 50;
  state.nations.china.relations.india = 50;
  const allyRes = setDiplomacy(state, 'india', 'china', 'coalition');
  assert.equal(allyRes.ok, true);
  const coalitionVp = getCoalitionVictoryPoints(state, 'india');
  assert.ok(coalitionVp > soloVp, 'Coalition VP must include allied nation VP');
});

test('Stage 4 time scale uses 150s per game hour and arena speeds 1x, 4x, 10x', () => {
  assert.equal(SECONDS_PER_GAME_HOUR, 150);
  assert.equal(SECONDS_PER_GAME_HOUR * 24, 3600);
  assert.deepEqual(
    ARENA_LIST.map((a) => a.speed),
    [1, 4, 10]
  );

  for (const speed of [0, 1, 4, 10] as const) {
    const s = createInitialGameState('india', 'SpeedTest', speed);
    s.phase = 'playing';
    assert.equal(s.speed, speed);
    stepSimulation(s, 0.05);
    assert.ok(Math.abs(s.simTimeSec - 0.05 * speed) < 1e-9, `Expected simTimeSec=${0.05 * speed}, got ${s.simTimeSec}`);
  }
});

test('game-hour tick credits exact resource income across multiple elapsed hours', () => {
  const state = createInitialGameState('india', 'HourTick');
  state.phase = 'playing';
  for (const n of Object.values(state.nations)) n.aiTimer = 9999;
  const hourly = getNationIncomePerHour(state, 'india');
  const startFunds = state.nations.india.resources.funds;

  state.speed = 1;
  for (let h = 1; h <= 3; h++) {
    state.simTimeSec = SECONDS_PER_GAME_HOUR * h - 0.01;
    stepSimulation(state, 0.05);
  }

  assert.equal(state.hour, 9, 'Clock should advance from 06:00 to 09:00');
  const gained = state.nations.india.resources.funds - startFunds;
  assert.ok(
    Math.abs(gained - hourly.funds * 3) < 0.01,
    `Expected 3 hours of funds (${(hourly.funds * 3).toFixed(2)}), got ${gained.toFixed(2)}`
  );
});

test('formatDuration formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatDuration(0), '0s');
  assert.equal(formatDuration(14.2), '15s');
  assert.equal(formatDuration(90), '1m 30s');
  assert.equal(formatDuration(120), '2m');
  assert.equal(formatDuration(3600), '1h');
  assert.equal(formatDuration(5400), '1h 30m');
});

test('Stage 5 perception hides distant enemy units, buildings, and production queues', () => {
  const state = createInitialGameState('india', 'FogTest');
  // Place a secret enemy unit far from Pakistan's borders and queue a building in Beijing
  state.provinces.chn_beijing.productionQueue.push({
    id: 'secret_q',
    kind: 'building',
    buildingType: 'industry',
    remainingSec: 50,
    totalSec: 50,
  });

  const pakView = buildCountryPerception(state, 'pakistan', createEmptyBotMemory());

  // Pakistan can see its own capital and direct border provinces
  assert.equal(pakView.provinces.pak_islamabad.isVisible, true);
  assert.equal(pakView.provinces.pak_islamabad.productionQueueLen, 0);
  assert.equal(pakView.provinces.ind_delhi.isVisible, true);

  // Pakistan CANNOT see distant inland/eastern provinces or their owners, buildings, queues, or units
  for (const hiddenId of ['ind_odisha', 'chn_beijing', 'chn_east', 'mmr_yangon', 'bgd_dhaka']) {
    assert.equal(pakView.provinces[hiddenId].isVisible, false, `${hiddenId} should be fogged`);
    assert.equal(pakView.provinces[hiddenId].owner, null);
    assert.equal(pakView.provinces[hiddenId].buildings, null);
    assert.equal(pakView.provinces[hiddenId].productionQueueLen, null);
  }

  for (const enemy of pakView.visibleEnemyUnits) {
    assert.ok(
      pakView.visibleProvinceIds.has(enemy.provinceId),
      `Leaked hidden enemy unit in ${enemy.provinceId}`
    );
  }
  assert.ok(
    !pakView.visibleEnemyUnits.some((u) => u.provinceId === 'ind_odisha' || u.provinceId === 'chn_beijing'),
    'Must not expose units stationed far beyond Pakistan sightlines'
  );
});

test('Stage 5 MAHARGHYA and KULDEEP bots produce distinct strategic decisions', () => {
  assert.ok(BOT_STRATEGIES.maharghya && BOT_STRATEGIES.kuldeep && BOT_STRATEGIES.standard);

  // KULDEEP starts with economy-first research (defense_1) and builds industry before military
  const kState = createInitialGameState('india', 'KuldeepTest');
  const kMem = createEmptyBotMemory();
  const kActs = computeAiActions(kState, 'china', () => 0.1, 'kuldeep', kMem);
  assert.ok(kActs.some((a) => a.kind === 'research' && a.techId === 'defense_1'));
  const kBuild = kActs.find((a) => a.kind === 'build');
  assert.equal(kBuild?.buildingType, 'industry', 'KULDEEP should prioritize industry ramp early');

  // MAHARGHYA adapts research when sighting memory in a fogged province shows hostile air power
  const mState = createInitialGameState('india', 'MaharghyaTest');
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
  assert.ok(
    mActs.some((a) => a.kind === 'research' && a.techId === 'air_1'),
    'MAHARGHYA should counter observed enemy air power with air_1'
  );
});

test('Stage 5 AI runs strictly once per game hour, not between hour ticks', () => {
  const state = createInitialGameState('india', 'HourlyAi');
  state.phase = 'playing';
  // Ensure nobody starts active research
  for (const n of Object.values(state.nations)) {
    n.tech.activeId = null;
  }

  // Step well inside hour 0 (no game hour boundary crossed)
  state.speed = 1;
  for (let i = 0; i < 100; i++) {
    stepSimulation(state, 0.05);
  }
  assert.equal(
    state.nations.pakistan.tech.activeId,
    null,
    'AI should not act before the first game hour elapses'
  );
  assert.equal(
    state.nations.china.tech.activeId,
    null,
    'AI should not act before the first game hour elapses'
  );

  // Now cross the first game-hour boundary
  state.simTimeSec = SECONDS_PER_GAME_HOUR - 0.01;
  stepSimulation(state, 0.05);
  assert.ok(
    state.nations.pakistan.tech.activeId !== null || state.nations.china.tech.activeId !== null,
    'AI nations should initiate actions when a game hour elapses'
  );
});

test('Stage 6 spectator mode runs AI for all countries and produces standings + winner', () => {
  const state = createInitialGameState('india', 'Spec', 4, {
    gameMode: 'spectator',
    botAssignments: {
      india: 'maharghya',
      pakistan: 'kuldeep',
      china: 'standard',
    },
  });
  assert.equal(state.gameMode, 'spectator');
  assert.equal(state.nations.india.botId, 'maharghya');
  assert.equal(state.nations.pakistan.botId, 'kuldeep');
  assert.equal(state.nations.china.botId, 'standard');

  state.phase = 'playing';
  // Ensure India AI acts in spectator mode when an hour ticks
  const indActs = computeAiActions(state, 'india', () => 0.1);
  assert.ok(indActs.length > 0, 'India should be AI-controlled in spectator mode');

  const standings = getSpectatorStandings(state);
  assert.equal(standings.length, PLAYABLE_FACTIONS.length);
  assert.ok(standings[0].vp >= standings[1].vp);

  state.vpTarget = 5;
  const winner = getSpectatorWinner(state);
  assert.equal(winner, standings[0].factionId);

  stepSimulation(state, 0.05);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.endSnapshot?.outcome, 'spectator_end');
  assert.equal(state.endSnapshot?.winnerFactionId, winner);
  assert.equal(state.endSnapshot?.spectatorStandings?.length, PLAYABLE_FACTIONS.length);
});

test('Stage 7 anti-air, missile silos, interception, morale, and nuclear diplomacy', () => {
  const state = createInitialGameState('india', 'MissileTest');
  state.phase = 'playing';

  // Anti-air increases intercept chance
  const baseChance = getAntiAirInterceptChance(state, 'pak_islamabad', 'pakistan');
  state.provinces.pak_islamabad.buildings.antiair = 2;
  const aaChance = getAntiAirInterceptChance(state, 'pak_islamabad', 'pakistan');
  assert.ok(aaChance > baseChance, 'Fixed AA site must raise intercept chance');

  // Set up India Lv.2 silo + resources + nuclear tech
  state.provinces.ind_delhi.buildings.silo = 2;
  state.nations.india.resources = { funds: 2000, supplies: 1000, fuel: 1000, manpower: 500, rare: 500 };
  state.nations.india.tech.unlocked.push('nuclear_1');

  // Interception test (rng = 0 always intercepts when chance > 0)
  const intercepted = launchMissile(state, 'india', 'ind_delhi', 'pak_islamabad', 'conventional', () => 0);
  assert.equal(intercepted.ok, true);
  assert.equal(intercepted.intercepted, true);

  // Direct nuclear impact test (rng = 0.99 bypasses AA)
  const relChinaBefore = state.nations.china.relations.india;
  const incBefore = getProvinceIncomePerHour(PROVINCE_MAP.pak_islamabad, state.provinces.pak_islamabad, state.nations.pakistan, state);
  const nuke = launchMissile(state, 'india', 'ind_delhi', 'pak_islamabad', 'nuclear', () => 0.99);
  assert.equal(nuke.ok, true);
  assert.equal(nuke.intercepted, false);
  assert.ok(state.provinces.pak_islamabad.hp < 100, 'Nuclear strike must lower province morale');
  assert.ok(state.nations.china.relations.india < relChinaBefore, 'Nuclear strike must incur global diplomatic penalty');
  assert.equal(state.nations.india.nukesLaunched, 1);

  const incAfter = getProvinceIncomePerHour(PROVINCE_MAP.pak_islamabad, state.provinces.pak_islamabad, state.nations.pakistan, state);
  assert.ok(incAfter.funds < incBefore.funds, 'Reduced morale must reduce province income');
});

test('Stage 8 special officers grant one bonus and level up cleanly', () => {
  const state = createInitialGameState('india', 'OfficerTest');
  state.nations.india.resources.funds = 1000;
  state.nations.india.resources.rare = 200;

  const rec = recruitOfficer(state, 'india', 'thunderhead', 'ind_delhi');
  assert.equal(rec.ok, true);
  const officer = state.officers.find((o) => o.id === 'thunderhead')!;
  assert.equal(officer.level, 1);

  const indTank = state.units.find((u) => u.owner === 'india' && u.type === 'tank' && u.provinceId === 'ind_delhi')!;
  const pakInf = state.units.find((u) => u.owner === 'pakistan' && u.type === 'infantry')!;
  const dmgNoOfficer = computeAttackDamage(indTank, pakInf, state.nations.india, state.nations.pakistan, state.provinces.pak_islamabad);
  const dmgWithOfficer = computeAttackDamage(indTank, pakInf, state.nations.india, state.nations.pakistan, state.provinces.pak_islamabad, state);
  assert.ok(dmgWithOfficer > dmgNoOfficer, 'Attack officer must boost damage from assigned sector');

  // Level up via XP
  const leveled = awardOfficerXp(officer, 120);
  assert.equal(leveled, true);
  assert.equal(officer.level, 2);
  assert.ok(getOfficerBonusValue(officer) > 0.1);

  // Reassign to another owned province
  const move = assignOfficer(state, 'india', 'thunderhead', 'ind_up');
  assert.equal(move.ok, true);
  assert.equal(officer.provinceId, 'ind_up');
});

test('Stage 9 migrateCampaignSave upgrades legacy v1 saves cleanly', () => {
  const base = createInitialGameState('india', 'Legacy');
  const legacyV1: Record<string, unknown> = {
    phase: 'playing',
    commanderName: 'OldCmdr',
    playerFaction: 'india',
    simTimeSec: 120,
    day: 2,
    hour: 10,
    speed: 2, // old 2x speed
    vpTarget: 230,
    provinces: Object.fromEntries(
      Object.entries(base.provinces).map(([id, p]) => [
        id,
        {
          id: p.id,
          owner: p.owner,
          hp: p.hp,
          maxHp: p.maxHp,
          buildings: {
            industry: p.buildings.industry,
            airbase: p.buildings.airbase,
            navalbase: p.buildings.navalbase,
            fort: p.buildings.fort,
          },
          captureProgress: 0,
          capturingBy: null,
          underAttackTimer: 0,
          productionQueue: [],
        },
      ])
    ),
    nations: Object.fromEntries(
      Object.entries(base.nations).map(([fid, n]) => [
        fid,
        {
          id: n.id,
          resources: n.resources,
          tech: n.tech,
          relations: n.relations,
          diplomacy: n.diplomacy,
          aiTimer: 0,
          unitsDestroyed: n.unitsDestroyed,
          unitsLost: n.unitsLost,
          provincesCaptured: n.provincesCaptured,
        },
      ])
    ),
    units: base.units,
  };

  const migrated = migrateCampaignSave(legacyV1);
  assert.ok(migrated);
  assert.equal(migrated.saveVersion, SAVE_SCHEMA_VERSION);
  assert.equal(migrated.gameMode, 'campaign');
  assert.equal(migrated.speed, 4, 'Legacy speed 2 should map cleanly to 4x');
  assert.deepEqual(migrated.officers, []);
  assert.equal(migrated.provinces.ind_delhi.buildings.antiair, 0);
  assert.equal(migrated.provinces.ind_delhi.buildings.silo, 0);
  assert.ok(migrated.nations.pakistan.botId);
});

test('all 10 playable countries initialize cleanly and single-province nations start with artillery', () => {
  for (const faction of PLAYABLE_FACTIONS) {
    const state = createInitialGameState(faction, `Cmdr_${faction}`);
    assert.equal(state.playerFaction, faction);
    assert.ok(state.selectedProvinceId, `${faction} must select a starting capital`);
    assert.equal(state.provinces[state.selectedProvinceId]?.owner, faction);
    assert.ok(
      state.units.some((u) => u.owner === faction),
      `${faction} must start with at least one unit`
    );
    const ownedCount = Object.values(state.provinces).filter((p) => p.owner === faction).length;
    if (ownedCount === 1) {
      assert.ok(
        state.units.some((u) => u.owner === faction && u.type === 'artillery'),
        `Single-province nation ${faction} should start with artillery for viable defense`
      );
    }
  }
});

test('all 16 bots from GAME-BOT-IIT-MADRAS plus standard doctrine are registered and execute safely', () => {
  assert.equal(BOT_STRATEGY_LIST.length, 16);
  const maharghyaBots = BOT_STRATEGY_LIST.filter((b) => b.sourceLabel.includes('MAHARGHYA'));
  const kuldeepBots = BOT_STRATEGY_LIST.filter((b) => b.sourceLabel.includes('KULDEEP'));
  assert.equal(maharghyaBots.length, 8);
  assert.equal(kuldeepBots.length, 7);

  for (const bot of BOT_STRATEGY_LIST) {
    assert.equal(BOT_STRATEGIES[bot.id], bot);
    const state = createInitialGameState('india', 'BotCheck', 4, {
      gameMode: 'spectator',
      botAssignments: { pakistan: bot.id },
    });
    const mem = createEmptyBotMemory();
    const actions = computeAiActions(state, 'pakistan', () => 0.1, bot.id, mem);
    assert.ok(Array.isArray(actions), `${bot.id} must return action array`);
    for (const a of actions) {
      assert.equal(a.factionId, 'pakistan');
      if (a.kind === 'move') {
        assert.ok(a.unitId && a.targetProvinceId);
      }
    }
  }
});

test('WW3-adapted bots execute distinct missile, officer, and diplomacy motives safely', () => {
  // 1. killer_bot (warmonger + nuclear_blitz) fires nuclear missile and escalates peace->war
  const kState = createInitialGameState('india', 'KillerWW3', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'killer_bot' },
  });
  kState.nations.india.resources = { funds: 1200, supplies: 500, fuel: 500, manpower: 300, rare: 300 };
  kState.nations.india.tech.unlocked.push('nuclear_1');
  kState.provinces.ind_delhi.buildings.silo = 2;
  kState.nations.india.diplomacy.bangladesh = 'peace';
  kState.nations.india.relations.bangladesh = -20;

  const kActs = computeAiActions(kState, 'india', () => 0.1, 'killer_bot', createEmptyBotMemory());
  assert.ok(
    kActs.some((a) => a.kind === 'missile' && a.missileKind === 'nuclear'),
    'killer_bot should launch nuclear strike when silo, tech, and funds are ready'
  );
  assert.ok(
    kActs.some((a) => a.kind === 'officer'),
    'killer_bot should recruit a spearhead officer when wealthy'
  );
  assert.ok(
    kActs.some((a) => a.kind === 'diplomacy' && a.diplomacyStatus === 'war'),
    'killer_bot should escalate hostile borders to war'
  );

  // 2. starter_cpp (pure rush baseline) never launches missiles, hires officers, or changes diplomacy
  const sState = createInitialGameState('india', 'CppWW3', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'starter_cpp' },
  });
  sState.nations.india.resources = { funds: 1200, supplies: 500, fuel: 500, manpower: 300, rare: 300 };
  sState.nations.india.tech.unlocked.push('nuclear_1');
  sState.provinces.ind_delhi.buildings.silo = 2;
  const sActs = computeAiActions(sState, 'india', () => 0.1, 'starter_cpp', createEmptyBotMemory());
  assert.ok(!sActs.some((a) => a.kind === 'missile' || a.kind === 'officer' || a.kind === 'diplomacy'));

  // 3. maharghya (adaptive vanguard) recruits officer when funded and emits conventional missile strike
  const mState = createInitialGameState('india', 'IgrisWW3', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'maharghya' },
  });
  mState.nations.india.resources = { funds: 1000, supplies: 500, fuel: 500, manpower: 300, rare: 200 };
  mState.provinces.ind_delhi.buildings.silo = 1;
  const mActs = computeAiActions(mState, 'india', () => 0.1, 'maharghya', createEmptyBotMemory());
  assert.ok(mActs.some((a) => a.kind === 'officer'));
  assert.ok(mActs.some((a) => a.kind === 'missile' && a.missileKind === 'conventional'));
});

test('all 16 bots have no artificial unit cap and keep recruiting beyond 45 units when funded', () => {
  for (const bot of BOT_STRATEGY_LIST) {
    const state = createInitialGameState('india', 'NoCapTest', 4, {
      gameMode: 'spectator',
      botAssignments: { india: bot.id },
    });
    state.nations.india.resources = {
      funds: 5000,
      supplies: 5000,
      fuel: 5000,
      manpower: 5000,
      rare: 2000,
    };
    const templateUnit = state.units.find((u) => u.owner === 'india')!;
    for (let i = 0; i < 45; i++) {
      state.units.push({
        ...templateUnit,
        id: `extra_${bot.id}_${i}`,
      });
    }
    const acts = computeAiActions(state, 'india', () => 0.1, bot.id, createEmptyBotMemory());
    assert.ok(
      acts.some((a) => a.kind === 'recruit'),
      `${bot.id} must still recruit when holding 45+ units and abundant resources`
    );
  }
});

test('bots have complete player-level decision access: parallel builds/recruits, tribute, and officer relocation', () => {
  const state = createInitialGameState('india', 'FullAccess', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'maharghya' },
  });
  state.nations.india.resources = {
    funds: 4000,
    supplies: 3000,
    fuel: 3000,
    manpower: 3000,
    rare: 1000,
  };
  state.nations.india.diplomacy.nepal = 'peace';
  state.nations.india.relations.nepal = 20;
  // Place logistics_arc on a low-VP island province so the bot should relocate her to high-VP capital/industry
  state.officers.push({
    id: 'logistics_arc',
    owner: 'india',
    provinceId: 'ind_andaman',
    level: 1,
    xp: 0,
  });

  const acts = computeAiActions(state, 'india', () => 0.1, 'maharghya', createEmptyBotMemory());
  const buildCount = acts.filter((a) => a.kind === 'build').length;
  const recruitCount = acts.filter((a) => a.kind === 'recruit').length;
  assert.ok(buildCount >= 2, `Expected parallel builds across provinces, got ${buildCount}`);
  assert.ok(recruitCount >= 2, `Expected parallel recruits across provinces, got ${recruitCount}`);
  assert.ok(acts.some((a) => a.kind === 'tribute'), 'Bot should be able to send diplomatic aid/tribute');
  assert.ok(
    acts.some((a) => a.kind === 'assign_officer' && a.officerId === 'logistics_arc'),
    'Bot should relocate logistics_arc to a higher-value economy hub'
  );
});

test('bot leaders flank weak border provinces, rally rear forces, pivot when stalled, and expose live campaign plans', () => {
  const state = createInitialGameState('india', 'LegendLeader', 4, {
    gameMode: 'spectator',
    botAssignments: { india: 'legend_3' },
  });

  // Mirror user screenshot scenario: war with Nepal where Kathmandu (capital) has x4 defenders
  // and Pokhara (npl_west) is unguarded, while India holds a rear unit in Kolkata (ind_east).
  for (const fid of PLAYABLE_FACTIONS) {
    if (fid !== 'india') {
      state.nations.india.diplomacy[fid] = fid === 'nepal' ? 'war' : 'peace';
      state.nations[fid].diplomacy.india = fid === 'nepal' ? 'war' : 'peace';
    }
  }
  state.units = state.units.filter((u) => u.owner !== 'nepal' && u.owner !== 'india');
  state.provinces.npl_kathmandu.buildings.fort = 2;
  const makeUnit = (
    id: string,
    owner: 'india' | 'nepal',
    provinceId: string,
    type: 'infantry' | 'tank'
  ) => {
    const prov = PROVINCE_MAP[provinceId];
    return {
      id,
      type,
      owner,
      provinceId,
      lat: prov.lat,
      lng: prov.lng,
      heading: 0,
      hp: type === 'tank' ? 140 : 100,
      maxHp: type === 'tank' ? 140 : 100,
      path: [],
      moveProgress: 0,
      fromProvinceId: null,
      toProvinceId: null,
      attackCooldown: 0,
      hitFlash: 0,
      vetRank: 0,
      kills: 0,
      targetUnitId: null,
      smokeTimer: 0,
    };
  };

  for (let i = 0; i < 4; i++) {
    state.units.push(makeUnit(`npl_def_${i}`, 'nepal', 'npl_kathmandu', 'infantry'));
  }
  // Place India spearhead tanks at Lucknow (ind_up) and an idle rear infantry at Kolkata (ind_east)
  state.units.push(
    makeUnit('ind_tank_1', 'india', 'ind_up', 'tank'),
    makeUnit('ind_tank_2', 'india', 'ind_up', 'tank'),
    makeUnit('ind_rear_inf', 'india', 'ind_east', 'infantry')
  );

  const firstActions = computeAiActions(state, 'india', () => 0.1, 'legend_3');
  const plan1 = getBotCampaignPlan(state, 'india');
  assert.ok(plan1, 'getBotCampaignPlan must expose India bot leader plan');
  assert.equal(
    plan1.targetProvinceId,
    'npl_west',
    `Bot should flank unguarded Pokhara (npl_west) instead of fortified Kathmandu, got ${plan1.targetProvinceId}`
  );
  assert.ok(
    firstActions.some(
      (a) =>
        a.kind === 'move' &&
        a.unitId === 'ind_rear_inf' &&
        (a.targetProvinceId === plan1.stagingProvinceId || a.targetProvinceId === plan1.targetProvinceId)
    ),
    'Idle rear unit in Kolkata (ind_east) should rally to the staging/target objective'
  );

  // Simulate 4 stalled hours with zero territorial gain -> bot should pivot strategy
  for (let h = 1; h <= 4; h++) {
    state.simTimeSec += SECONDS_PER_GAME_HOUR;
    computeAiActions(state, 'india', () => 0.1, 'legend_3');
  }
  const planAfterStall = getBotCampaignPlan(state, 'india');
  assert.ok(planAfterStall);
  assert.ok(
    planAfterStall.pivotCount >= 1,
    `Expected bot to pivot strategy after 4 stalled hours, got pivotCount=${planAfterStall.pivotCount}`
  );
  assert.notEqual(
    planAfterStall.targetProvinceId,
    'npl_west',
    'After stalling on npl_west, legend_3 should pivot to a different province objective'
  );

  // starter_cpp remains a pure non-pivoting rush baseline
  const cppMem = createEmptyBotMemory();
  for (let h = 0; h <= 5; h++) {
    state.simTimeSec += SECONDS_PER_GAME_HOUR;
    computeAiActions(state, 'india', () => 0.1, 'starter_cpp', cppMem);
  }
  assert.equal(cppMem.activePlan.pivotCount, 0, 'starter_cpp should not pivot strategies');
});





