import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom } from '../server/room.js';
import { openStore } from '../server/store.js';
import { isServerMessage } from '../shared/protocol.js';
import {
  COUNTDOWN_MS, DRAW_MS, LATE_MS, LOBBY_TTL_MS, OFFLINE_DONE_WAIT_MS, REMATCH_MS, REVEAL_KEEP_MS,
} from '../shared/config.js';

const T0 = 1_000_000;
const CODE = 'ABCDEFGH';
const PROMPTS = [1, 2, 3].map((n) => ({ id: `p-${n}`, layouts: [2, 3, 4], vi: `Đề ${n}`, en: `Prompt ${n}` }));
const stroke = (x) => ({ c: 1, w: 1, p: [x, x, x + 1, x + 1] });
const bigStroke = (x) => ({ c: 1, w: 1, p: Array.from({ length: 60 }, () => x) });

// Đồng hồ giả, store thật trong RAM, và mọi message gửi ra đều bị kiểm tra ngay.
function world(n) {
  let time = T0;
  let seed = 7;
  const timers = new Map();
  let timerId = 0;
  const store = openStore(':memory:');
  const w = {
    store, timers, exits: [], errors: [], closed: 0, log: [],
    ids: Array.from({ length: n }, () => store.createPlayer(T0).playerId),
    get time() { return time; },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        timers.delete(next[0]);
        time = next[1].at;
        next[1].fn();
      }
      time = end;
    },
    // Đồng hồ chạy nhưng timer bị trễ (event loop bận).
    lag(ms) { time += ms; },
    open(opts) {
      w.room = createRoom({
        store, prompts: PROMPTS,
        now: () => time,
        setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: time + ms }); return timerId; },
        clearTimeout: (id) => timers.delete(id),
        random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
        send(id, msg) {
          assert.ok(isServerMessage(msg), `message sai hợp đồng: ${JSON.stringify(msg)}`);
          w.log.push({ id, msg: structuredClone(msg) });
        },
        onExit: (id, since) => w.exits.push([id, since]),
        onClose: () => w.closed++,
        onError: (e) => w.errors.push(e.message),
        randomBytes: (k) => crypto.getRandomValues(Buffer.alloc(k)),
      }, opts);
      return w;
    },
    got: (id, t) => w.log.filter((e) => e.id === id && (!t || e.msg.t === t)).map((e) => e.msg),
    last: (id, t) => w.got(id, t).at(-1),
    say: (id, t, rest = {}) => w.room.message(id, { t, ...rest }),
    // Gửi kèm round hiện tại của người đó.
    act: (id, t, rest = {}) => w.say(id, t, { round: w.last(id, 'round').round, ...rest }),
    set: (id, i, op) => w.act(id, 'draw.set', { i, op }),
    seat: (id) => w.last(id, 'round').seat,
    statuses: (id) => w.last(id, 'peers').seats.map((s) => s.status),
    statusOf: (id, other) => w.last(id, 'peers').seats.find((s) => s.seat === w.seat(other)).status,
    pieceOf: (id, other) => w.last(id, 'reveal').pieces[w.seat(other)],
    allDone: (ids = w.ids) => ids.forEach((id) => w.act(id, 'done', { value: true })),
    gone() { // không còn phòng, không còn timer
      assert.equal(w.closed, 1);
      assert.equal(w.room.state, 'closed');
      assert.equal(timers.size, 0);
    },
  };
  return w;
}

const queued = (n) => {
  const w = world(n);
  return w.open({ players: w.ids.map((id, i) => ({ id, since: T0 - 1000 * (i + 1) })) });
};
const drawing = (n) => { const w = queued(n); w.advance(COUNTDOWN_MS); return w; };
const revealed = (n) => { const w = drawing(n); w.allDone(); return w; };
const lobby = (n) => {
  const w = world(n);
  w.open({ players: [{ id: w.ids[0] }], code: CODE });
  w.ids.slice(1).forEach((id) => assert.equal(w.room.join(id), true));
  return w;
};
// Người cuối trong ids là người chơi lẻ. Nửa đã lưu do ids[0] vẽ, hoặc là hình mẫu.
const HALF_OPS = [bigStroke(777), bigStroke(777), bigStroke(777)];
const solo = ({ seeded = false } = {}) => {
  const w = world(3);
  const [author, other, me] = w.ids;
  if (seeded) w.store.seedHalves([{ prompt: 'p-2', side: 0, ops: HALF_OPS }]);
  else {
    w.source = 's'.repeat(22);
    w.store.savePicture({ id: w.source, layout: 2, promptId: 'p-2', pieces: [
      { playerId: author, kind: 'live', ops: HALF_OPS }, { playerId: other, kind: 'live', ops: [] },
    ] }, T0);
    assert.ok(w.store.saveHalf(w.source, author));
  }
  Object.assign(w, { author, me });
  return w.open({ players: [{ id: me }], half: w.store.chooseHalf(me) });
};

// --- Đếm ngược và chốt danh sách ---

for (const n of [2, 3, 4]) {
  test(`phòng ${n}: đếm ngược 3s, vẽ 40s, đóng 1.5s, reveal, hết hạn`, () => {
    const w = queued(n);
    assert.equal(w.room.state, 'starting');
    for (const id of w.ids) assert.deepEqual(w.got(id), [{ t: 'matched', mode: 'puzzle', count: n, startsAt: T0 + COUNTDOWN_MS }]);
    w.advance(COUNTDOWN_MS - 1);
    assert.equal(w.room.state, 'starting');
    w.advance(1);
    assert.equal(w.room.state, 'drawing');
    const rounds = w.ids.map((id) => w.last(id, 'round'));
    assert.deepEqual(rounds.map((r) => r.seat).sort(), [0, 1, 2, 3].slice(0, n));
    assert.equal(new Set(rounds.map((r) => r.round + r.prompt.vi)).size, 1);
    for (const r of rounds) {
      assert.deepEqual([r.layout, r.partner, r.startsAt, r.endsAt], [n, 'live', w.time, w.time + DRAW_MS]);
    }
    w.ids.forEach((id, i) => w.set(id, 0, stroke(100 + i)));
    w.advance(DRAW_MS - 1);
    assert.equal(w.room.state, 'drawing');
    w.advance(1);
    assert.equal(w.room.state, 'closing');
    w.advance(LATE_MS);
    assert.equal(w.room.state, 'closing');
    w.advance(1);
    assert.equal(w.room.state, 'reveal');
    for (const id of w.ids) {
      assert.equal(w.last(id, 'reveal').seat, w.seat(id));
      w.ids.forEach((other, i) => assert.deepEqual(w.pieceOf(id, other), { seat: w.seat(other), kind: 'live', ops: [stroke(100 + i)] }));
    }
    assert.equal(w.store.getPicture(rounds[0].round, null).layout, n);
    w.advance(REVEAL_KEEP_MS);
    for (const id of w.ids) assert.deepEqual(w.last(id), { t: 'idle', reason: 'expired' });
    assert.deepEqual(w.exits, w.ids.map((id) => [id, undefined]));
    w.gone();
  });

  test(`phòng ${n}: không ai nhận gì về nét của người khác trước reveal`, () => {
    const w = drawing(n);
    w.ids.forEach((id, i) => { w.set(id, 0, stroke(501 + 10 * i)); w.set(id, 5, stroke(501 + 10 * i)); });
    w.room.detach(w.ids[0]);
    w.room.attach(w.ids[0]);
    w.act(w.ids[0], 'done', { value: true });
    w.advance(DRAW_MS);
    w.room.attach(w.ids[1]);
    assert.ok(!w.log.some((e) => e.msg.t === 'reveal'));
    for (const { id, msg } of w.log) {
      assert.ok(['matched', 'round', 'peers', 'error'].includes(msg.t));
      w.ids.forEach((other, i) => {
        if (other !== id) assert.ok(!JSON.stringify(msg).includes(`${501 + 10 * i},`));
      });
    }
  });

  test(`phòng ${n}: một người rời giữa vòng, layout giữ nguyên, mảnh có nhãn left`, () => {
    const w = drawing(n);
    const [gone, ...rest] = w.ids;
    w.set(gone, 0, stroke(5));
    w.say(gone, 'room.leave');
    assert.deepEqual(w.last(gone), { t: 'idle', reason: 'cancelled' });
    assert.deepEqual(w.exits, [[gone, undefined]]);
    assert.equal(w.statusOf(rest[0], gone), 'left');
    assert.equal(w.room.state, 'drawing');
    const before = w.log.length;
    w.set(gone, 1, stroke(6)); // đã rời thì không vẽ, không quay lại được
    w.room.attach(gone);
    assert.equal(w.log.length, before);
    w.advance(DRAW_MS + LATE_MS + 1);
    assert.equal(w.last(rest[0], 'reveal').layout, n);
    assert.deepEqual(w.pieceOf(rest[0], gone), { seat: w.seat(gone), kind: 'left', ops: [stroke(5)] });
    assert.equal(w.got(gone, 'reveal').length, 0);
  });

  test(`phòng ${n}: tất cả rời thì hủy vòng, không lưu`, () => {
    const w = drawing(n);
    const { round } = w.last(w.ids[0], 'round');
    w.ids.forEach((id) => w.say(id, 'room.leave'));
    assert.equal(w.store.getPicture(round, null), null);
    w.gone();
  });

  test(`phòng ${n}: chỉ còn 1 người vẫn chơi đến reveal`, () => {
    const w = drawing(n);
    w.ids.slice(1).forEach((id) => w.say(id, 'room.leave'));
    assert.equal(w.room.state, 'drawing');
    w.advance(DRAW_MS + LATE_MS + 1);
    assert.equal(w.room.state, 'reveal');
    assert.equal(w.last(w.ids[0], 'reveal').layout, n);
  });
}

test('chốt danh sách khi hết đếm ngược: chỉ người còn kết nối', () => {
  const w = queued(4);
  const [a, b, c, d] = w.ids;
  w.room.detach(a);
  w.room.detach(b);
  w.advance(1000);
  w.room.attach(a); // kịp quay lại
  assert.equal(w.last(a).t, 'matched');
  w.say(c, 'room.leave');
  assert.equal(w.last(d, 'matched').count, 3);
  w.advance(COUNTDOWN_MS - 1000);
  assert.equal(w.last(a, 'round').layout, 2);
  assert.deepEqual(w.got(b, 'round'), []);
  assert.deepEqual(w.exits, [[c, undefined], [b, undefined]]);
});

test('chốt còn 1 người: về hàng đợi, giữ mốc chờ, không nhận idle', () => {
  const w = queued(2);
  w.room.detach(w.ids[1]);
  w.advance(COUNTDOWN_MS);
  assert.deepEqual(w.exits, [[w.ids[1], undefined], [w.ids[0], T0 - 1000]]);
  assert.deepEqual(w.got(w.ids[0], 'idle'), []);
  w.gone();
});

test('đếm ngược chỉ còn 1 vì người kia rời: về hàng đợi ngay', () => {
  const w = queued(2);
  w.say(w.ids[0], 'queue.leave');
  assert.deepEqual(w.exits, [[w.ids[0], undefined], [w.ids[1], T0 - 2000]]);
  w.gone();
});

test('mọi người mất kết nối khi đếm ngược: phòng biến mất', () => {
  const w = queued(3);
  w.ids.forEach((id) => w.room.detach(id));
  w.advance(COUNTDOWN_MS);
  assert.equal(w.exits.length, 3);
  w.gone();
});

// --- Nét vẽ ---

test('nét muộn: nhận đúng mốc 1.5s, bỏ sau đó, kể cả khi timer bị trễ', () => {
  const w = drawing(2);
  const [a, b] = w.ids;
  w.advance(DRAW_MS + LATE_MS);
  w.set(a, 0, stroke(1));
  w.lag(1);
  w.set(a, 1, stroke(2));
  w.act(b, 'draw.sync', { ops: [stroke(3)] });
  w.act(a, 'draw.final');
  w.act(b, 'draw.final');
  assert.equal(w.room.state, 'closing');
  w.advance(0);
  assert.deepEqual(w.pieceOf(b, a).ops, [stroke(1)]);
  assert.deepEqual(w.pieceOf(a, b).ops, []);
  w.set(a, 1, stroke(2)); // sau reveal
  w.room.attach(b);
  assert.deepEqual(w.pieceOf(b, a).ops, [stroke(1)]);
  assert.deepEqual([...w.got(a, 'error'), ...w.got(b, 'error')], []);
});

test('đủ draw.final thì reveal ngay; final sớm vẫn tính; vẽ thêm thì cần final lại', () => {
  const w = drawing(3);
  const [a, b, c] = w.ids;
  w.advance(DRAW_MS - 5);
  w.act(a, 'draw.final'); // đồng hồ client chạy nhanh vài ms
  w.act(b, 'draw.final');
  w.act(b, 'draw.sync', { ops: [stroke(9)] });
  w.advance(5);
  w.act(c, 'draw.final');
  assert.equal(w.room.state, 'closing');
  w.act(b, 'draw.final');
  assert.equal(w.room.state, 'reveal');
  assert.deepEqual(w.pieceOf(a, b).ops, [stroke(9)]);
});

test('closing: người chưa final mà mất kết nối thì đợi hết 1.5s, rời thì không đợi', () => {
  const w = drawing(3);
  const [a, b, c] = w.ids;
  w.advance(DRAW_MS);
  w.act(a, 'draw.final');
  w.act(b, 'draw.final');
  w.room.detach(c);
  assert.equal(w.room.state, 'closing');
  w.room.attach(c);
  assert.equal(w.last(c, 'round').round, w.last(a, 'round').round);
  w.say(c, 'room.leave');
  assert.equal(w.room.state, 'reveal');
});

test('set, trim, sync; op sai trả bad_op và giữ nguyên mảnh', () => {
  const w = drawing(2);
  const [a, b] = w.ids;
  w.set(a, 0, stroke(1));
  w.set(a, 1, { clear: 1 });
  w.act(a, 'draw.trim', { n: 1 });
  w.set(a, 1, stroke(2));
  w.set(a, 1, stroke(3)); // ghi đè
  assert.equal(w.got(a, 'error').length, 0);
  w.set(a, 5, stroke(4)); // cách quãng
  w.set(a, 2, { c: 99, w: 0, p: [1, 1] });
  w.act(a, 'draw.trim', { n: 9 });
  assert.deepEqual(w.got(a, 'error'), Array(3).fill({ t: 'error', code: 'bad_op' }));
  w.act(b, 'draw.sync', { ops: [stroke(7), { bad: 1 }, stroke(8)] });
  assert.equal(w.got(b, 'error').length, 0);
  w.allDone();
  assert.deepEqual(w.pieceOf(a, a).ops, [stroke(1), stroke(3)]);
  assert.deepEqual(w.pieceOf(a, b).ops, [stroke(7), stroke(8)]);
});

test('message sai round bị bỏ, sai trạng thái trả wrong_state', () => {
  const w = drawing(2);
  const [a, b] = w.ids;
  const old = { round: 'x'.repeat(22) };
  const before = w.log.length;
  w.say(a, 'draw.set', { ...old, i: 0, op: stroke(1) });
  w.say(a, 'draw.trim', { ...old, n: 0 });
  w.say(a, 'draw.sync', { ...old, ops: [stroke(1)] });
  w.say(a, 'draw.final', old);
  w.say(a, 'done', { ...old, value: true });
  w.say(a, 'rematch', old);
  w.act(a, 'rematch');
  assert.equal(w.log.length, before);
  w.say(a, 'room.start');
  w.say(b, 'queue.join');
  assert.deepEqual([w.last(a), w.last(b)], Array(2).fill({ t: 'error', code: 'wrong_state' }));
  w.allDone();
  assert.deepEqual(w.pieceOf(a, a).ops, []);
});

// --- Done, mất kết nối, nối lại ---

test('done bật rồi tắt; mọi người cùng done thì reveal ngay', () => {
  const w = drawing(3);
  const [a, b, c] = w.ids;
  w.act(a, 'done', { value: true });
  w.act(b, 'done', { value: true });
  assert.equal(w.statusOf(c, a), 'done');
  w.act(a, 'done', { value: false });
  assert.equal(w.statusOf(c, a), 'drawing');
  w.act(c, 'done', { value: true });
  assert.equal(w.room.state, 'drawing');
  w.act(a, 'done', { value: true });
  assert.equal(w.room.state, 'reveal');
  assert.equal(w.got(a, 'reveal').length, 1);
});

test('done: người cuối chưa xong mà rời thì reveal ngay', () => {
  const w = drawing(3);
  w.allDone(w.ids.slice(1));
  w.say(w.ids[0], 'room.leave');
  assert.equal(w.room.state, 'reveal');
});

test('done: người mất kết nối được đợi đúng 10s', () => {
  const w = drawing(3);
  const [a, b, c] = w.ids;
  w.room.detach(c);
  assert.equal(w.statusOf(a, c), 'offline');
  w.advance(4000);
  w.allDone([a, b]);
  w.advance(OFFLINE_DONE_WAIT_MS - 4001);
  assert.equal(w.room.state, 'drawing');
  w.advance(1);
  assert.equal(w.room.state, 'reveal');
  w.room.attach(c); // về trễ vẫn xem được
  assert.equal(w.last(c).t, 'reveal');
});

test('done: quay lại trong 10s thì được vẽ tiếp; mất kết nối quá 10s từ trước thì không đợi thêm', () => {
  const w = drawing(2);
  const [a, b] = w.ids;
  w.room.detach(b);
  w.act(a, 'done', { value: true });
  w.advance(9000);
  w.room.attach(b);
  w.advance(9000);
  assert.equal(w.room.state, 'drawing');
  w.act(a, 'done', { value: false });
  w.room.detach(b);
  w.advance(11_000);
  w.act(a, 'done', { value: true });
  assert.equal(w.room.state, 'reveal');
});

test('done: mất kết nối lần hai được đợi lại từ đầu', () => {
  const w = drawing(2);
  const [a, b] = w.ids;
  w.room.detach(b);
  w.advance(5000);
  w.room.attach(b);
  w.advance(10_000);
  w.room.detach(b);
  w.act(a, 'done', { value: true });
  w.advance(OFFLINE_DONE_WAIT_MS - 1);
  assert.equal(w.room.state, 'drawing');
  w.advance(1);
  assert.equal(w.room.state, 'reveal');
});

test('timer đợi người mất kết nối được dọn khi reveal hoặc khi mọi người rời', () => {
  for (const leaveAll of [false, true]) {
    const w = drawing(2);
    const [a, b] = w.ids;
    w.advance(DRAW_MS - 1000);
    w.room.detach(b);
    w.act(a, 'done', { value: true });
    assert.equal(w.timers.size, 2);
    if (leaveAll) {
      w.ids.forEach((id) => w.say(id, 'room.leave'));
      w.gone();
    } else {
      w.advance(1000 + LATE_MS + 1);
      assert.equal(w.room.state, 'reveal');
      assert.equal(w.timers.size, 1); // chỉ còn hạn 5 phút
    }
  }
});

test('mọi người mất kết nối: vòng vẫn chạy, vẫn lưu, dọn sau 5 phút', () => {
  const w = drawing(2);
  const { round } = w.last(w.ids[0], 'round');
  w.ids.forEach((id) => w.room.detach(id));
  w.advance(DRAW_MS - 1);
  assert.equal(w.room.state, 'drawing');
  w.advance(LATE_MS + 2);
  assert.equal(w.room.state, 'reveal');
  assert.ok(w.store.getPicture(round, null));
  w.advance(REVEAL_KEEP_MS);
  w.gone();
});

test('nối lại giữa vòng: nhận lại round kèm nét của chính mình, vẽ tiếp được', () => {
  const w = drawing(4);
  const [a, b] = w.ids;
  const first = w.last(a, 'round');
  w.set(a, 0, stroke(1));
  w.set(b, 0, stroke(2));
  w.room.detach(a);
  w.advance(20_000);
  w.room.attach(a);
  assert.deepEqual(w.last(a, 'round'), { ...first, ops: [stroke(1)] });
  assert.deepEqual(w.statuses(b), Array(4).fill('drawing'));
  w.set(a, 1, stroke(3));
  w.allDone();
  assert.deepEqual(w.pieceOf(b, a).ops, [stroke(1), stroke(3)]);
});

// --- Rematch ---

test('rematch cả 2: đếm ngược ngay, đổi vị trí, đề mới, round mới; nét cũ và phiếu trùng bị bỏ', () => {
  const w = revealed(2);
  const [a, b] = w.ids;
  const first = w.ids.map((id) => w.last(id, 'round'));
  w.act(a, 'rematch');
  w.act(a, 'rematch');
  assert.deepEqual(w.got(b, 'rematch'), [{ t: 'rematch', votes: 1, of: 2, deadline: w.time + REMATCH_MS }]);
  w.act(b, 'rematch');
  assert.equal(w.room.state, 'starting');
  w.advance(COUNTDOWN_MS);
  w.ids.forEach((id, i) => {
    const r = w.last(id, 'round');
    assert.equal(r.seat, 1 - first[i].seat);
    assert.notEqual(r.round, first[i].round);
    assert.notDeepEqual(r.prompt, first[i].prompt);
  });
  w.say(a, 'draw.set', { round: first[0].round, i: 0, op: stroke(1) });
  w.allDone();
  assert.deepEqual(w.pieceOf(b, a).ops, []);
  assert.ok(w.store.getPicture(first[0].round, null));
});

test('rematch 4 còn 3: người không bỏ phiếu bị báo, layout 3, không ai giữ seat cũ', () => {
  const w = revealed(4);
  const [a, b, c, d] = w.ids;
  const old = [a, b, c].map((id) => w.seat(id));
  [a, b, c].forEach((id) => w.act(id, 'rematch'));
  w.advance(REMATCH_MS - 1);
  assert.equal(w.room.state, 'reveal');
  w.advance(1);
  assert.equal(w.room.state, 'starting');
  assert.deepEqual(w.last(d), { t: 'idle', reason: 'rematch_missed' });
  w.advance(COUNTDOWN_MS);
  [a, b, c].forEach((id, i) => {
    assert.equal(w.last(id, 'round').layout, 3);
    assert.notEqual(w.seat(id), old[i]);
  });
});

test('không ai giữ seat cũ qua nhiều lần rematch ở mọi cỡ phòng', () => {
  for (const n of [2, 3, 4]) {
    const w = revealed(n);
    for (let k = 0; k < 30; k++) {
      const old = w.ids.map((id) => w.seat(id));
      w.ids.forEach((id) => w.act(id, 'rematch'));
      w.advance(COUNTDOWN_MS);
      w.ids.forEach((id, i) => assert.notEqual(w.seat(id), old[i]));
      w.allDone();
    }
  }
});

test('rematch còn 1 phiếu: chỉ xóa phiếu, mọi người xem tiếp tới hết 5 phút', () => {
  const w = revealed(4);
  const [a, b] = w.ids;
  w.advance(60_000);
  w.act(a, 'rematch');
  w.advance(REMATCH_MS);
  for (const id of [a, b]) assert.deepEqual([w.last(id).t, w.last(id).votes, w.last(id).of], ['rematch', 0, 4]);
  assert.deepEqual(w.exits, []);
  assert.equal(w.room.state, 'reveal');
  w.act(b, 'rematch'); // cửa sổ mới
  assert.deepEqual(w.last(b), { t: 'rematch', votes: 1, of: 4, deadline: w.time + REMATCH_MS });
  w.advance(REMATCH_MS);
  w.advance(REVEAL_KEEP_MS - 60_000 - 2 * REMATCH_MS - 1);
  assert.equal(w.room.state, 'reveal');
  w.advance(1);
  w.gone();
});

test('rematch: rời lúc bỏ phiếu thì xét lại ngay', () => {
  const w = revealed(3);
  const [a, b, c] = w.ids;
  w.act(a, 'rematch');
  w.act(b, 'rematch');
  w.say(c, 'room.leave');
  assert.equal(w.room.state, 'starting');

  const v = revealed(2);
  v.act(v.ids[0], 'rematch');
  v.say(v.ids[1], 'room.leave');
  assert.deepEqual([v.last(v.ids[0]).votes, v.room.state], [0, 'reveal']);

  const u = revealed(3);
  u.act(u.ids[0], 'rematch');
  u.say(u.ids[0], 'room.leave'); // người duy nhất bỏ phiếu rời: đóng cửa sổ
  assert.equal(u.last(u.ids[1]).votes, 0);
  u.advance(REMATCH_MS);
  assert.equal(u.room.state, 'reveal');
});

test('rematch: nối lại thấy phiếu; mất kết nối lúc đếm ngược làm còn 1 thì rematch_failed', () => {
  const w = revealed(2);
  const [a, b] = w.ids;
  w.act(a, 'rematch');
  w.room.detach(b);
  w.room.attach(b);
  assert.deepEqual(w.got(b).slice(-2).map((m) => m.t), ['reveal', 'rematch']);
  w.act(b, 'rematch');
  w.room.detach(b);
  w.advance(COUNTDOWN_MS);
  assert.deepEqual(w.last(a), { t: 'idle', reason: 'rematch_failed' });
  assert.deepEqual(w.exits, [[b, undefined], [a, undefined]]);
  w.gone();
});

test('rematch: phiếu mở sát hạn 5 phút vẫn đủ 15s', () => {
  const w = revealed(2);
  w.advance(REVEAL_KEEP_MS - 1);
  w.act(w.ids[0], 'rematch');
  w.advance(REMATCH_MS - 1);
  assert.equal(w.room.state, 'reveal');
  w.advance(1);
  w.gone();
});

test('rematch: vừa chặn nhau thì không vào chung vòng mới', () => {
  const w = revealed(3);
  const [a, b, c] = w.ids;
  assert.ok(w.store.block(w.last(a, 'round').round, c, w.seat(a)));
  w.ids.forEach((id) => w.act(id, 'rematch'));
  assert.deepEqual(w.last(c), { t: 'idle', reason: 'rematch_failed' });
  w.advance(COUNTDOWN_MS);
  assert.deepEqual([a, b].map((id) => w.last(id, 'round').layout), [2, 2]);

  const v = revealed(2);
  assert.ok(v.store.block(v.last(v.ids[0], 'round').round, v.ids[0], v.seat(v.ids[1])));
  v.ids.forEach((id) => v.act(id, 'rematch'));
  assert.deepEqual([v.room.state, v.exits], ['reveal', []]);
});

// --- Nửa đã lưu ---

test('nửa đã lưu: vẽ ngay bên còn lại, biết là saved, không thấy nét trước reveal, không rematch', () => {
  const w = solo();
  assert.equal(w.room.state, 'drawing');
  assert.deepEqual(w.got(w.me).map((m) => m.t), ['round', 'peers']);
  const r = w.last(w.me, 'round');
  assert.deepEqual([r.partner, r.layout, r.seat, r.prompt.en], ['saved', 2, 1, 'Prompt 2']);
  assert.deepEqual(w.last(w.me, 'peers').seats, [{ seat: 1, status: 'drawing' }]);
  w.room.attach(w.me);
  assert.ok(!JSON.stringify(w.log).includes('777'));
  w.set(w.me, 0, stroke(1));
  w.allDone([w.me]);
  assert.deepEqual(w.last(w.me, 'reveal').pieces, [
    { seat: 0, kind: 'saved', ops: HALF_OPS }, { seat: 1, kind: 'live', ops: [stroke(1)] },
  ]);
  w.act(w.me, 'rematch');
  assert.deepEqual(w.last(w.me), { t: 'error', code: 'wrong_state' });
  w.say(w.me, 'room.leave');
  w.gone();
});

test('hình mẫu: partner và kind là seed; rời giữa vòng thì hủy', () => {
  const w = solo({ seeded: true });
  assert.equal(w.last(w.me, 'round').partner, 'seed');
  w.allDone([w.me]);
  assert.equal(w.last(w.me, 'reveal').pieces[0].kind, 'seed');

  const v = solo({ seeded: true });
  v.say(v.me, 'room.leave');
  assert.equal(v.store.getPicture(v.got(v.me, 'round')[0].round, null), null);
  v.gone();
});

for (const broken of [false, true]) {
  test(`nửa bị gỡ giữa vòng: chơi tiếp, reveal là removed (store ${broken ? 'lỗi' : 'tốt'})`, () => {
    const w = solo();
    const before = w.log.length;
    w.room.pieceRemoved(w.store.removePiece(w.source, w.author));
    assert.equal(w.log.length, before);
    w.room.attach(w.me);
    assert.equal(w.last(w.me, 'round').partner, 'saved');
    if (broken) w.store.savePicture = () => { throw new Error('đĩa đầy'); };
    w.allDone([w.me]);
    assert.deepEqual(w.last(w.me, 'reveal').pieces[0], { seat: 0, kind: 'removed', ops: [] });
  });

  test(`nửa bị gỡ khi đang xem reveal: nhận reveal mới (store ${broken ? 'lỗi' : 'tốt'})`, () => {
    const w = solo();
    if (broken) w.store.savePicture = () => { throw new Error('đĩa đầy'); };
    w.allDone([w.me]);
    assert.equal(w.last(w.me, 'reveal').pieces[0].kind, 'saved');
    w.room.pieceRemoved(w.store.removePiece(w.source, w.author));
    assert.equal(w.got(w.me, 'reveal').length, 2);
    assert.deepEqual(w.last(w.me, 'reveal').pieces[0], { seat: 0, kind: 'removed', ops: [] });
  });
}

// --- Reveal và store ---

test('gỡ mảnh khi đang xem reveal: cả phòng thấy ngay, nối lại cũng vậy; phòng khác không bị gửi', () => {
  const w = revealed(3);
  const [a, b, c] = w.ids;
  const { round } = w.last(a, 'round');
  w.room.pieceRemoved({ pictureIds: ['z'.repeat(22)], savedHalfId: null });
  assert.equal(w.got(a, 'reveal').length, 1);
  w.room.detach(c);
  w.room.pieceRemoved(w.store.removePiece(round, a));
  w.room.attach(c);
  for (const id of w.ids) assert.deepEqual(w.pieceOf(id, a), { seat: w.seat(a), kind: 'removed', ops: [] });
  assert.equal(w.got(b, 'reveal').length, 2);
});

test('nối lại ở reveal thấy trạng thái nửa mới nhất; tranh bị báo cáo vẫn xem được trong phòng', () => {
  const w = drawing(2);
  const [a, b] = w.ids;
  [0, 1, 2].forEach((i) => w.set(a, i, bigStroke(i)));
  w.allDone();
  const { round } = w.last(a, 'round');
  assert.deepEqual([w.last(a, 'reveal').half, w.last(b, 'reveal').half], ['can_save', 'none']);
  w.store.saveHalf(round, a);
  w.room.attach(a);
  assert.equal(w.last(a, 'reveal').half, 'saved');
  w.store.report(round, b, w.seat(a), 'other', w.time);
  w.room.attach(b);
  assert.equal(w.got(b, 'reveal').length, 2);
});

test('lưu lỗi: vẫn reveal từ RAM, nhãn không đổi khi có người rời sau đó, vẫn rematch được', () => {
  const w = drawing(3);
  const [a, b, c] = w.ids;
  w.set(a, 0, stroke(1));
  const { savePicture } = w.store;
  w.store.savePicture = () => { throw new Error('đĩa đầy'); };
  w.allDone();
  assert.deepEqual(w.errors, ['đĩa đầy']);
  assert.equal(w.last(b, 'reveal').half, 'none');
  w.say(a, 'room.leave');
  w.room.attach(b);
  assert.deepEqual(w.pieceOf(b, a), { seat: w.seat(a), kind: 'live', ops: [stroke(1)] });
  w.store.savePicture = savePicture;
  [b, c].forEach((id) => w.act(id, 'rematch'));
  w.advance(COUNTDOWN_MS);
  w.allDone([b, c]);
  assert.ok(w.store.getPicture(w.last(b, 'round').round, null));
});

test('đọc lỗi hoặc tranh bị người vận hành xóa: đưa người đó ra, phòng không sập', () => {
  const w = revealed(2);
  const [a, b] = w.ids;
  w.store.deletePicture(w.last(a, 'round').round);
  w.room.attach(a);
  assert.deepEqual(w.last(a), { t: 'idle', reason: 'expired' });
  w.store.getPicture = () => { throw new Error('hỏng'); };
  w.room.attach(b);
  assert.deepEqual(w.errors, ['hỏng']);
  w.gone();
});

// --- Phòng riêng ---

test('phòng riêng: vào bằng mã, chỉ chủ phòng bắt đầu được, cần >= 2 người', () => {
  const w = lobby(1);
  const [a] = w.ids;
  const b = w.store.createPlayer(T0).playerId;
  assert.deepEqual(w.last(a), { t: 'lobby', mode: 'puzzle', code: CODE, count: 1, isHost: true, expiresAt: T0 + LOBBY_TTL_MS });
  w.say(a, 'room.start');
  assert.deepEqual(w.last(a), { t: 'error', code: 'wrong_state' });
  assert.equal(w.room.join(b), true);
  assert.deepEqual([w.last(a, 'lobby').count, w.last(b, 'lobby').isHost], [2, false]);
  w.say(b, 'room.start');
  assert.deepEqual(w.last(b), { t: 'error', code: 'wrong_state' });
  w.say(a, 'room.start');
  assert.equal(w.room.state, 'starting');
  assert.equal(w.room.join(w.store.createPlayer(T0).playerId), false); // đang chơi
  w.advance(COUNTDOWN_MS);
  assert.equal(w.last(b, 'round').layout, 2);
});

test('phòng riêng: đủ 4 tự chạy; chủ rời hoặc mất kết nối thì người kế tiếp làm chủ', () => {
  const w = lobby(3);
  const [a, b, c] = w.ids;
  w.room.detach(a);
  assert.deepEqual([w.last(b, 'lobby').isHost, w.last(b, 'lobby').count], [true, 2]);
  w.room.attach(a);
  assert.deepEqual([w.last(a, 'lobby').isHost, w.last(b, 'lobby').isHost], [true, false]);
  w.say(a, 'room.leave');
  assert.deepEqual([w.last(b, 'lobby').isHost, w.last(c, 'lobby').isHost], [true, false]);
  assert.equal(w.room.join(a), true);
  assert.equal(w.room.state, 'lobby');
  const d = w.store.createPlayer(T0).playerId;
  assert.equal(w.room.join(d), true);
  assert.deepEqual(w.last(d), { t: 'matched', mode: 'puzzle', count: 4, startsAt: w.time + COUNTDOWN_MS });
});

test('phòng riêng: người mất kết nối nhường chỗ khi phòng đầy, không bao giờ quá 4 người', () => {
  const w = lobby(3);
  const [a] = w.ids;
  const [d, e] = [0, 1].map(() => w.store.createPlayer(T0).playerId);
  w.room.detach(a);
  assert.equal(w.room.join(d), true); // 4 người giữ chỗ, 3 đang kết nối
  assert.equal(w.room.state, 'lobby');
  assert.equal(w.room.join(e), true);
  assert.deepEqual(w.exits, [[a, undefined]]);
  assert.equal(w.last(e, 'matched').count, 4);
});

test('phòng riêng: chặn nhau hoặc không hỏi được store đều trả false', () => {
  const w = lobby(1);
  const b = w.store.createPlayer(T0).playerId;
  w.store.isBlocked = () => true;
  assert.equal(w.room.join(b), false);
  w.store.isBlocked = () => { throw new Error('hỏng'); };
  assert.equal(w.room.join(b), false);
  assert.equal(w.last(w.ids[0], 'lobby').count, 1);
});

test('phòng riêng: hết đếm ngược còn 1 thì về sảnh, vẫn giữ hạn 15 phút', () => {
  const w = lobby(2);
  const [a, b] = w.ids;
  w.advance(60_000);
  w.say(a, 'room.start');
  w.room.detach(b);
  w.advance(COUNTDOWN_MS);
  assert.equal(w.room.state, 'lobby');
  assert.deepEqual(w.last(a), { t: 'lobby', mode: 'puzzle', code: CODE, count: 1, isHost: true, expiresAt: T0 + LOBBY_TTL_MS });
  assert.equal(w.room.join(b), true); // mở lại link khi vẫn còn chỗ
  assert.equal(w.last(b).count, 2);
  w.advance(LOBBY_TTL_MS - 60_000 - COUNTDOWN_MS - 1);
  assert.equal(w.room.state, 'lobby');
  w.advance(1);
  assert.deepEqual(w.last(a), { t: 'idle', reason: 'expired' });
  w.gone();
});

test('phòng riêng: tất cả rời thì phòng biến mất', () => {
  const w = lobby(2);
  w.ids.forEach((id) => w.say(id, 'room.leave'));
  assert.equal(w.room.join(w.ids[0]), false);
  w.gone();
});
