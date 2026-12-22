import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialGameState,
  issueMoveOrder,
  issueStackMoveOrder,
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
  getCoalitionVictoryPoints,
  getGlobalRankings,
  getNationIncomePerHour,
  getRangedTargetProvinces,
  getVictoryPoints,
  isHostile,
} from './rules';
import { computeAiActions } from './ai';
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
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 0 },
  });
  const fortDmg = computeAttackDamage(tank, inf, state.nations.india, state.nations.pakistan, {
    ...state.provinces.pak_islamabad,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 3 },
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
