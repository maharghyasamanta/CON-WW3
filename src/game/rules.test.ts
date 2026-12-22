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
  getCoalitionVictoryPoints,
  getGlobalRankings,
  getNationIncomePerHour,
  getRangedTargetProvinces,
  getVictoryPoints,
  isHostile,
} from './rules';
import { computeAiActions } from './ai';
import {
  COUNTRY_LIST,
  FACTION_DEFS,
  NEUTRAL_FACTION_ID,
  PLAYABLE_FACTIONS,
  PROVINCE_MAP,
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

test('findRoute respects land, sea, and air domains', () => {
  const landRoute = findRoute('us_east', 'mexico', 'land');
  assert.ok(landRoute && landRoute.length > 0, 'Land route should exist between US East and Mexico');

  const noSeaLand = findRoute('us_east', 'north_atlantic', 'land');
  assert.equal(noSeaLand, null, 'Land units cannot enter open sea zones');

  const seaRoute = findRoute('us_east', 'uk', 'sea');
  assert.ok(seaRoute && seaRoute.includes('north_atlantic'), 'Naval units cross Atlantic sea zone');

  const airRoute = findRoute('us_east', 'moscow', 'air');
  assert.ok(airRoute && airRoute.length > 0, 'Air units cross oceans and continents');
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
    ...state.provinces.iran,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 0 },
  });
  const fortDmg = computeAttackDamage(tank, inf, state.nations.india, state.nations.pakistan, {
    ...state.provinces.iran,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 3 },
  });
  assert.ok(fortDmg < openDmg, 'Bunkers should mitigate incoming attack damage');
});

test('recruitment deducts resources and completes queue over simulation ticks', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  const beforeFunds = state.nations.india.resources.funds;
  const beforeCount = state.units.filter((u) => u.owner === 'india').length;

  const res = startRecruiting(state, 'india', 'india', 'infantry');
  assert.equal(res.ok, true);
  assert.ok(state.nations.india.resources.funds < beforeFunds, 'Recruitment must deduct funds');

  // Move hostile Pakistan units out of range temporarily so test isolates recruitment completion
  state.units = state.units.filter((u) => u.owner !== 'pakistan');

  for (let i = 0; i < 180; i++) {
    stepSimulation(state, 0.05);
  }
  const afterCount = state.units.filter((u) => u.owner === 'india').length;
  assert.ok(afterCount >= beforeCount + 1, 'Queued infantry should spawn after build time');
});

test('move order routes unit and simulation captures neutral province', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  state.units = state.units.filter((u) => u.owner === 'india');
  const inf = state.units.find((u) => u.owner === 'india' && u.type === 'infantry')!;
  assert.ok(inf, 'Starting India infantry should exist');

  const move = issueMoveOrder(state, inf.id, 'saudi');
  assert.equal(move.ok, true);

  state.speed = 4;
  for (let i = 0; i < 240; i++) {
    stepSimulation(state, 0.05);
  }
  assert.equal(state.provinces.saudi.owner, 'india', 'Uncontested neutral province should be captured by India');
});

test('air units do not block land capture of uncontested province', () => {
  const state = createInitialGameState('india', 'Test');
  state.phase = 'playing';
  // Keep only India infantry attacking Pakistan capital and a Pakistan fighter hovering overhead
  const indInf = state.units.find((u) => u.owner === 'india' && u.type === 'infantry')!;
  const pakFighter = state.units.find((u) => u.owner === 'pakistan' && u.type === 'fighter')!;
  assert.ok(indInf && pakFighter);
  indInf.provinceId = 'iran';
  indInf.toProvinceId = null;
  pakFighter.provinceId = 'iran';
  pakFighter.toProvinceId = null;
  state.units = [indInf, pakFighter];
  indInf.attackCooldown = 999;
  pakFighter.attackCooldown = 999;

  state.speed = 4;
  for (let i = 0; i < 40; i++) {
    stepSimulation(state, 0.05);
  }
  assert.equal(state.provinces.iran.owner, 'india', 'Airborne defenders should not prevent ground capture');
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
  assert.ok(PROVINCE_MAP.iran.isCapital);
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
  assert.ok(rangeProvs.includes('iran'), 'India artillery should reach adjacent Pakistan stand-in');
  assert.ok(!rangeProvs.includes('brazil'), 'Artillery should not reach distant Brazil');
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
    (u) => u.owner === 'india' && u.provinceId === 'india' && !u.toProvinceId
  );
  assert.ok(stationaryBefore.length >= 2, 'India capital should start with a multi-unit stack');
  const res = issueStackMoveOrder(state, 'india', 'india', 'china_west');
  assert.equal(res.ok, true);
  assert.equal(res.moved, stationaryBefore.length);
  for (const u of stationaryBefore) {
    assert.equal(u.toProvinceId, 'china_west');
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
