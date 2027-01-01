// Farm mode QA: shared/farm.js pure logic + server/farm.js room mechanics with a fake clock.
// Tests marked (BUG: ...) assert the INTENDED behavior and are expected to fail until the
// corresponding game-code bug is fixed — they document findings, they are not flaky by accident.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// server/farm.js cannot start at all without two compat shims (both are filed bugs, proven by
// dedicated tests at the bottom of this file):
//
// BUG F1 (fatal): server/farm.js:48 passes a shorthand `closed` to createParty but never defines
//   `closed`, so createFarm() throws ReferenceError on every call. A bare identifier falls through
//   to the global scope, so this global shim unblocks construction. Game source stays untouched.
//
// BUG F2 (fatal): party's `members` is a Map (server/party.js:23) but farm.js uses array methods
//   on it (members.map/find at :61/:72/:282 and for-of at :319) -> TypeError at start(). The load
//   hook below applies the obvious minimal fix ([...members.values()]) IN MEMORY ONLY so the rest
//   of the room mechanics can be exercised. repo: server/relay.js:57,234 has the same bug.
globalThis.closed = () => {};

const farmUrl = new URL('../server/farm.js', import.meta.url);
const farmSrc = readFileSync(farmUrl, 'utf8');
const farmPatched = farmSrc
  .replaceAll('members.map(', '[...members.values()].map(')
  .replaceAll('members.find(', '[...members.values()].find(')
  .replaceAll('for (const player of members)', 'for (const player of members.values())');
assert.ok(farmPatched.includes('[...members.values()].map('), 'members.map patch applied');
assert.ok(farmPatched.includes('[...members.values()].find('), 'members.find patch applied');
assert.ok(farmPatched.includes('for (const player of members.values())'), 'members for-of patch applied');

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url === farmUrl.href) return { ...result, source: farmPatched, shortCircuit: true };
    return result;
  },
});

const { createFarm } = await import('../server/farm.js');
const { openStore } = await import('../server/store.js');
import {
  createInitialGrid, emptyTile, isReady, calculateQuality, calculateScore, growCrop,
  plantCrop, waterCrop, harvestCrop, harvestAllCrops, tileIndex, tileSeat, localTileIndex, ownsTile,
} from '../shared/farm.js';
import {
  COUNTDOWN_MS, FARM_ACTION_COOLDOWN_MS, FARM_CROPS, FARM_DAY_MS, FARM_FESTIVAL_MS,
  FARM_GROWING_MS, FARM_GRID_TILES, FARM_HARVEST_MS, FARM_MAX_PLAYERS, FARM_MORNING_MS,
  FARM_QUALITY, FARM_SEASON_DAYS, FARM_SEASON_SCORE_MULT, FARM_SHORT_SEASON_DAYS,
  FARM_TICK_MS, FARM_WATER_BOOST, FARM_WATER_COOLDOWN_MS, FARM_YEAR_SEASONS,
} from '../shared/config.js';

const T0 = 1_000_000; // fake clock origin; all times below are relative to game start (t=0)

// --- Part A: shared/farm.js pure functions ---

test('createInitialGrid: 400 empty tiles (4 players x 100)', () => {
  const grid = createInitialGrid();
  assert.equal(grid.length, FARM_MAX_PLAYERS * FARM_GRID_TILES);
  assert.ok(grid.every((t) => t.crop === null && t.stage === 0 && !t.watered && !t.harvested));
});

test('isReady: true only for an unharvested crop at stage >= 5', () => {
  assert.equal(isReady({ crop: 'parsnip', stage: 5, harvested: false }), true);
  assert.equal(isReady({ crop: 'parsnip', stage: 5.5, harvested: false }), true);
  assert.equal(isReady({ crop: 'parsnip', stage: 4.999, harvested: false }), false);
  assert.ok(!isReady({ crop: null, stage: 5, harvested: false }), 'empty tile not ready');
  assert.ok(!isReady({ crop: 'parsnip', stage: 5, harvested: true }), 'already harvested not ready');
});

test('calculateQuality: waterRatio thresholds normal <40%, silver 40-69%, gold 70-89%, star >=90%', () => {
  const cases = [
    [0, 100, 'normal'], [39, 100, 'normal'], [40, 100, 'silver'], [69, 100, 'silver'],
    [70, 100, 'gold'], [89, 100, 'gold'], [90, 100, 'star'], [100, 100, 'star'],
  ];
  for (const [wateredTicks, totalGrowthTicks, want] of cases) {
    assert.equal(calculateQuality({ wateredTicks, totalGrowthTicks }), want, `${wateredTicks}/${totalGrowthTicks}`);
  }
});

test('calculateQuality: totalGrowthTicks 0 is division-by-zero safe and returns normal', () => {
  assert.equal(calculateQuality({ wateredTicks: 0, totalGrowthTicks: 0 }), 'normal');
  assert.equal(calculateQuality({ wateredTicks: 5, totalGrowthTicks: 0 }), 'normal');
});

test('calculateScore: baseScore x qualityMult x seasonMult, rounded; unknown crop scores 0', () => {
  assert.equal(calculateScore('parsnip', 'normal', 'spring'), 7); // 7 * 1.0 * 1.0
  assert.equal(calculateScore('melon', 'gold', 'fall'), 88); // 49 * 1.5 * 1.2 = 88.2
  assert.equal(calculateScore('winter_root', 'star', 'winter'), 98); // 49 * 2.0 * 1.0
  assert.equal(calculateScore('tomato', 'silver', 'summer'), Math.round(21 * FARM_QUALITY.silver * FARM_SEASON_SCORE_MULT.summer)); // 29
  assert.equal(calculateScore('dragonfruit', 'star', 'spring'), 0);
});

test('tileIndex/tileSeat/localTileIndex/ownsTile: seat * FARM_GRID_TILES + local index', () => {
  assert.equal(tileIndex(2, 37), 2 * FARM_GRID_TILES + 37);
  assert.equal(tileIndex(0, 0), 0);
  assert.equal(tileIndex(3, 99), 399);
  assert.equal(tileSeat(0), 0);
  assert.equal(tileSeat(FARM_GRID_TILES - 1), 0);
  assert.equal(tileSeat(FARM_GRID_TILES), 1);
  assert.equal(tileSeat(342), 3);
  assert.equal(localTileIndex(342), 42);
  assert.equal(ownsTile(342, 3), true);
  assert.equal(ownsTile(342, 2), false);
});

test('growCrop: stage grows by basePerTick * in-season mult, ticks counted, watered flag consumed', () => {
  const tile = emptyTile();
  tile.crop = 'parsnip';
  growCrop(tile, FARM_CROPS.parsnip, 'spring', () => 12345);
  // parsnip: 1 day -> totalTicks 70, base 5/70; spring is in-season -> x1.2; unwatered -> x1.0
  assert.ok(Math.abs(tile.stage - (5 / 70) * 1.2) < 1e-12, `stage ${tile.stage}`);
  assert.equal(tile.totalGrowthTicks, 1);
  assert.equal(tile.watered, false);
  assert.equal(tile.wateredTicks, 0);
  assert.equal(tile.readyAt, 0);
});

test('growCrop: watered crop grows exactly FARM_WATER_BOOST x faster and wateredTicks counts it', () => {
  const wet = emptyTile(); wet.crop = 'parsnip'; waterCrop(wet);
  const dry = emptyTile(); dry.crop = 'parsnip';
  growCrop(wet, FARM_CROPS.parsnip, 'spring', () => 1);
  growCrop(dry, FARM_CROPS.parsnip, 'spring', () => 1);
  assert.equal(wet.stage, FARM_WATER_BOOST * dry.stage);
  assert.equal(wet.wateredTicks, 1);
  assert.equal(wet.watered, false, 'watered flag must reset after the growth tick');
  assert.equal(dry.wateredTicks, 0);
});

test('growCrop: off-season crops grow at 0.8x vs 1.2x in-season', () => {
  const inSeason = emptyTile(); inSeason.crop = 'parsnip';
  const offSeason = emptyTile(); offSeason.crop = 'parsnip';
  growCrop(inSeason, FARM_CROPS.parsnip, 'spring', () => 1);
  growCrop(offSeason, FARM_CROPS.parsnip, 'winter', () => 1);
  assert.ok(Math.abs(offSeason.stage / inSeason.stage - 0.8 / 1.2) < 1e-12);
});

test('growCrop: stage caps at 5 and records readyAt from nowFn', () => {
  const tile = emptyTile();
  tile.crop = 'parsnip';
  tile.stage = 4.95; // one in-season tick adds ~0.086 -> would overshoot 5 without the cap
  growCrop(tile, FARM_CROPS.parsnip, 'spring', () => 777);
  assert.equal(tile.stage, 5);
  assert.equal(tile.readyAt, 777);
  // once ready, further ticks do not push stage past 5
  growCrop(tile, FARM_CROPS.parsnip, 'spring', () => 888);
  assert.equal(tile.stage, 5);
});

test('growCrop: empty tile is a no-op', () => {
  const tile = emptyTile();
  growCrop(tile, FARM_CROPS.parsnip, 'spring', () => 1);
  assert.equal(tile.stage, 0);
  assert.equal(tile.totalGrowthTicks, 0);
});

test('plantCrop: sets the tile, refuses occupied tiles, unknown crops and out-of-range indexes', () => {
  const grid = createInitialGrid();
  assert.equal(plantCrop(grid, 137, 'potato', 3), true);
  assert.equal(grid[137].crop, 'potato');
  assert.equal(grid[137].stage, 0);
  assert.equal(grid[137].plantedDay, 3);
  assert.equal(grid[137].harvested, false);
  assert.equal(plantCrop(grid, 137, 'potato', 4), false, 'occupied');
  assert.equal(plantCrop(grid, 1, 'dragonfruit', 1), false, 'unknown crop');
  assert.equal(plantCrop(grid, grid.length, 'parsnip', 1), false, 'out of range');
  assert.equal(plantCrop(grid, -1, 'parsnip', 1), false, 'negative index');
});

test('waterCrop: waters a growing crop, refuses ready crops and empty tiles', () => {
  const growing = emptyTile(); growing.crop = 'parsnip'; growing.stage = 2;
  assert.equal(waterCrop(growing), true);
  assert.equal(growing.watered, true);
  const ready = emptyTile(); ready.crop = 'parsnip'; ready.stage = 5;
  assert.equal(waterCrop(ready), false);
  const empty = emptyTile();
  assert.equal(waterCrop(empty), false);
});

test('harvestCrop: ready crop returns quality+score and resets the tile; unready returns null', () => {
  const grid = createInitialGrid();
  plantCrop(grid, 0, 'parsnip', 1);
  const tile = grid[0];
  tile.stage = 5;
  tile.wateredTicks = 90;
  tile.totalGrowthTicks = 100; // ratio 0.9 -> star
  tile.readyAt = 5;
  assert.deepEqual(harvestCrop(tile, 'parsnip', 'spring'), {
    crop: 'parsnip', quality: 'star', score: 14, readyAt: 5, // 7 * 2.0 * 1.0
  });
  assert.equal(tile.crop, null);
  assert.equal(tile.stage, 0);
  assert.equal(tile.harvested, true);

  const young = emptyTile(); young.crop = 'parsnip'; young.stage = 4;
  assert.equal(harvestCrop(young, 'parsnip', 'spring'), null);
});

test('harvestAllCrops: harvests only ready crops inside the seat quadrant', () => {
  const grid = createInitialGrid();
  plantCrop(grid, 0, 'parsnip', 1); grid[0].stage = 5; // seat 0, ready
  plantCrop(grid, 1, 'parsnip', 1); grid[1].stage = 2; // seat 0, not ready
  plantCrop(grid, 100, 'potato', 1); grid[100].stage = 5; // seat 1, ready
  const results = harvestAllCrops(grid, 0, 'spring');
  assert.equal(results.length, 1);
  assert.equal(results[0].index, 0);
  assert.equal(grid[1].crop, 'parsnip', 'unready crop untouched');
  assert.equal(grid[100].crop, 'potato', 'other quadrant untouched');
});

// --- Part B: server/farm.js with fake clock and timers ---

function world(n, { shortYear = true } = {}) {
  let time = T0;
  let timerId = 0;
  const timers = new Map();
  const store = openStore(':memory:');
  const w = {
    store, timers, log: [], exits: [], errors: [], closed: 0,
    ids: Array.from({ length: n }, () => store.createPlayer(T0).playerId),
    get time() { return time; },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        timers.delete(next[0]);
        time = Math.max(time, next[1].at);
        next[1].fn();
      }
      time = end;
    },
    got: (i, t) => w.log.filter((e) => e.id === w.ids[i] && (!t || e.msg.t === t)).map((e) => e.msg),
    last: (i, t = 'farm.state') => w.got(i, t).at(-1),
    say: (i, t, rest = {}) => w.room.message(w.ids[i], { t, ...rest }),
    act: (i, t, rest = {}) => w.say(i, t, { round: w.state.round, ...rest }),
    get state() { return w.log.findLast((e) => e.msg.t === 'farm.state').msg; },
    get phase() { return w.state.phase; },
    player: (i) => w.last(i).players[i],
  };
  w.room = createFarm({
    store,
    now: () => time,
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: time + ms }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    randomBytes: (k) => Buffer.from(Array.from({ length: k }, () => Math.floor(Math.random() * 256))),
    send(id, msg) { w.log.push({ id, msg: structuredClone(msg), at: time }); },
    onExit: (id) => w.exits.push(id),
    onClose: () => w.closed++,
    onError: (e) => w.errors.push(e.message),
  }, { players: w.ids.map((id) => ({ id, since: T0 - 1000 })), shortYear });
  return w;
}

// Matched game past the 3s countdown: phase morning, day 1, spring, year 1, t=0.
function playing(n, opts) {
  const w = world(n, opts);
  w.advance(COUNTDOWN_MS);
  assert.equal(w.phase, 'morning');
  assert.equal(w.state.day, 1);
  return w;
}

const deltaTiles = (w, i = 0) => w.got(i, 'farm.delta').flatMap((m) => m.tiles);
const tilesFor = (w, idx, i = 0) => deltaTiles(w, i).filter((t) => t.index === idx);
const waterDeltas = (w, idx) => tilesFor(w, idx).filter((t) => t.watered === true);
// Delta tiles broadcast since the log marker `from`, counted once (messages are logged per recipient).
const deltaTilesSince = (w, from) =>
  w.log.slice(from).filter((e) => e.id === w.ids[0] && e.msg.t === 'farm.delta').flatMap((e) => e.msg.tiles);
// Advance the fake clock to game time `ms` (game time 0 = first morning; the game starts
// COUNTDOWN_MS after the fake clock origin).
const toTime = (w, ms) => w.advance(ms + COUNTDOWN_MS - (w.time - T0));

// Runs fn synchronously and asserts it produced no farm.delta broadcast.
function expectNoDelta(w, fn) {
  const from = w.log.length;
  fn();
  assert.deepEqual(w.log.slice(from).filter((e) => e.msg.t === 'farm.delta'), [], 'expected no delta');
}

test('initial state: morning day 1 spring year 1, 400 empty tiles, seats assigned, day window 70s', () => {
  const w = playing(3);
  const s = w.state;
  assert.deepEqual([s.phase, s.day, s.season, s.year], ['morning', 1, 'spring', 1]);
  assert.equal(s.phaseEndsAt - s.phaseStartsAt, FARM_MORNING_MS);
  assert.equal(s.endsAt - s.startsAt, FARM_DAY_MS);
  assert.equal(s.grid.length, 400);
  assert.ok(s.grid.every((t) => t.crop === null));
  assert.deepEqual(s.players.map((p) => p.seat), [0, 1, 2]);
  assert.ok(s.players.every((p) => p.score === 0 && p.cropsPlanted === 0 && p.cropsHarvested === 0));
  assert.equal(typeof s.round, 'string');
  assert.ok(s.round.length > 0);
  assert.equal(w.last(1).round, s.round, 'round id stable across players');
  assert.deepEqual(w.errors, []);
});

test('messages from a stale round are ignored', () => {
  const w = playing(2);
  const from = w.log.length;
  w.say(0, 'farm.plant', { round: 'stale-round-id', tile: 0, crop: 'parsnip' });
  assert.deepEqual(w.log.slice(from).filter((e) => e.msg.t === 'farm.delta'), []);
  assert.equal(w.state.grid[0].crop, null);
});

// --- Plant ---

test('plant: morning phase, own empty tile, valid in-season crop -> tile sown and counter bumped', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 5, crop: 'parsnip' });
  const d = tilesFor(w, 5).at(-1);
  assert.equal(d.crop, 'parsnip');
  assert.equal(d.stage, 0);
  assert.equal(d.watered, false);
  w.advance(FARM_MORNING_MS); // phase transition broadcasts players
  assert.equal(w.player(0).cropsPlanted, 1);
});

test('plant: tile ownership is seat * FARM_GRID_TILES + local index', () => {
  const w = playing(2);
  // seat 1 owns tiles 100..199: both bounds plantable for seat 1, rejected for seat 0
  w.act(1, 'farm.plant', { tile: 199, crop: 'parsnip' });
  assert.equal(tilesFor(w, 199).at(-1).crop, 'parsnip');
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 199, crop: 'parsnip' }));
  expectNoDelta(w, () => w.act(1, 'farm.plant', { tile: 200, crop: 'parsnip' }));
  w.act(0, 'farm.plant', { tile: 99, crop: 'parsnip' }); // seat 0 upper bound
  assert.equal(tilesFor(w, 99).at(-1).crop, 'parsnip');
});

test('plant: rejected outside the morning phase', () => {
  const w = playing(2);
  w.advance(FARM_MORNING_MS); // growing
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' }));
  w.advance(FARM_GROWING_MS); // harvest
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' }));
  assert.equal(w.state.grid[0].crop, null);
});

test('plant: rejected for out-of-range tiles', () => {
  const w = playing(2);
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 400, crop: 'parsnip' }));
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: -1, crop: 'parsnip' }));
  assert.equal(w.state.grid[0].crop, null);
});

test('plant: rejected for another player\'s tile', () => {
  const w = playing(2);
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 100, crop: 'parsnip' }));
  assert.equal(w.state.grid[100].crop, null);
});

test('plant: rejected when the tile is already occupied', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_ACTION_COOLDOWN_MS + 100);
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 0, crop: 'potato' }));
  const planted = tilesFor(w, 0).filter((t) => t.crop === 'parsnip');
  assert.equal(planted.length, 1, 'only the first plant broadcast');
});

test('plant: rejected for an unknown crop key', () => {
  const w = playing(2);
  expectNoDelta(w, () => w.room.message(w.ids[0], { t: 'farm.plant', round: w.state.round, tile: 0, crop: 'dragonfruit' }));
  assert.equal(w.state.grid[0].crop, null);
});

test('plant: rejected for a crop that does not belong to the current season', () => {
  const w = playing(2);
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 0, crop: 'tomato' })); // summer crop in spring
  assert.equal(w.state.grid[0].crop, null);
});

test('plant: per-player action rate limit blocks a second action within 500ms', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  expectNoDelta(w, () => w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' })); // 0ms later
  w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  assert.equal(tilesFor(w, 1).at(-1).crop, 'parsnip');
});

// --- Water ---

test('water: growing phase, own planted tile -> watered flag set', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_MORNING_MS); // t=20s, growing starts
  w.act(0, 'farm.water', { tile: 0 });
  const d = waterDeltas(w, 0).at(-1);
  assert.ok(d, 'expected a watered delta');
  assert.equal(d.index, 0);
});

test('water: rejected outside the growing phase', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 0 })); // still morning
  w.advance(FARM_MORNING_MS);
  w.act(0, 'farm.water', { tile: 0 }); // ok once
  w.advance(FARM_WATER_COOLDOWN_MS + FARM_ACTION_COOLDOWN_MS);
  w.advance(FARM_GROWING_MS); // harvest phase at t=50
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 0 }));
});

test('water: rejected on an empty tile', () => {
  const w = playing(2);
  w.advance(FARM_MORNING_MS);
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 50 }));
});

test('water: rejected on another player\'s tile', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  w.act(1, 'farm.plant', { tile: 100, crop: 'parsnip' });
  w.advance(FARM_MORNING_MS);
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 100 }));
});

test('water: per-tile cooldown - same tile blocked for 5s, other tiles still waterable', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  w.advance(FARM_MORNING_MS - (FARM_ACTION_COOLDOWN_MS + 1)); // t=20s exactly, growing begins
  w.act(0, 'farm.water', { tile: 0 }); // t=20 ok
  assert.equal(waterDeltas(w, 0).length, 1);
  w.advance(FARM_ACTION_COOLDOWN_MS + 1); // t=20.5
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 0 })); // 0.5s < 5s cooldown
  w.act(0, 'farm.water', { tile: 1 }); // t=20.5, different tile -> allowed
  assert.equal(waterDeltas(w, 1).length, 1);
  w.advance(4_000); // t=24.5, still < 5s since tile 0 watered
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 0 }));
  w.advance(FARM_WATER_COOLDOWN_MS - 3_500 + 1); // t >= 25.0 since lastWateredAt
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(waterDeltas(w, 0).length, 2, 're-watered after cooldown');
});

test('water: consumed by the next growth tick - watered resets, wateredTicks counts up', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_MORNING_MS); // t=20
  w.act(0, 'farm.water', { tile: 0 });
  w.advance(FARM_TICK_MS); // t=21: first growth tick consumes the watered flag
  const d = tilesFor(w, 0).at(-1);
  assert.equal(d.watered, false, 'watered flag must reset after the tick');
  assert.equal(d.wateredTicks, 1);
  assert.equal(d.totalGrowthTicks, 1);
});

test('water: rejected once the crop is fully grown (stage 5)', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  // parsnip unwatered needs 59 growth ticks; day1 gives 30 (t=21..50), tick 59 at t=119 caps it at 5
  w.advance(119_000);
  const ready = tilesFor(w, 0).find((t) => t.stage === 5 && t.readyAt > 0);
  assert.ok(ready, 'expected a ready-crop delta at tick 59');
  w.advance(500); // t=119.5, still growing phase
  expectNoDelta(w, () => w.act(0, 'farm.water', { tile: 0 }));
});

// --- Harvest ---

test('harvest: harvest phase, own ready crop -> score by quality and season, tile cleared', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(125_000); // day 2 harvest phase (120..140), crop ready since t=119
  assert.equal(w.phase, 'harvest');
  w.act(0, 'farm.harvest', { tile: 0 });
  const d = tilesFor(w, 0).at(-1);
  assert.deepEqual(d.harvestResult, { crop: 'parsnip', quality: 'normal', score: 7 });
  assert.equal(d.crop, null);
  assert.equal(d.stage, 0);
  w.advance(FARM_HARVEST_MS - 5_000); // t=140 -> next morning state carries scores
  assert.equal(w.player(0).score, 7);
  assert.equal(w.player(0).cropsHarvested, 1);
});

test('harvest: rejected outside the harvest phase', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(125_000); // day 2 harvest
  w.act(0, 'farm.harvest', { tile: 0 }); // sanity: works here
  // next day morning
  w.advance(FARM_HARVEST_MS - 5_000 + FARM_MORNING_MS); // t=160, day 3 morning
  expectNoDelta(w, () => w.act(0, 'farm.harvest', { tile: 0 }));
  w.advance(FARM_MORNING_MS); // day 3 growing
  expectNoDelta(w, () => w.act(0, 'farm.harvest', { tile: 0 }));
});

test('harvest: rejected while the crop is not ready (stage < 5)', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(60_000); // day 1 harvest phase, stage ~2.57
  assert.equal(w.phase, 'harvest');
  expectNoDelta(w, () => w.act(0, 'farm.harvest', { tile: 0 }));
  assert.equal(w.last(0).grid[0].crop, 'parsnip');
});

test('harvest: rejected on another player\'s tile; owner keeps the credit', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(125_000); // day 2 harvest, ready
  expectNoDelta(w, () => w.act(1, 'farm.harvest', { tile: 0 }));
  w.advance(FARM_HARVEST_MS - 5_000); // t=140: auto-harvest credits the owner, not seat 1
  assert.equal(w.player(0).score, 7);
  assert.equal(w.player(1).score, 0);
  assert.equal(w.player(1).cropsHarvested, 0);
});

test('harvest: a second harvest of the same tile does nothing', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(125_000);
  w.act(0, 'farm.harvest', { tile: 0 });
  const first = tilesFor(w, 0).filter((t) => t.harvestResult).length;
  w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  expectNoDelta(w, () => w.act(0, 'farm.harvest', { tile: 0 }));
  assert.equal(tilesFor(w, 0).filter((t) => t.harvestResult).length, first);
});

// --- HarvestAll ---

test('harvestAll: harvests EVERY ready crop in the quadrant (BUG: aborts after first tile on the per-tile rate limit)', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  w.advance(125_000 - FARM_ACTION_COOLDOWN_MS - 1); // t=125, both ready (day 2 harvest)
  const from = w.log.length;
  w.act(0, 'farm.harvestAll');
  const results = deltaTilesSince(w, from).filter((t) => t.harvestResult);
  assert.equal(results.length, 2, `expected 2 harvests, got ${results.length}`);
  w.advance(FARM_HARVEST_MS - 5_000); // t=140
  assert.equal(w.player(0).score, 14);
  assert.equal(w.player(0).cropsHarvested, 2);
});

test('harvestAll: only touches the caller\'s quadrant', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  w.act(1, 'farm.plant', { tile: 100, crop: 'parsnip' });
  w.advance(125_000 - FARM_ACTION_COOLDOWN_MS - 1); // t=125
  const from = w.log.length;
  w.act(0, 'farm.harvestAll');
  const touched = deltaTilesSince(w, from).map((t) => t.index);
  assert.deepEqual(touched, [0], 'seat 0 must not touch seat 1 tiles');
  w.advance(FARM_HARVEST_MS - 5_000); // t=140: auto-harvest credits each owner
  assert.equal(w.player(0).score, 7);
  assert.equal(w.player(1).score, 7);
});

test('harvestAll: skips crops that are not ready yet', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' }); // ready by day 2
  w.advance(75_000); // day 2 morning
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' }); // planted day 2, not ready at t=125
  w.advance(50_000); // t=125, harvest phase
  const from = w.log.length;
  w.act(0, 'farm.harvestAll');
  const results = deltaTilesSince(w, from).filter((t) => t.harvestResult);
  assert.deepEqual(results.map((t) => t.index), [0]);
  w.advance(FARM_HARVEST_MS - 5_000); // t=140: unready crop still standing
  assert.equal(w.last(0).grid[1].crop, 'parsnip');
  assert.equal(w.player(0).score, 7);
});

// --- Day / season / year cycle (short year: 3 days per season) ---

test('day cycle: morning 20s -> growing 30s -> harvest 20s -> next morning', () => {
  const w = playing(2);
  assert.equal(w.state.phaseEndsAt - w.state.phaseStartsAt, FARM_MORNING_MS);
  w.advance(FARM_MORNING_MS);
  assert.equal(w.phase, 'growing');
  assert.equal(w.state.phaseEndsAt - w.state.phaseStartsAt, FARM_GROWING_MS);
  w.advance(FARM_GROWING_MS);
  assert.equal(w.phase, 'harvest');
  assert.equal(w.state.phaseEndsAt - w.state.phaseStartsAt, FARM_HARVEST_MS);
  w.advance(FARM_HARVEST_MS);
  assert.equal(w.phase, 'morning');
  assert.equal(w.state.day, 2);
  assert.equal(w.state.season, 'spring');
});

test('festival: end of season (day 3 short year) runs a 30s festival, then next season day 1', () => {
  const w = playing(2);
  w.advance(3 * FARM_DAY_MS - 1); // t=209.999s: last second of day 3 harvest
  assert.equal(w.phase, 'harvest');
  assert.equal(w.state.day, FARM_SHORT_SEASON_DAYS);
  w.advance(1); // t=210s
  assert.equal(w.phase, 'festival');
  assert.equal(w.state.phaseEndsAt - w.state.phaseStartsAt, FARM_FESTIVAL_MS);
  w.advance(FARM_FESTIVAL_MS); // t=240s
  assert.equal(w.phase, 'morning');
  assert.deepEqual([w.state.day, w.state.season, w.state.year], [1, 'summer', 1]);
});

test('season cycle: spring -> summer -> fall -> winter -> year 2 spring', () => {
  const w = playing(2);
  const seasonMs = FARM_SHORT_SEASON_DAYS * FARM_DAY_MS + FARM_FESTIVAL_MS; // 240s
  const seen = [];
  for (let k = 0; k < 4; k++) {
    w.advance(seasonMs);
    seen.push([w.state.season, w.state.day, w.state.year]);
  }
  assert.deepEqual(seen, [
    ['summer', 1, 1], ['fall', 1, 1], ['winter', 1, 1], ['spring', 1, 2],
  ]);
});

test('normal year: FARM_SEASON_DAYS is 7 days and the festival lands on day 7', () => {
  const w = playing(2, { shortYear: false });
  assert.equal(FARM_SEASON_DAYS, 7);
  w.advance(7 * FARM_DAY_MS - 1); // t=489.999s: last second of day 7 harvest
  assert.equal(w.phase, 'harvest');
  assert.equal(w.state.day, 7);
  w.advance(1); // t=490s
  assert.equal(w.phase, 'festival');
  w.advance(FARM_FESTIVAL_MS); // t=520s
  assert.deepEqual([w.state.day, w.state.season, w.state.year], [1, 'summer', 1]);
});

test('full game: ends in phase over after 4 full years', () => {
  const w = playing(2);
  const yearMs = 4 * (FARM_SHORT_SEASON_DAYS * FARM_DAY_MS + FARM_FESTIVAL_MS); // 960s
  w.advance(FARM_YEAR_SEASONS * yearMs);
  assert.equal(w.state.phase, 'over');
  assert.equal(w.room.finished, true);
});

test('rematch after a full game starts a new match (BUG: party never reaches its over screen)', () => {
  const w = playing(2);
  w.advance(4 * 4 * (FARM_SHORT_SEASON_DAYS * FARM_DAY_MS + FARM_FESTIVAL_MS)); // 4 years
  assert.equal(w.state.phase, 'over');
  const statesBefore = w.got(0, 'farm.state').length;
  w.act(0, 'rematch');
  w.act(1, 'rematch');
  w.advance(COUNTDOWN_MS);
  assert.ok(w.got(0, 'farm.state').length > statesBefore, 'expected a new farm.state after rematch');
});

// --- Growth via server ticks ---

test('growth: stage advances each growing tick, totalGrowthTicks counts ticks, stage caps at 5 with readyAt', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_DAY_MS); // t=70: day 1 done -> 30 unwatered ticks
  let s = w.last(0).grid[0];
  assert.equal(s.crop, 'parsnip');
  assert.equal(s.totalGrowthTicks, 30);
  assert.ok(s.stage > 2.5 && s.stage < 2.6, `stage ${s.stage}`); // 30 * 5/70 * 1.2 = 2.571
  w.advance(50_000); // t=120: day 2 harvest start; cap reached at tick 59 (t=119)
  s = w.last(0).grid[0];
  assert.equal(s.stage, 5);
  assert.equal(s.totalGrowthTicks, 59);
  assert.ok(s.readyAt > 0);
});

test('growth: watered ticks grow the crop twice as fast as unwatered ones (server path)', () => {
  const a = playing(2);
  const b = playing(2);
  for (const w of [a, b]) {
    w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
    w.advance(FARM_MORNING_MS); // t=20 growing
  }
  // water tile every 5s (the cooldown) on world a for 25s -> 5 extra-boosted ticks
  for (let k = 0; k < 5; k++) {
    a.act(0, 'farm.water', { tile: 0 });
    a.advance(FARM_WATER_COOLDOWN_MS); // t=25,30,...,45
  }
  b.advance(FARM_WATER_COOLDOWN_MS * 5); // t=45
  // run both to the growing->harvest transition at t=50 so farm.state carries the fresh grid
  a.advance(FARM_GROWING_MS - 25_000);
  b.advance(FARM_GROWING_MS - 25_000);
  const sa = a.last(0).grid[0];
  const sb = b.last(0).grid[0];
  assert.equal(sa.totalGrowthTicks, 30);
  assert.equal(sb.totalGrowthTicks, 30);
  assert.equal(sa.wateredTicks, 5);
  assert.ok(sa.stage > sb.stage, `watered ${sa.stage} must outgrow dry ${sb.stage}`);
});

// --- Auto-harvest at harvest -> morning ---

test('auto-harvest: ready crops are harvested with their watering quality when the day rolls over', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_MORNING_MS); // t=20
  w.act(0, 'farm.water', { tile: 0 }); // consumed by t=21 tick -> wateredTicks 1
  w.advance(119_000); // t=139, day 2 harvest, crop ready
  const from = w.log.length;
  w.advance(1_000); // t=140: harvest -> morning day 3 triggers auto-harvest
  const deltas = deltaTilesSince(w, from);
  const auto = deltas.filter((t) => t.harvestResult?.auto === true);
  assert.equal(auto.length, 1);
  assert.deepEqual(auto[0].harvestResult, { index: 0, crop: 'parsnip', quality: 'normal', score: 7, auto: true });
  const withPlayers = w.log.slice(from).find((e) => e.id === w.ids[0] && e.msg.t === 'farm.delta' && e.msg.players);
  assert.equal(withPlayers.msg.players[0].score, 7);
  assert.equal(w.last(0).grid[0].crop, null, 'tile reset for the new day');
  assert.equal(w.player(0).cropsHarvested, 1);
});

test('auto-harvest: unready crops are left standing', () => {
  const w = playing(2);
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' }); // ready by day 2
  w.advance(75_000); // day 2 morning
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' }); // not ready by t=140
  w.advance(65_000); // t=140
  assert.equal(w.player(0).score, 7, 'only the ready crop was auto-harvested');
  assert.equal(w.last(0).grid[0].crop, null);
  assert.equal(w.last(0).grid[1].crop, 'parsnip');
});

// --- Festival Crop Fair ---

test('crop fair: best crop per player judged, prizes 200/100/50/25 in rank order', () => {
  const w = playing(4);
  // Plant on day 2 morning: crops ripen during day 3 (t=189s) and survive the festival;
  // day-1 plantings would be auto-harvested at the day-2 rollover instead.
  toTime(w, FARM_DAY_MS + 5_000); // t=75s, day 2 morning
  for (let seat = 0; seat < 4; seat++) {
    w.act(seat, 'farm.plant', { tile: seat * FARM_GRID_TILES, crop: 'parsnip' });
    w.advance(FARM_ACTION_COOLDOWN_MS + 1);
  }
  toTime(w, 3 * FARM_DAY_MS); // t=210s: day 3 harvest ends
  assert.equal(w.phase, 'festival');
  const orig = Math.random;
  Math.random = () => 0.5; // judged factor 0.8 + 0.4*0.5 = 1.0 -> deterministic
  try {
    w.advance(FARM_FESTIVAL_MS); // festival end -> runCropFair
  } finally {
    Math.random = orig;
  }
  const fair = w.last(0, 'farm.festivalResults');
  assert.ok(fair, 'expected festivalResults');
  assert.deepEqual(fair.results.map((r) => r.seat), [0, 1, 2, 3]);
  assert.deepEqual(fair.results.map((r) => r.rank), [1, 2, 3, 4]);
  assert.deepEqual(fair.results.map((r) => r.prize), [200, 100, 50, 25]);
  assert.deepEqual(fair.results.map((r) => r.crop), ['parsnip', 'parsnip', 'parsnip', 'parsnip']);
  assert.equal(fair.results[0].judgedScore, 7); // 7 base * 1.0 quality * 1.0 factor
  // Prizes + auto-harvest. NOTE: the festival branch advances the season to summer BEFORE
  // auto-harvest runs, so the leftover spring parsnips score with the summer mult:
  // round(7 * 1.0 * 1.1) = 8 each -> 208/108/58/33 (a manual day-3 harvest would score 7).
  assert.deepEqual(w.last(0).players.map((p) => p.score), [208, 108, 58, 33]);
});

test('crop fair: only players with a ready crop submit; the rest get nothing', () => {
  const w = playing(2);
  toTime(w, FARM_DAY_MS + 5_000); // t=75s, day 2 morning (survives to the festival)
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  toTime(w, 3 * FARM_DAY_MS); // t=210s: day 3 harvest ends
  assert.equal(w.phase, 'festival');
  const orig = Math.random;
  Math.random = () => 0.5;
  try {
    w.advance(FARM_FESTIVAL_MS);
  } finally {
    Math.random = orig;
  }
  const fair = w.last(0, 'farm.festivalResults');
  assert.equal(fair.results.length, 1);
  assert.equal(fair.results[0].seat, 0);
  assert.equal(fair.results[0].prize, 200);
  assert.equal(w.player(1).score, 0);
});

test('crop fair: no ready crops means no festivalResults broadcast', () => {
  const w = playing(2);
  w.advance(3 * FARM_DAY_MS + FARM_FESTIVAL_MS); // t=240s: festival ends with nothing planted
  assert.equal(w.phase, 'morning');
  assert.equal(w.got(0, 'farm.festivalResults').length, 0);
});

// --- Cross-cutting bug-documentation tests (expected to FAIL until fixed) ---

test('invalid actions send an error message to the client (BUG: validate() error objects are dropped by party.message)', () => {
  const w = playing(2);
  w.advance(FARM_MORNING_MS); // growing: planting is invalid
  const from = w.log.length;
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  const errors = w.log.slice(from).filter((e) => e.msg.t === 'error');
  assert.ok(errors.length > 0, 'client should receive an error (e.g. wrong_phase) for an invalid plant');
});

test('farm.state tells every player their own seat (BUG: seat hardcoded to 0 in broadcasts)', () => {
  const w = playing(3);
  for (let i = 0; i < 3; i++) assert.equal(w.last(i).seat, i, `player ${i} seat`);
});

test('player leaving during play ends the game cleanly, not a rematch_failed drop (BUG: party.state never set)', () => {
  const w = playing(2);
  w.say(1, 'room.leave');
  const idle = w.got(0, 'idle').at(-1);
  assert.notEqual(idle?.reason, 'rematch_failed', 'survivor must not be kicked as if a failed rematch');
});

test('createFarm no longer dangles on an undefined `closed` (FIXED: server/farm.js defines it)', () => {
  const shim = globalThis.closed;
  delete globalThis.closed;
  try {
    const w = world(2);
    assert.ok(w.room, 'room constructs without the global shim');
  } finally {
    globalThis.closed = shim;
  }
});

test('BUG (critical): farm.js uses array methods on party\'s members Map (server/farm.js:61,72,282,319)', () => {
  // party.js:23 creates `members = new Map()`; Map has no .map/.find, so start() dies with
  // "TypeError: members.map is not a function". This suite only runs because of the in-memory
  // load-time patch described at the top of the file. (server/relay.js:57,234 has the same bug.)
  const src = readFileSync(new URL('../server/farm.js', import.meta.url), 'utf8');
  assert.match(src, /members\.map\(/, 'members.map on a Map');
  assert.match(src, /members\.find\(/, 'members.find on a Map');
  assert.match(src, /for \(const player of members\)/, 'for-of over Map entries');
});