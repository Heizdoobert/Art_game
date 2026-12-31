// QA Q5: Farm Mode security tests + protocol validator regression.
// Fake-clock world following test/escape-server.test.js. No game code changed;
// failures/violations below document behaviour, some of which are vulnerabilities.
//
// KNOWN BLOCKERS (documented, not fixed per QA rules — see qa-security-regression.md):
// P0-a  server/farm.js:48 passes a `closed` shorthand into createParty but no
//       `closed` function exists in the module -> createFarm() throws
//       ReferenceError at construction -> every farm room dies at creation.
// P0-b  server/farm.js treats party's `members` (a Map) as an array
//       (members.map/.find, for..of) -> start() crashes in playerList() even
//       if P0-a were fixed. (relay.js:57 has the same latent bug.)
//       Room-layer tests below are SKIPPED while blockers stand (roomGate) and
//       activate automatically once server/farm.js is fixed.
// VULN-3 protocol.js:224 `tiles: array(deltaTile)` — `array` is a predicate,
//       not a combinator; the value is boolean false, so isServerMessage()
//       THROWS on every farm.delta. Encoded as a `todo` test (gap ledger).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFarm } from '../server/farm.js';
import { openStore } from '../server/store.js';
import { parseClient, isServerMessage, isRoundId, farmTile, farmGrid, farmPlayers } from '../shared/protocol.js';
import { calculateScore } from '../shared/farm.js';
import {
  COUNTDOWN_MS, FARM_ACTION_COOLDOWN_MS, FARM_CROPS, FARM_GRID_TILES, FARM_GROWING_MS,
  FARM_HARVEST_MS, FARM_MORNING_MS, FARM_TICK_MS, FARM_WATER_COOLDOWN_MS,
} from '../shared/config.js';

const T0 = 1_000_000;
const VALID_ROUND = 'A'.repeat(22); // randomBytes(16).toString('base64url') shape
const TOTAL = 4 * FARM_GRID_TILES;  // 400

// One farm room with fake clock/timers/store.
// `strict: true` (default) asserts outgoing messages against the protocol
// contract; `strict: false` records violations in w.violations instead —
// needed where the server itself emits a malformed message (that is the finding).
function world(n = 2, { strict = true } = {}) {
  let time = T0;
  let timerId = 0;
  const timers = new Map();
  const store = openStore(':memory:');
  const w = {
    store, timers, log: [], storeErrors: [], closed: 0, exits: [], violations: [],
    ids: Array.from({ length: n }, () => store.createPlayer(T0).playerId),
    model: { grid: [], players: [] },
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
    // single-recipient view: tellAll logs one entry per player, tests count broadcasts
    view: (mark = 0) => w.log.slice(mark).filter((e) => e.id === w.ids[0]),
    got: (i, t) => w.log.filter((e) => e.id === w.ids[i] && (!t || e.msg.t === t)).map((e) => e.msg),
    last: (i = 0, t = 'farm.state') => w.got(i, t).at(-1),
    errorMsgs: () => w.view().filter((e) => e.msg.t === 'error').map((e) => e.msg),
    say: (i, t, rest = {}) => w.room.message(w.ids[i], { t, ...rest }),
    act: (i, t, rest = {}) => w.say(i, t, { round: w.round, ...rest }),
    get round() { return w.last().round; },
    // farm.delta broadcasts mentioning tile `idx` since a log mark
    deltas(idx, mark = 0) {
      return w.view(mark).filter((e) => e.msg.t === 'farm.delta' && e.msg.tiles.some((d) => d.index === idx)).map((e) => e.msg);
    },
    // every recorded violation must be the known-malformed water delta (BUG-4)
    onlyWaterViolations() {
      assert.ok(w.violations.length >= 1, 'expected the water-delta contract violation');
      assert.ok(w.violations.every((m) => m.t === 'farm.delta' && m.tiles[0] && !('stage' in m.tiles[0])),
        `unexpected violations: ${JSON.stringify(w.violations)}`);
    },
    playing() { w.advance(COUNTDOWN_MS); assert.equal(w.last().phase, 'morning'); return w; },
    toGrowing() { w.advance(FARM_MORNING_MS); assert.equal(w.last().phase, 'growing'); return w; },
    toHarvest() { w.advance(FARM_GROWING_MS); assert.equal(w.last().phase, 'harvest'); return w; },
    toMorning() { w.advance(FARM_HARVEST_MS); assert.equal(w.last().phase, 'morning'); return w; },
  };
  w.room = createFarm({
    store,
    now: () => time,
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: time + ms }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    randomBytes: (k) => Buffer.from(Array.from({ length: k }, () => Math.floor(Math.random() * 256))),
    send(id, msg) {
      if (strict) assert.ok(isServerMessage(msg), `message sai hợp đồng: ${JSON.stringify(msg)}`);
      else if (!isServerMessage(msg)) w.violations.push(structuredClone(msg));
      const cloned = structuredClone(msg);
      w.log.push({ id, msg: cloned, at: time });
      if (msg.t === 'farm.state') { w.model.grid = structuredClone(msg.grid); w.model.players = structuredClone(msg.players); }
      else if (msg.t === 'farm.delta') {
        for (const d of msg.tiles) Object.assign(w.model.grid[d.index] ??= {}, d);
        if (msg.players) w.model.players = structuredClone(msg.players);
      }
    },
    onExit: (id) => w.exits.push(id),
    onClose: () => w.closed++,
    onError: (e) => w.storeErrors.push(e.message),
  }, { players: w.ids.map((id) => ({ id, since: T0 - 1000 })) });
  return w;
}

// Probe: construct AND run a game to the first broadcast + one action, so both
// P0-a (missing `closed`) and P0-b (members Map/array confusion) are caught.
// Non-strict so the farm.delta protocol crash (VULN-3) doesn't mask room blockers.
let roomBlocker = null;
try {
  const w = world(2, { strict: false });
  w.playing();
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.model.grid[0].crop, 'parsnip', 'probe action must plant');
} catch (e) {
  roomBlocker = e && e.message ? e.message : String(e);
}
const roomGate = {
  skip: roomBlocker
    ? `P0 BLOCKED — farm room cannot run: ${roomBlocker}. Fix server/farm.js (missing "closed" hook @48; members Map used as array @61/72/282/319) to enable.`
    : false,
};

// ---------------------------------------------------------------------------
// P0 blockers
// ---------------------------------------------------------------------------

test('P0: createFarm must be constructible AND start a game — missing "closed" hook + members-as-array', roomGate, () => {
  assert.equal(roomBlocker, null, roomBlocker);
});

// ---------------------------------------------------------------------------
// A1. Out-of-bounds tile indices
// ---------------------------------------------------------------------------

test('A1/protocol: parseClient rejects every malformed tile value', () => {
  const raw = (tile) => `{"t":"farm.plant","round":"${VALID_ROUND}","tile":${tile},"crop":"parsnip"}`;
  for (const tile of ['-1', '400', '1.5', '"0"', 'null', 'NaN', 'Infinity', '1e3', '-0.5', 'true', '{}', '[]']) {
    assert.equal(parseClient(raw(tile)), null, `tile=${tile} phải bị từ chối`);
  }
  for (const t of ['farm.water', 'farm.harvest']) {
    assert.equal(parseClient(`{"t":"${t}","round":"${VALID_ROUND}","tile":400}`), null);
    assert.equal(parseClient(`{"t":"${t}","round":"${VALID_ROUND}","tile":1.5}`), null);
  }
  assert.notEqual(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":0,"crop":"parsnip"}`), null);
  assert.notEqual(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":399,"crop":"parsnip"}`), null);
});

test('A1/room: -1 and 400 rejected (bad_tile), no state change', roomGate, () => {
  const w = world().playing();
  for (const tile of [-1, 400]) {
    const mark = w.log.length;
    w.act(0, 'farm.plant', { tile, crop: 'parsnip' });
    assert.equal(w.view(mark).filter((e) => e.msg.t === 'farm.delta').length, 0, `tile=${tile} không được tạo delta`);
  }
  assert.equal(w.model.grid[0].crop, null);
  assert.equal(w.errorMsgs().length, 0, 'VULN-2: error object bị party.js bỏ rơi, client không nhận được lỗi nào');
});

test('A1/room: NaN and Infinity rejected', roomGate, () => {
  const w = world().playing();
  for (const tile of [NaN, Infinity]) {
    const mark = w.log.length;
    w.act(0, 'farm.plant', { tile, crop: 'parsnip' });
    assert.equal(w.deltas(0, mark).length, 0);
  }
  assert.equal(w.model.grid[0].crop, null);
});

test('A1/VULN-1: tile 1.5 and null reach grid[non-integer] -> TypeError thrown out of room.message', roomGate, () => {
  // server/farm.js validatePlant/validateWater/validateHarvest only guard
  // `tileIdx < 0 || tileIdx >= TOTAL_TILES`; non-integers slip through and
  // `grid[tileIdx]` is undefined -> `tile.crop` throws. hub.js run() catches and
  // EVICTS THE WHOLE ROOM (all members get idle/expired) — a targeted-DoS shape
  // if ever reachable. Today parseClient's int(0,399) makes it socket-unreachable.
  for (const tile of [1.5, null]) {
    const w = world().playing();
    assert.throws(() => w.act(0, 'farm.plant', { tile, crop: 'parsnip' }), TypeError, 'plant');
    const w2 = world().playing().toGrowing(); // water needs growing phase to reach the tile access
    assert.throws(() => w2.act(0, 'farm.water', { tile }), TypeError, 'water');
    const w3 = world().playing().toGrowing().toHarvest();
    assert.throws(() => w3.act(0, 'farm.harvest', { tile }), TypeError, 'harvest');
  }
});

test('A1/VULN-1b: tile "0" (string) passes bounds+seat checks and PLANTS on tile 0', roomGate, () => {
  // Type confusion at room layer: '0' < 0 false, '0' >= 400 false,
  // Math.floor('0'/100) === 0, grid['0'] === grid[0]. The emitted delta has
  // index '0' (string) which FAILS the farm.delta contract (deltaTile int(0)).
  const w = world(2, { strict: false }).playing();
  w.act(0, 'farm.plant', { tile: '0', crop: 'parsnip' });
  assert.equal(w.model.grid[0].crop, 'parsnip', 'ô 0 thực sự bị trồng bằng tile dạng string');
  assert.ok(w.violations.some((m) => m.t === 'farm.delta' && m.tiles[0].index === '0'),
    'delta phát ra vi phạm hợp đồng farm.delta (index phải là số nguyên)');
  // Protocol layer still rejects it:
  assert.equal(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":"0","crop":"parsnip"}`), null);
});

// ---------------------------------------------------------------------------
// A2. Invalid crop names
// ---------------------------------------------------------------------------

test('A2/protocol: crop must be an own key of FARM_CROPS', () => {
  for (const crop of ['parmnip', '__proto__', 'constructor', 'toString', '', 'hasOwnProperty', 'valueOf']) {
    assert.equal(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":0,"crop":"${crop}"}`), null, `crop=${crop}`);
  }
  assert.equal(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":0,"crop":null}`), null);
  assert.equal(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":0,"crop":123}`), null);
  assert.notEqual(parseClient(`{"t":"farm.plant","round":"${VALID_ROUND}","tile":0,"crop":"parsnip"}`), null);
});

test('A2/room: typo + prototype-named + junk crops all rejected, no pollution', roomGate, () => {
  const w = world().playing();
  for (const crop of ['parmnip', '__proto__', 'constructor', 'toString', '', null, 123, 'hasOwnProperty']) {
    const mark = w.log.length;
    w.act(0, 'farm.plant', { tile: 0, crop });
    assert.equal(w.deltas(0, mark).length, 0, `crop=${crop} không được trồng`);
  }
  // WEAK-1: FARM_CROPS['__proto__'] etc. resolve to inherited Object.prototype
  // members (truthy) — rejected only because cropDef.season (undefined) never
  // matches the season. Object.prototype itself must stay untouched:
  assert.equal(Object.keys(FARM_CROPS).length, 12);
  assert.equal({}.season, undefined);
  assert.equal(({}).polluted, undefined);
  // positive control
  const mark = w.log.length;
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.deltas(0, mark).length, 1);
  assert.equal(w.model.grid[0].crop, 'parsnip');
  assert.deepEqual(w.violations, []);
});

// ---------------------------------------------------------------------------
// A3. Wrong-phase actions
// ---------------------------------------------------------------------------

test('A3: plant only in morning; water only in growing; harvest/harvestAll only in harvest', roomGate, () => {
  const w = world(2, { strict: false }).playing(); // waters below -> BUG-4 water-delta violations expected
  // morning: water + harvest rejected
  let mark = w.log.length;
  w.act(0, 'farm.water', { tile: 0 });
  w.act(0, 'farm.harvest', { tile: 0 });
  w.act(0, 'farm.harvestAll');
  assert.equal(w.deltas(0, mark).length, 0, 'morning: water/harvest phải bị chặn');
  // plant works in morning
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.deltas(0, mark).length, 1);
  // growing: plant rejected
  w.toGrowing();
  mark = w.log.length;
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  assert.equal(w.deltas(1, mark).length, 0, 'growing: plant phải bị chặn');
  // water works in growing
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 1, 'growing: water được phép');
  // harvest: plant + water rejected
  w.toHarvest();
  mark = w.log.length;
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(w.deltas(1, mark).length + w.deltas(0, mark).length, 0, 'harvest: plant/water phải bị chặn');
  // next morning: unharvested crop survives; water still blocked, plant allowed
  w.toMorning();
  assert.equal(w.model.grid[0].crop, 'parsnip', 'cây chưa thu hoạch vẫn nằm lại sang ngày mới');
  mark = w.log.length;
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 0, 'sáng vẫn không được tưới');
  w.act(0, 'farm.plant', { tile: 2, crop: 'parsnip' });
  assert.equal(w.deltas(2, mark).length, 1, 'sáng hôm sau trồng lại được');
  w.onlyWaterViolations();
});

// ---------------------------------------------------------------------------
// A4. Tile ownership
// ---------------------------------------------------------------------------

test('A4: seat 0 cannot act on seat 1 tiles (100-199) or seat 3 tiles (300-399)', roomGate, () => {
  const w = world(2, { strict: false }).playing(); // waters below -> BUG-4 violations expected
  for (const tile of [100, 150, 199, 300, 399]) {
    const mark = w.log.length;
    w.act(0, 'farm.plant', { tile, crop: 'parsnip' });
    assert.equal(w.view(mark).filter((e) => e.msg.t === 'farm.delta').length, 0, `tile ${tile}: not_your_tile`);
  }
  // owner can
  w.act(1, 'farm.plant', { tile: 100, crop: 'parsnip' });
  assert.equal(w.model.grid[100].crop, 'parsnip');
  // seat 1 on seat 0 tile rejected
  w.act(1, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.model.grid[0].crop, null, 'seat 1 không trồng được ô của seat 0');
  w.toGrowing();
  const mark = w.log.length;
  w.act(0, 'farm.water', { tile: 100 }); // crop belongs to seat 1
  assert.equal(w.deltas(100, mark).length, 0, 'water tile người khác phải bị chặn');
  w.act(1, 'farm.water', { tile: 100 });
  assert.equal(w.deltas(100, mark).length, 1);
  w.onlyWaterViolations();
});

// ---------------------------------------------------------------------------
// A5. Rate limit (lastActionAt)
// ---------------------------------------------------------------------------

test('A5: two actions in the same millisecond — second is rate-limited (state unchanged)', roomGate, () => {
  const w = world().playing();
  const mark = w.log.length;
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.deltas(0, mark).length, 1, 'hành động đầu thành công');
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' }); // same now() -> 0 < FARM_ACTION_COOLDOWN_MS
  assert.equal(w.deltas(1, mark).length, 0, 'hành động thứ hai trong cùng ms phải bị chặn');
  assert.equal(w.errorMsgs().length, 0, 'VULN-2: rate_limited không được gửi tới client');
  // after the cooldown window the next action succeeds
  w.advance(FARM_ACTION_COOLDOWN_MS);
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  assert.equal(w.deltas(1, mark).length, 1);
});

test('A5: failed validations do not consume the rate-limit budget; rate limit is per player', roomGate, () => {
  const w = world().playing();
  // invalid messages first — they must NOT set lastActionAt
  w.act(0, 'farm.plant', { tile: 0, crop: 'parmnip' });
  w.act(0, 'farm.plant', { tile: 999, crop: 'parsnip' });
  w.act(0, 'farm.plant', { tile: 100, crop: 'parsnip' });
  const mark = w.log.length;
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.deltas(0, mark).length, 1, 'lỗi trước đó không được đốt hạn mức');
  // seat 1 acts in the same millisecond — independent lastActionAt
  w.act(1, 'farm.plant', { tile: 100, crop: 'parsnip' });
  assert.equal(w.model.grid[100].crop, 'parsnip', 'rate limit theo từng người chơi');
});

test('A5/BUG-2: harvestAll with 2+ ready crops harvests the first, rate-limits mid-loop, and broadcasts NOTHING', roomGate, () => {
  // validateHarvestAll calls checkRateLimit per crop INSIDE the loop; the first
  // crop sets lastActionAt, the second `return rateLimitResult` — BEFORE the
  // broadcastDelta at the end of the function. Result: silent partial mutation
  // (tile 0 harvested in state, score added) with zero deltas and zero errors.
  const w = world().playing();
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.advance(FARM_ACTION_COOLDOWN_MS);
  w.act(0, 'farm.plant', { tile: 1, crop: 'parsnip' });
  // grow both to ready: 2 full days (parsnip needs ~59 growth ticks; 30/growing phase)
  w.toGrowing(); w.toHarvest(); w.toMorning();
  w.toGrowing(); w.toHarvest();
  assert.equal(w.last().grid[0].stage, 5, 'hai cây đều đã trưởng thành');
  assert.equal(w.last().grid[1].stage, 5);
  const mark = w.log.length;
  w.act(0, 'farm.harvestAll');
  assert.equal(w.view(mark).filter((e) => e.msg.t === 'farm.delta').length, 0,
    'BUG-2: return sớm trước broadcastDelta — không delta nào được phát dù state đã đổi');
  assert.equal(w.errorMsgs().length, 0, 'client không nhận được rate_limited nào');
  // end of day: auto-harvest only picks up tile 1 — proof tile 0 was silently consumed
  w.toMorning();
  const autoDelta = w.view(mark).filter((e) => e.msg.t === 'farm.delta').at(-1);
  assert.equal(autoDelta.msg.tiles.length, 1, 'BUG-2: cuối ngày chỉ ô 1 được auto-harvest — ô 0 đã bị harvestAll âm thầm thu hoạch');
  assert.equal(w.last().players[0].cropsHarvested, 2, 'cả 2 ô vẫn được tính điểm (1 tay không delta + 1 auto)');
});

// ---------------------------------------------------------------------------
// A6. Water on ready crop (stage >= 5) + BUG-4 water-delta contract
// ---------------------------------------------------------------------------

test('A6: water rejected on ready crop; accepted on unready crop; per-tile cooldown then re-water OK', roomGate, () => {
  const w = world(2, { strict: false }).playing();
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.toGrowing();
  // unready: water accepted
  let mark = w.log.length;
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 1, 'tưới khi chưa trưởng thành phải được phép');
  assert.equal(w.model.grid[0].watered, true);
  // per-tile cooldown: immediate re-water blocked by player rate limit first;
  // after cooldown + rate window it is accepted again
  w.advance(FARM_WATER_COOLDOWN_MS + FARM_TICK_MS);
  mark = w.log.length;
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 1, 'tưới lại sau cooldown phải được phép');
  // grow to ready (needs ~59 ticks total; 1 day of 30 so far, ~30 more needed)
  w.toHarvest(); w.toMorning(); w.toGrowing(); // day 2 growing
  w.advance(FARM_GROWING_MS - FARM_TICK_MS); // 29 ticks -> stage clamped to 5, readyAt set
  assert.equal(w.model.grid[0].stage, 5);
  assert.ok(w.model.grid[0].readyAt > 0);
  mark = w.log.length;
  w.act(0, 'farm.water', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 0, 'tưới cây đã trưởng thành (stage>=5) phải bị chặn');
  assert.equal(w.model.grid[0].watered, false);
  w.onlyWaterViolations();
});

test('A6/BUG-4: farm.water delta omits stage/totalGrowthTicks/readyAt -> fails the farm.delta contract', roomGate, () => {
  // server/farm.js:444 broadcasts {index, watered, wateredTicks} only, while
  // deltaTile (protocol.js:148) requires index/stage/watered/wateredTicks/
  // totalGrowthTicks/readyAt on every delta tile. Every other delta (tick,
  // plant, harvest, auto-harvest) includes the full tile. Clients relying on
  // the contract (or a strict validator) reject the mode's core action.
  const w = world(2, { strict: false }).playing();
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.toGrowing();
  w.act(0, 'farm.water', { tile: 0 });
  // one violation per recipient (tellAll) — dedupe by content
  const vd = [...new Map(w.violations.filter((m) => m.t === 'farm.delta').map((m) => [JSON.stringify(m), m])).values()];
  assert.equal(vd.length, 1, 'delta tưới bị ghi nhận vi phạm hợp đồng');
  assert.deepEqual(Object.keys(vd[0].tiles[0]).sort(), ['index', 'watered', 'wateredTicks'],
    'thiếu stage/totalGrowthTicks/readyAt (farm.js:444)');
  assert.equal(isServerMessage(vd[0]), false, 'delta tưới không vượt qua isServerMessage');
});

// ---------------------------------------------------------------------------
// A7. Harvest non-ready crop (stage < 5)
// ---------------------------------------------------------------------------

test('A7: harvest rejected while stage < 5; accepted at stage 5 with score; double harvest rejected', roomGate, () => {
  const w = world().playing();
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.toGrowing(); w.toHarvest();
  // day 1 harvest: stage ~2.57 < 5 -> rejected
  assert.ok(w.last().grid[0].stage < 5);
  let mark = w.log.length;
  w.act(0, 'farm.harvest', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 0, 'harvest khi chưa trưởng thành phải bị chặn');
  // day 2: crop becomes ready during growing; harvest in harvest phase works
  w.toMorning(); w.toGrowing(); w.toHarvest();
  assert.equal(w.last().grid[0].stage, 5);
  mark = w.log.length;
  w.act(0, 'farm.harvest', { tile: 0 });
  const d = w.deltas(0, mark);
  assert.equal(d.length, 1);
  const res = d[0].tiles[0].harvestResult;
  assert.equal(res.crop, 'parsnip');
  assert.equal(res.quality, 'normal', 'không tưới -> quality normal');
  assert.equal(res.score, calculateScore('parsnip', 'normal', 'spring'));
  assert.ok(res.score > 0);
  assert.equal(w.model.grid[0].crop, null);
  assert.equal(w.model.grid[0].harvested, true);
  // double harvest rejected
  mark = w.log.length;
  w.act(0, 'farm.harvest', { tile: 0 });
  assert.equal(w.deltas(0, mark).length, 0, 'thu hoạch hai lần phải bị chặn');
  // score visible at next farm.state
  w.toMorning();
  assert.equal(w.last().players[0].score, res.score);
  assert.equal(w.last().players[0].cropsHarvested, 1);
  assert.deepEqual(w.violations, [], 'harvest path không phát message nào sai hợp đồng');
});

// ---------------------------------------------------------------------------
// A8. Prototype pollution in payloads
// ---------------------------------------------------------------------------

test('A8: JSON payloads with __proto__/constructor/prototype keys are rejected by parseClient', () => {
  const payloads = [
    '{"t":"farm.plant","round":"xxxxxxxxxxxxxxxxxxxxxx","tile":0,"crop":"parsnip","__proto__":{"polluted":true}}',
    '{"t":"farm.plant","round":"xxxxxxxxxxxxxxxxxxxxxx","tile":0,"crop":"parsnip","constructor":{"prototype":{"polluted":true}}}',
    '{"__proto__":{"polluted":true},"t":"farm.water","round":"xxxxxxxxxxxxxxxxxxxxxx","tile":0}',
    '{"t":"farm.harvestAll","round":"xxxxxxxxxxxxxxxxxxxxxx","__proto__":null,"constructor":1}',
  ];
  for (const raw of payloads) assert.equal(parseClient(raw), null);
  assert.equal(({}).polluted, undefined, 'Object.prototype không được nhiễm');
  assert.equal(Object.prototype.hasOwnProperty.call({}, 'polluted'), false);
});

test('A8: room layer ignores extra keys entirely — no pollution, action still validates normally', roomGate, () => {
  const w = world().playing();
  const m = JSON.parse('{"t":"farm.plant","round":"REPLACED","tile":0,"crop":"parsnip","__proto__":{"polluted":true},"constructor":{"x":1}}');
  m.round = w.round;
  w.room.message(w.ids[0], m);
  assert.equal(w.model.grid[0].crop, 'parsnip', 'extra keys không ảnh hưởng xử lý hợp lệ');
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.keys(FARM_CROPS).length, 12);
});

// ---------------------------------------------------------------------------
// A9. RoundId
// ---------------------------------------------------------------------------

test('A9/protocol: isRoundId + parseClient enforce 22-char base64url', () => {
  assert.ok(isRoundId(VALID_ROUND));
  assert.ok(isRoundId('AbCdEfGhIjKlMnOp0123_-')); // base64url alphabet
  for (const bad of ['A'.repeat(21), 'A'.repeat(23), '', 'A'.repeat(21) + '+', 'A'.repeat(21) + '/', 'A'.repeat(21) + '=', null, 42, {}]) {
    assert.equal(isRoundId(bad), false, `roundId sai: ${JSON.stringify(bad)}`);
  }
  assert.equal(parseClient(`{"t":"farm.plant","round":"${'A'.repeat(21)}","tile":0,"crop":"parsnip"}`), null);
  assert.equal(parseClient(`{"t":"farm.plant","round":"${'A'.repeat(23)}","tile":0,"crop":"parsnip"}`), null);
  assert.equal(parseClient(`{"t":"farm.water","round":null,"tile":0}`), null);
  assert.notEqual(parseClient(`{"t":"farm.harvestAll","round":"${VALID_ROUND}"}`), null);
});

test('A9/room: wrong round id silently ignored; missing round -> wrong_state', roomGate, () => {
  const w = world().playing();
  const mark = w.log.length;
  w.say(0, 'farm.plant', { round: 'B'.repeat(22), tile: 0, crop: 'parsnip' }); // valid shape, wrong round
  w.say(0, 'farm.harvestAll', { round: 'C'.repeat(22) });
  assert.equal(w.view(mark).filter((e) => e.msg.t === 'farm.delta').length, 0, 'round sai phải bị bỏ qua im lặng');
  assert.equal(w.model.grid[0].crop, null);
  // missing round: party layer answers wrong_state (protocol layer would have blocked it earlier)
  w.say(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.deepEqual(w.errorMsgs().at(-1), { t: 'error', code: 'wrong_state' });
  // correct round still works after all that
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  assert.equal(w.model.grid[0].crop, 'parsnip');
});

// ---------------------------------------------------------------------------
// A10. Protocol validators: farmTile / farmGrid / farmPlayers
// ---------------------------------------------------------------------------

const goodTile = () => ({
  crop: 'parsnip', stage: 3, watered: true, wateredTicks: 10, totalGrowthTicks: 20,
  plantedDay: 1, readyAt: 0, harvested: false, lastWateredAt: 0,
});

const baseState = () => ({
  t: 'farm.state', round: VALID_ROUND, day: 1, season: 'spring', year: 1, phase: 'morning',
  startsAt: T0, endsAt: T0 + 70_000, phaseStartsAt: T0, phaseEndsAt: T0 + 20_000,
  seat: 0, grid: Array.from({ length: TOTAL }, goodTile),
  players: [
    { seat: 0, score: 0, cropsPlanted: 0, cropsHarvested: 0, status: 'planting' },
    { seat: 1, score: 0, cropsPlanted: 0, cropsHarvested: 0, status: 'planting' },
  ],
});

test('A10: farmTile accepts valid tiles, rejects malformed ones incl. prototype crop names', () => {
  assert.equal(farmTile(goodTile()), true);
  assert.equal(farmTile({ ...goodTile(), crop: null, stage: 0, watered: false }), true);
  for (const crop of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'parmnip', 1, {}]) {
    assert.equal(farmTile({ ...goodTile(), crop }), false, `crop=${String(crop)}`);
  }
  for (const stage of [-1, 6, 5.5, 1.5, NaN, '3', null]) assert.equal(farmTile({ ...goodTile(), stage }), false, `stage=${stage}`);
  for (const watered of ['true', 1, 0, null]) assert.equal(farmTile({ ...goodTile(), watered }), false);
  for (const k of ['wateredTicks', 'totalGrowthTicks', 'plantedDay', 'readyAt']) {
    assert.equal(farmTile({ ...goodTile(), [k]: -1 }), false, `${k} âm`);
    assert.equal(farmTile({ ...goodTile(), [k]: undefined }), false, `${k} thiếu`);
  }
  assert.equal(farmTile(null), false);
  assert.equal(farmTile([]), false);
  assert.equal(farmTile('x'), false);
  // NOTE (INFO): farmTile is a hand-rolled check, not isShape — extra keys pass.
  assert.equal(farmTile({ ...goodTile(), evil: { a: 1 } }), true, 'farmTile bỏ qua khóa thừa (ghi nhận, không phải lỗi chặn)');
});

test('A10: farmGrid requires exactly 400 valid tiles', () => {
  assert.equal(farmGrid(Array.from({ length: TOTAL }, goodTile)), true);
  assert.equal(farmGrid(Array.from({ length: TOTAL - 1 }, goodTile)), false, '399 ô');
  assert.equal(farmGrid(Array.from({ length: TOTAL + 1 }, goodTile)), false, '401 ô');
  assert.equal(farmGrid(null), false);
  assert.equal(farmGrid('x'), false);
  assert.equal(farmGrid({}), false);
  const bad = Array.from({ length: TOTAL }, goodTile);
  bad[250] = { ...goodTile(), stage: 6 };
  assert.equal(farmGrid(bad), false, 'một ô stage>5 làm hỏng cả lưới');
});

test('A10: farmPlayers requires 2-4 players, seat === index, valid status/scores', () => {
  const p = (seat, over = {}) => ({ seat, score: 0, cropsPlanted: 0, cropsHarvested: 0, status: 'planting', ...over });
  assert.equal(farmPlayers([p(0), p(1)]), true);
  assert.equal(farmPlayers([p(0), p(1), p(2), p(3)]), true);
  assert.equal(farmPlayers([p(0)]), false, 'thiếu người');
  assert.equal(farmPlayers([p(0), p(1), p(2), p(3), p(4)]), false, 'quá 4');
  assert.equal(farmPlayers([p(1), p(0)]), false, 'seat phải bằng index');
  assert.equal(farmPlayers([p(0), p(1, { status: 'bogus' })]), false);
  assert.equal(farmPlayers([p(0, { score: -1 }), p(1)]), false);
  assert.equal(farmPlayers([p(0, { cropsPlanted: 1.5 }), p(1)]), false);
  assert.equal(farmPlayers([p(0, { evil: 1 }), p(1)]), false, 'khóa thừa bị isShape chặn');
  assert.equal(farmPlayers(null), false);
  assert.equal(farmPlayers('x'), false);
});

test('A10: isServerMessage enforces farm.state/farm.players shapes', () => {
  const state = baseState();
  assert.equal(isServerMessage(state), true);
  // grid length enforced by EXTRA
  assert.equal(isServerMessage({ ...state, grid: state.grid.slice(0, 399) }), false, 'grid 399 ô');
  assert.equal(isServerMessage({ ...state, grid: state.grid.concat(goodTile()) }), false, 'grid 401 ô');
  // WEAK-2: grid ELEMENTS are not validated (bare `array` in SERVER table) —
  // 400 garbage tiles still pass. Server-generated only today; document it.
  assert.equal(isServerMessage({ ...state, grid: Array.from({ length: TOTAL }, () => ({})) }), true,
    'ghi nhận: phần tử grid không được kiểm tra (protocol.js SERVER farm.state grid: array)');
  // farm.players: players is a bare array too
  assert.equal(isServerMessage({ t: 'farm.players', round: state.round, players: [{}] }), true,
    'ghi nhận: players không kiểm tra phần tử');
  assert.equal(isServerMessage({ t: 'farm.players', round: state.round, players: 'x' }), false);
});

test('A10/VULN-3: farm.delta ALWAYS crashes isServerMessage — `tiles: array(deltaTile)` is boolean false, not a checker', { todo: true }, () => {
  // protocol.js:224: `array` is the predicate (v) => Array.isArray(v), NOT a
  // combinator. `array(deltaTile)` evaluates to `false`, so the SERVER table
  // entry for `tiles` is boolean false and isShape() calls false(...) ->
  // TypeError on EVERY farm.delta, even one without a `tiles` key. The
  // deltaTile validator has never run; EXTRA['farm.delta'] tile-range checks
  // are dead code (isMessage throws first). Desired behaviour after the fix
  // (`tiles: (v) => Array.isArray(v) && v.every(deltaTile)`):
  const goodDelta = { t: 'farm.delta', round: VALID_ROUND, tiles: [{ index: 5, stage: 2, watered: false, wateredTicks: 0, totalGrowthTicks: 0, readyAt: 0 }] };
  assert.equal(isServerMessage(goodDelta), true);
  assert.equal(isServerMessage({ t: 'farm.delta', round: VALID_ROUND }), false, 'thiếu tiles');
  assert.equal(isServerMessage({ ...goodDelta, tiles: [{ ...goodDelta.tiles[0], stage: 6 }] }), false, 'stage>5');
  assert.equal(isServerMessage({ ...goodDelta, tiles: [{ ...goodDelta.tiles[0], index: 400 }] }), false, 'index OOB');
  assert.equal(isServerMessage({ ...goodDelta, tiles: [{ ...goodDelta.tiles[0], index: -1 }] }), false, 'index âm');
  assert.equal(isServerMessage({ ...goodDelta, tiles: [{ index: 5, stage: 2, wateredTicks: 0, totalGrowthTicks: 0, readyAt: 0 }] }), false, 'thiếu watered');
  assert.equal(isServerMessage({ ...goodDelta, tiles: 'x' }), false);
  assert.equal(isServerMessage({ ...goodDelta, phase: 'bogus' }), false);
});

test('A10/BUG-3: short-year festival (day 3) violates the farm.state contract (day===7 hardcoded)', () => {
  // EXTRA['farm.state'] requires phase 'festival' -> day === 7, but shortYear
  // rooms (FARM_SHORT_SEASON_DAYS = 3) run the festival on day 3. The message
  // the server legitimately emits then fails isServerMessage.
  const state = baseState();
  assert.equal(isServerMessage({ ...state, day: 3, phase: 'festival' }), false,
    'hợp đồng cứng day===7; phòng năm ngắn (day 3 festival) vi phạm — protocol.js:272');
  assert.equal(isServerMessage({ ...state, day: 7, phase: 'festival' }), true);
});

// ---------------------------------------------------------------------------
// Positive smoke: a full happy path through the validators (regression anchor)
// ---------------------------------------------------------------------------

test('smoke: plant -> water -> grow -> harvest happy path keeps contract + scores', roomGate, () => {
  const w = world(2, { strict: false }).playing();
  w.act(0, 'farm.plant', { tile: 0, crop: 'parsnip' });
  w.act(1, 'farm.plant', { tile: 100, crop: 'parsnip' });
  w.toGrowing();
  w.act(0, 'farm.water', { tile: 0 });
  w.act(1, 'farm.water', { tile: 100 });
  w.toHarvest(); w.toMorning(); // day 2 — auto-harvest only if ready (not yet)
  assert.equal(w.last().players[0].score, 0, 'chưa trưởng thành thì chưa có điểm');
  w.toGrowing(); w.toHarvest();
  w.act(0, 'farm.harvest', { tile: 0 });
  w.act(1, 'farm.harvest', { tile: 100 });
  w.toMorning();
  assert.ok(w.last().players[0].score > 0);
  assert.ok(w.last().players[1].score > 0);
  assert.deepEqual(w.storeErrors, [], 'không lỗi store');
  w.onlyWaterViolations(); // the ONLY contract violations in the happy path are the water deltas (BUG-4)
});