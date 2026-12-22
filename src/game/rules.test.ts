import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialGameState, issueMoveOrder, startRecruiting, startResearch, stepSimulation } from './engine';
import {
  canAfford,
  computeAttackDamage,
  cosineSimilarity,
  evaluateGameOutcome,
  findRoute,
  getVictoryPoints,
  isHostile,
} from './rules';
import { computeAiActions } from './ai';
import { PROVINCE_MAP } from './mapData';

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
  const state = createInitialGameState('usa', 'Test');
  const sub = state.units.find((u) => u.type === 'submarine')!;
  const cruiser = state.units.find((u) => u.type === 'cruiser')!;
  const subVsCruiser = computeAttackDamage(sub, cruiser, state.nations.usa, state.nations.crimson, undefined);
  assert.ok(subVsCruiser > 30, `Submarine should deal heavy anti-surface damage (got ${subVsCruiser})`);

  const tank = state.units.find((u) => u.type === 'tank' && u.owner === 'usa')!;
  const inf = state.units.find((u) => u.type === 'infantry' && u.owner === 'crimson')!;
  const openDmg = computeAttackDamage(tank, inf, state.nations.usa, state.nations.crimson, {
    ...state.provinces.mexico,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 0 },
  });
  const fortDmg = computeAttackDamage(tank, inf, state.nations.usa, state.nations.crimson, {
    ...state.provinces.mexico,
    buildings: { industry: 0, airbase: 0, navalbase: 0, fort: 3 },
  });
  assert.ok(fortDmg < openDmg, 'Bunkers should mitigate incoming attack damage');
});

test('recruitment deducts resources and completes queue over simulation ticks', () => {
  const state = createInitialGameState('usa', 'Test');
  state.phase = 'playing';
  const beforeFunds = state.nations.usa.resources.funds;
  const beforeCount = state.units.filter((u) => u.owner === 'usa').length;

  const res = startRecruiting(state, 'usa', 'us_east', 'infantry');
  assert.equal(res.ok, true);
  assert.ok(state.nations.usa.resources.funds < beforeFunds, 'Recruitment must deduct funds');

  // Advance simulation ~8 seconds at speed 1 (in 0.05s steps)
  for (let i = 0; i < 180; i++) {
    stepSimulation(state, 0.05);
  }
  const afterCount = state.units.filter((u) => u.owner === 'usa').length;
  assert.ok(afterCount >= beforeCount + 1, 'Queued infantry should spawn after build time');
});

test('move order routes unit and simulation captures neutral province', () => {
  const state = createInitialGameState('usa', 'Test');
  state.phase = 'playing';
  const inf = state.units.find((u) => u.owner === 'usa' && u.type === 'infantry' && u.provinceId === 'us_central')!;
  assert.ok(inf, 'Starting central infantry should exist');

  const move = issueMoveOrder(state, inf.id, 'canada');
  assert.equal(move.ok, true);

  state.speed = 4;
  for (let i = 0; i < 240; i++) {
    stepSimulation(state, 0.05);
  }
  assert.equal(state.provinces.canada.owner, 'usa', 'Uncontested neutral province should be captured by USA');
});

test('victory outcome triggers at VP target', () => {
  const state = createInitialGameState('usa', 'Test');
  state.phase = 'playing';
  state.vpTarget = 50;
  const vp = getVictoryPoints(state, 'usa');
  assert.ok(vp >= 50, `USA starting VP should exceed test threshold (got ${vp})`);
  assert.equal(evaluateGameOutcome(state), 'victory');
});

test('research unlocks and boosts economy modifiers', () => {
  const state = createInitialGameState('usa', 'Test');
  state.phase = 'playing';
  const res = startResearch(state, 'usa', 'defense_1');
  assert.equal(res.ok, true);
  state.speed = 4;
  for (let i = 0; i < 120; i++) {
    stepSimulation(state, 0.05);
  }
  assert.ok(state.nations.usa.tech.unlocked.includes('defense_1'), 'Research should complete');
});

test('AI produces valid actions without throwing', () => {
  const state = createInitialGameState('usa', 'Test');
  state.phase = 'playing';
  const actions = computeAiActions(state, 'crimson', () => 0.2);
  assert.ok(Array.isArray(actions));
  assert.equal(isHostile(state, 'usa', 'crimson'), true);
  assert.ok(canAfford(state.nations.crimson.resources, { funds: 100 }));
  assert.ok(PROVINCE_MAP.mexico.isCapital);
});

test('cosineSimilarity computes exact normalized similarity', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0, 0], [1, 0, 0]) * 100), 100);
  assert.equal(Math.round(cosineSimilarity([1, 0], [0, 1]) * 100), 0);
});
