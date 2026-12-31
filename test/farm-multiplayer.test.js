// QA Q2 — Farm Mode multiplayer & sync tests (server/farm.js on top of server/party.js).
// Fake clock, in-memory store, every outgoing message captured — follows test/room.test.js
// conventions. No game code changed.
//
// Status: BLOCKED by two fatal bugs —
//   MP-1: `closed` is referenced in the createParty options (server/farm.js:48) but
//     never defined → every createFarm() call throws ReferenceError.
//   MP-2: party's `members` is a Map but farm.js uses it as an array
//     (members.map / members.find / for..of) → start() throws TypeError even with MP-1 shims.
// The hub catches room errors, logs, and sends players `idle` — farm mode is unplayable.
// See /home/alexheiz/.opencode/plan/qa-multiplayer.md for the full report.
//
// The first test below (regular, non-todo) locks in that the room must construct.
// Tests marked { todo: 'MP-n, ...' } assert the intended multiplayer behavior; they
// fail until the listed bugs are fixed (verified via a temporary diagnostic shim —
// results in the report). Bug ids: MP-3 seat hardcoded, MP-4 party.state stuck at
// 'starting' (dead admit/changed/resend hooks), MP-5 errors never delivered,
// MP-6 harvest scores not broadcast, MP-7 farm.delta protocol contract broken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFarm } from '../server/farm.js';
import { openStore } from '../server/store.js';
import { isServerMessage } from '../shared/protocol.js';
import {
  COUNTDOWN_MS, FARM_DAY_MS, FARM_GRID_TILES, FARM_MAX_PLAYERS, FARM_MORNING_MS,
  FARM_TICK_MS,
} from '../shared/config.js';

const T0 = 1_000_000;
const CODE = 'ABCDEFGH';
const PARSNIP = 'parsnip'; // 1-day spring crop; unwatered it needs 2 days of growing ticks
const Q = FARM_GRID_TILES; // seat n owns tiles [n*100, n*100+100)
const TOTAL = FARM_MAX_PLAYERS * FARM_GRID_TILES; // 400

function world(n) {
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
    lag(ms) { time += ms; }, // clock moves without timers firing
    open(options) {
      w.farm = createFarm({
        store,
        now: () => time,
        setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: time + ms }); return timerId; },
        clearTimeout: (id) => timers.delete(id),
        randomBytes: (k) => crypto.getRandomValues(Buffer.alloc(k)),
        send(id, msg) { w.log.push({ id, msg: structuredClone(msg) }); },
        onExit: (id, since) => w.exits.push([id, since]),
        onClose: () => w.closed++,
        onError: (e) => w.errors.push(e.message),
      }, options);
      return w;
    },
    got: (i, t) => w.log.filter((e) => e.id === w.ids[i] && (!t || e.msg.t === t)).map((e) => e.msg),
    last: (i, t = 'farm.state') => w.got(i, t).at(-1),
    state: (i) => w.last(i, 'farm.state'),
    playersOf: (i) => w.last(i, 'farm.state').players,
    roundOf: (i) => w.state(i)?.round ?? w.log.findLast((e) => e.msg.round)?.msg.round,
    types: (i) => w.log.filter((e) => e.id === w.ids[i]).map((e) => e.msg.t),
    say: (i, t, rest = {}) => w.farm.message(w.ids[i], { t, ...rest }),
    act: (i, t, rest = {}) => w.say(i, t, { round: w.roundOf(i), ...rest }),
    plant: (i, tile, crop = PARSNIP) => w.act(i, 'farm.plant', { tile, crop }),
    water: (i, tile) => w.act(i, 'farm.water', { tile }),
    harvest: (i, tile) => w.act(i, 'farm.harvest', { tile }),
  };
  return w;
}

// Matchmaking room (no code): open() counts down immediately, then the game starts.
const playing = (n) => {
  const w = world(n);
  w.open({ players: w.ids.map((id, i) => ({ id, since: T0 - 1000 * (i + 1) })) });
  w.advance(COUNTDOWN_MS);
  assert.equal(w.state(0)?.t, 'farm.state', 'game starts after countdown');
  return w;
};

// Private room (code): host starts once >= 2 are in (the 4th join auto-starts).
const privateRoom = (n) => {
  const w = world(n);
  w.open({ players: [{ id: w.ids[0] }], code: CODE });
  w.ids.slice(1).forEach((id) => assert.equal(w.farm.join(id), true));
  if (n < FARM_MAX_PLAYERS) w.say(0, 'room.start');
  w.advance(COUNTDOWN_MS);
  assert.equal(w.state(0)?.t, 'farm.state');
  return w;
};

// --- MP-1 (fatal): the room must be constructible at all ---

test('farm room constructs: createFarm returns { state, finished, attach, detach, join, message }', () => {
  const w = world(2);
  assert.doesNotThrow(() => w.open({ players: w.ids.map((id) => ({ id, since: T0 })) }));
  assert.equal(typeof w.farm.join, 'function');
  assert.equal(typeof w.farm.message, 'function');
  assert.equal(typeof w.farm.attach, 'function');
  assert.equal(typeof w.farm.detach, 'function');
  assert.equal(w.farm.finished, false);
});

// --- 1. Room creation with 2 players ---

test('2 players: same round, day 1 spring year 1 morning, empty 400-tile grid', { todo: 'MP-1, MP-2' }, () => {
  const w = playing(2);
  const [a, b] = [w.state(0), w.state(1)];
  assert.equal(a.round, b.round);
  assert.match(a.round, /^[A-Za-z0-9_-]{22}$/);
  for (const s of [a, b]) {
    assert.deepEqual([s.day, s.season, s.year, s.phase], [1, 'spring', 1, 'morning']);
    assert.equal(s.grid.length, TOTAL);
    assert.ok(s.grid.every((t) => t.crop === null && t.stage === 0 && !t.watered && !t.harvested));
    assert.equal(s.players.length, 2);
    assert.deepEqual(s.players.map((p) => p.seat), [0, 1]);
    assert.equal(s.code, undefined); // matchmaking room has no code
  }
});

test('2 players: each farm.state carries the recipient seat (0 and 1)', { todo: 'MP-1, MP-2, MP-3' }, () => {
  const w = playing(2);
  assert.equal(w.state(0).seat, 0);
  assert.equal(w.state(1).seat, 1, 'seat must be per-recipient, not hardcoded 0');
});

// --- 2. Room with 4 players ---

test('4 players: seats 0-3 assigned, each plants inside own 100-tile quadrant', { todo: 'MP-1, MP-2' }, () => {
  const w = playing(FARM_MAX_PLAYERS);
  assert.deepEqual(w.playersOf(0).map((p) => p.seat), [0, 1, 2, 3]);
  // All four plant the first tile of their own quadrant in the same instant.
  for (let i = 0; i < FARM_MAX_PLAYERS; i++) w.plant(i, i * Q);
  const deltas = w.got(0, 'farm.delta');
  assert.equal(deltas.length, 4, 'one delta per plant');
  assert.ok(deltas.every((m) => m.tiles.length === 1), 'each delta carries only the changed tile');
  assert.deepEqual(deltas.flatMap((m) => m.tiles.map((t) => t.index)), [0, Q, 2 * Q, 3 * Q]);
  assert.ok(deltas.every((m) => m.tiles[0].crop === PARSNIP), 'each plant landed');
});

// --- 3. Mid-game join ---

test('mid-game join: newcomer admitted, gets current full state, counters initialized', { todo: 'MP-1, MP-2, MP-4' }, () => {
  const w = privateRoom(2);
  w.plant(0, 0);
  w.advance(FARM_MORNING_MS); // into growing; seat-0 crop exists and has grown
  const c = w.store.createPlayer(T0).playerId;
  w.ids.push(c); // helper indexing only
  assert.equal(w.farm.join(c, 'Carl'), true);
  const st = w.state(2);
  assert.ok(st, `newcomer must receive farm.state, got: ${w.types(2).join(',')}`);
  assert.equal(st.seat, 2);
  assert.equal(st.phase, 'growing', 'state is current, not the stale morning snapshot');
  assert.equal(st.grid.length, TOTAL);
  assert.equal(st.grid[0].crop, PARSNIP, 'pre-join crop visible (not stale)');
  assert.ok(st.grid[0].stage > 0, 'crop grew before join');
  assert.equal(st.players.length, 3);
  const np = st.players.find((p) => p.seat === 2);
  assert.deepEqual([np.score, np.cropsPlanted, np.cropsHarvested], [0, 0, 0]);
  assert.equal(np.status, 'planting');
});

// --- 4. Disconnect ---

test('disconnect: crops keep growing, offline player hears nothing, others see status offline', { todo: 'MP-1, MP-2, MP-4' }, () => {
  const w = playing(2);
  w.plant(1, Q); // seat 1 plants own quadrant during morning
  const before = w.log.length;
  w.farm.detach(w.ids[1]);
  assert.equal(w.log.length, before, 'nothing sent while offline');
  w.advance(FARM_DAY_MS); // day-2 morning: farm.state broadcast shows the grid
  const s = w.state(0);
  assert.equal(s.day, 2);
  assert.equal(s.grid[Q].crop, PARSNIP);
  assert.ok(s.grid[Q].stage > 0, 'offline player crop kept growing');
  const pp = w.got(0, 'farm.players');
  assert.ok(pp.length >= 1, `farm.players broadcast on disconnect, got: ${w.types(0).join(',')}`);
  assert.equal(pp.at(-1).players.find((p) => p.seat === 1).status, 'offline');
});

// --- 5. Reconnect ---

test('reconnect: player receives full current state again', { todo: 'MP-1, MP-2, MP-4' }, () => {
  const w = playing(2);
  w.plant(0, 0);
  w.advance(FARM_MORNING_MS + 5 * FARM_TICK_MS); // growing, crop has grown 5 ticks
  w.farm.detach(w.ids[1]);
  w.advance(10 * FARM_TICK_MS);
  const mark = w.log.length;
  w.farm.attach(w.ids[1]);
  const st = w.log.slice(mark).find((e) => e.id === w.ids[1] && e.msg.t === 'farm.state');
  assert.ok(st, `reconnected player must get farm.state, got: ${w.log.slice(mark).filter((e) => e.id === w.ids[1]).map((e) => e.msg.t).join(',')}`);
  assert.equal(st.msg.seat, 1);
  assert.equal(st.msg.phase, 'growing');
  assert.equal(st.msg.grid[0].crop, PARSNIP);
  assert.ok(st.msg.grid[0].stage > 0, 'state reflects progress made while away');
});

// --- 6. Simultaneous actions from 2 players ---

test('simultaneous actions: both plant different tiles same instant, both succeed, deltas minimal', { todo: 'MP-1, MP-2' }, () => {
  const w = playing(2);
  w.plant(0, 0);
  w.plant(1, Q);
  for (const i of [0, 1]) {
    const d = w.got(i, 'farm.delta');
    assert.equal(d.length, 2, `player ${i}: one delta per plant`);
    assert.deepEqual(d.flatMap((m) => m.tiles.map((t) => t.index)), [0, Q]);
    assert.ok(d.every((m) => m.tiles.length === 1), `player ${i}: delta carries only the changed tile`);
    assert.ok(d.every((m) => m.tiles[0].crop === PARSNIP), `player ${i}: both plants visible`);
  }
});

// --- 7. Delta broadcast correctness over ticks ---

test('delta broadcasts: only changed tiles during ticks, never the full grid, no state per tick', { todo: 'MP-1, MP-2' }, () => {
  const w = playing(2);
  w.plant(0, 0);
  w.plant(1, Q);
  w.advance(FARM_MORNING_MS); // morning -> growing transition (last full farm.state)
  const mark = w.log.length;
  w.advance(5 * FARM_TICK_MS); // 5 growing ticks
  const deltas = w.log.slice(mark).filter((e) => e.id === w.ids[0] && e.msg.t === 'farm.delta');
  assert.ok(deltas.length >= 5, 'each growing tick broadcasts a delta');
  const planted = new Set([0, Q]);
  for (const { msg } of deltas) {
    assert.ok(msg.tiles.length < TOTAL, 'never the full grid');
    assert.ok(msg.tiles.length <= 2, 'only the two planted tiles can change');
    assert.ok(msg.tiles.every((t) => planted.has(t.index)), 'only planted tiles sent');
  }
  const states = w.log.slice(mark).filter((e) => e.id === w.ids[0] && e.msg.t === 'farm.state');
  assert.equal(states.length, 0, 'no full state re-broadcast per tick');
});

// --- 8. farm.players messages: scores update after harvest ---

test('manual harvest: score in harvest delta, farm.players broadcast with updated score', { todo: 'MP-1, MP-2, MP-6' }, () => {
  const w = playing(2);
  w.plant(0, 0);
  w.advance(125_000); // day-2 harvest phase; parsnip ready since tick 59
  assert.equal(w.state(0).phase, 'harvest');
  w.harvest(0, 0);
  const d = w.got(0, 'farm.delta').at(-1);
  const t = d?.tiles.find((x) => x.index === 0);
  assert.equal(t?.harvestResult?.crop, PARSNIP);
  assert.equal(t?.harvestResult?.score, 7); // parsnip 7 x normal 1.0 x spring 1.0
  const pp = w.got(0, 'farm.players').at(-1);
  assert.ok(pp, `farm.players broadcast after harvest, got: ${w.types(0).join(',')}`);
  const p = pp.players.find((q) => q.seat === 0);
  assert.equal(p.score, 7);
  assert.equal(p.cropsHarvested, 1);
});

test('auto-harvest at day transition: delta carries updated players', { todo: 'MP-1, MP-2' }, () => {
  const w = playing(2);
  w.plant(0, 0);
  w.advance(140_000); // day-2 harvest -> morning: auto-harvest of the ready crop
  const d = w.got(0, 'farm.delta').find((m) => m.players);
  assert.ok(d, 'auto-harvest delta includes players');
  const p = d.players.find((q) => q.seat === 0);
  assert.equal(p.score, 7);
  assert.equal(p.cropsHarvested, 1);
});

// --- 9. One player leaves (<2 players) ---

test('one of two leaves: room cleans up, remaining player notified', { todo: 'MP-1, MP-2' }, () => {
  const w = playing(2);
  w.say(1, 'room.leave');
  assert.deepEqual(w.exits, [[w.ids[1], undefined], [w.ids[0], undefined]]);
  assert.equal(w.closed, 1);
  assert.equal(w.timers.size, 0, 'no timers left behind');
  assert.ok(w.last(0, 'idle'), 'remaining player gets idle');
  // NOTE: the idle reason is currently 'rematch_failed' (party leftover logic runs
  // because farm's changed/finishRoom hooks are dead) — misleading but cleanup works.
});

test('one of three leaves: game continues with remaining two, no bogus matched', { todo: 'MP-1, MP-2, MP-4' }, () => {
  const w = playing(3);
  const matchedBefore = w.got(0, 'matched').length;
  w.say(2, 'room.leave');
  assert.equal(w.got(0, 'matched').length, matchedBefore, 'no matched broadcast mid-game');
  // Remaining players can still act.
  w.plant(0, 0);
  w.plant(1, Q);
  assert.equal(w.got(0, 'farm.delta').length, 2);
});

// --- 10. Seat/quadrant isolation ---

test('seat isolation: seat 0 cannot plant/water/harvest in seat 1 quadrant, rejection reaches seat 0', { todo: 'MP-1, MP-2, MP-5' }, () => {
  const w = playing(2);
  w.plant(0, Q); // rejected: not seat 0's tile
  w.plant(1, Q); // seat 1 plants own tile: ok
  w.advance(FARM_MORNING_MS); // growing
  w.water(0, Q); // rejected: not seat 0's tile
  w.advance(100_000); // day-2 harvest phase; seat-1 crop ready
  w.harvest(0, Q); // rejected: not seat 0's tile
  // Isolation holds server-side: seat 1's crop untouched and still harvestable by seat 1.
  w.harvest(1, Q);
  const hd = w.got(1, 'farm.delta').at(-1);
  assert.ok(hd?.tiles.some((t) => t.index === Q && t.harvestResult), 'seat-1 crop still harvestable by seat 1');
  // But every rejection must reach seat 0 as an error.
  assert.deepEqual(w.got(0, 'error'), Array(3).fill({ t: 'error', code: 'not_your_tile' }));
});

// --- Protocol contract of everything emitted ---

test('every emitted message satisfies the server protocol contract', { todo: 'MP-1, MP-2, MP-7' }, () => {
  const w = playing(2);
  w.plant(0, 0);
  w.advance(FARM_MORNING_MS); // growing
  w.water(0, 0);
  w.lag(6_000); // past the 5s per-tile watering cooldown
  w.water(0, 0);
  // isServerMessage currently throws on every farm.delta (MP-7a), so catch per message.
  const bad = new Map(); // type -> { count, crash? }
  for (const { msg } of w.log) {
    const bump = (crash) => {
      const e = bad.get(msg.t) ?? { count: 0 };
      e.count++;
      if (crash) e.crash = true;
      bad.set(msg.t, e);
    };
    try {
      if (!isServerMessage(msg)) bump(false);
    } catch {
      bump(true);
    }
  }
  assert.deepEqual([...bad], [], `invalid messages: ${JSON.stringify([...bad])}`);
});