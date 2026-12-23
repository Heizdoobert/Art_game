// Server thật, WebSocket thật, đồng hồ nhanh gấp SPEED lần. Client giả nằm trong scripts/load.js:
// nó kiểm tra hợp đồng của mọi message và báo ngay nếu thấy nét người khác trước reveal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server/index.js';
import { OPEN_LIMITS, connect, makeRoot, strokes } from '../scripts/load.js';
import { DRAW_MS, MATCH_WAIT_MS, OFFLINE_DONE_WAIT_MS, REMATCH_MS, SAVED_HALF_AFTER_MS } from '../shared/config.js';

const SPEED = 20;

// Tạm giữ được timer, để nhiều người vào hàng đợi trong đúng một nhịp ghép phòng.
function fastClock() {
  const start = Date.now();
  let held = null;
  const fire = (t) => { if (!t.off) t.fn(); };
  return {
    now: () => start + Math.floor((Date.now() - start) * SPEED),
    setTimeout(fn, ms) {
      const t = { fn, off: false };
      t.id = setTimeout(() => (held ? held.push(t) : fire(t)), ms / SPEED);
      return t;
    },
    clearTimeout(t) { if (t) { t.off = true; clearTimeout(t.id); } },
    hold() { held = []; },
    release() { const list = held; held = null; list.forEach(fire); },
  };
}

async function world(t) {
  const { root, remove } = makeRoot();
  const clock = fastClock();
  const errors = [];
  const app = await startServer({ port: 0, root, clock, limits: OPEN_LIMITS, log: (e) => errors.push(e) });
  const all = [];
  t.after(async () => { await app.close(); remove(); });
  const w = {
    app, clock,
    async join(n) {
      const list = await Promise.all(Array.from({ length: n }, () => connect(app.port)));
      all.push(...list);
      return list;
    },
    async rejoin({ cookie, mark }) {
      const c = await connect(app.port, { cookie, mark });
      all.push(c);
      return c;
    },
    // Tất cả bấm tìm phòng trong cùng một nhịp.
    async queue(list) {
      clock.hold();
      list.forEach((c) => c.send('queue.join'));
      await Promise.all(list.map((c) => c.wait('searching')));
      clock.release();
      await Promise.all(list.map((c) => c.wait('round')));
    },
    async start(n) { const list = await w.join(n); await w.queue(list); return list; },
    check() {
      assert.deepEqual(all.flatMap((c) => c.problems), []);
      assert.deepEqual(all.flatMap((c) => c.log.filter((m) => m.t === 'error')), []);
      assert.deepEqual(errors, []);
    },
  };
  return w;
}

const groups = (list) => Object.values(Object.groupBy(list, (c) => c.last('round').round));
const finish = (list) => list.forEach((c) => c.act('done', { value: true }));
const reveals = (list) => Promise.all(list.map((c) => c.wait('reveal')));
// Mỗi mảnh đúng là nét của người ngồi ở seat đó.
function sameMarks(room) {
  const byseat = [...room].sort((a, b) => a.last('round').seat - b.last('round').seat);
  for (const c of room) {
    assert.equal(c.last('reveal').seat, c.last('round').seat);
    assert.deepEqual(c.last('reveal').pieces.map((p) => p.ops), byseat.map((x) => strokes(x.mark)));
  }
}

for (const [n, sizes] of [[2, [2]], [3, [3]], [4, [4]], [5, [2, 3]], [7, [3, 4]]]) {
  test(`${n} người vào cùng lúc: phòng ${sizes.join(' + ')}, chỉ thấy nhau khi reveal`, async (t) => {
    const w = await world(t);
    const list = await w.start(n);
    const rooms = groups(list);
    assert.deepEqual(rooms.map((r) => r.length).sort(), sizes);
    for (const c of list) {
      const { layout, partner } = c.last('round');
      assert.equal(partner, 'live');
      assert.equal(layout, rooms.find((r) => r.includes(c)).length);
      c.draw();
    }
    await Promise.all(list.map((c) => { c.send('ping', { id: 1 }); return c.wait('pong'); }));
    assert.ok(list.every((c) => !c.last('reveal')));
    finish(list);
    await reveals(list);
    rooms.forEach(sameMarks);
    w.check();
  });
}

test('không ai bấm xong: vẽ đủ 40 giây, reveal không đến sớm', async (t) => {
  const w = await world(t);
  const list = await w.start(2);
  list.forEach((c) => c.draw());
  await new Promise((r) => setTimeout(r, DRAW_MS / SPEED / 2));
  assert.ok(list.every((c) => !c.last('reveal')));
  await reveals(list);
  assert.ok(w.clock.now() >= list[0].last('round').endsAt - SPEED);
  sameMarks(list);
  w.check();
});

test('hai người vào thì đợi đủ 8 giây mới ghép', async (t) => {
  const w = await world(t);
  const list = await w.join(2);
  list.forEach((c) => c.send('queue.join'));
  const [{ since }] = await Promise.all(list.map((c) => c.wait('searching')));
  const [{ startsAt }] = await Promise.all(list.map((c) => c.wait('matched')));
  assert.ok(startsAt - 3_000 - since >= MATCH_WAIT_MS[2] - 100);
  w.check();
});

test('người lẻ nhận nửa đã lưu và chỉ thấy nửa đó khi reveal; người khác rồi mượn được nửa vừa lưu', async (t) => {
  const w = await world(t);
  const [solo] = await w.join(1);
  solo.send('queue.join');
  const { since, savedAt } = await solo.wait('searching');
  assert.equal(savedAt, since + SAVED_HALF_AFTER_MS);
  const round = await solo.wait('round');
  assert.ok(round.startsAt >= savedAt);
  assert.deepEqual([round.partner, round.layout, round.seat], ['seed', 2, 1]);
  solo.draw();
  finish([solo]);
  const reveal = await solo.wait('reveal');
  assert.deepEqual(reveal.pieces.map((p) => p.kind), ['seed', 'live']);
  assert.deepEqual(reveal.pieces.map((p) => p.ops), [strokes(999), strokes(solo.mark)]);
  assert.equal(reveal.half, 'can_save');

  const base = `http://127.0.0.1:${w.app.port}`;
  const saved = await fetch(`${base}/api/pictures/${reveal.round}/saved-half`, {
    method: 'POST', headers: { origin: base, cookie: solo.cookie },
  });
  assert.equal(saved.status, 204);
  // Hình mẫu đã dùng một lần, nên nửa mới được chọn trước.
  const [next] = await w.join(1);
  next.send('queue.join');
  assert.equal((await next.wait('round')).partner, 'saved');
  finish([next]);
  assert.deepEqual((await next.wait('reveal')).pieces[1], { seat: 1, kind: 'saved', ops: strokes(solo.mark) });
  w.check();
});

test('rời giữa vòng: layout giữ nguyên, nét đã vẽ còn lại với nhãn left', async (t) => {
  const w = await world(t);
  const [a, b, c] = await w.start(3);
  [a, b, c].forEach((x) => x.draw());
  a.send('room.leave');
  await a.wait('idle', (m) => m.reason === 'cancelled');
  const { seat } = a.last('round');
  await b.wait('peers', (m) => m.seats.find((s) => s.seat === seat).status === 'left');
  finish([b, c]);
  await reveals([b, c]);
  assert.equal(b.last('reveal').layout, 3);
  assert.deepEqual(b.last('reveal').pieces[seat], { seat, kind: 'left', ops: strokes(a.mark) });
  assert.equal(a.last('reveal'), undefined);
  w.check();
});

test('rớt mạng rồi nối lại: nhận lại đúng nét của mình và chơi tiếp', async (t) => {
  const w = await world(t);
  const [a, b] = await w.start(2);
  a.draw();
  b.draw();
  a.send('ping', { id: 1 });
  await a.wait('pong');
  await a.drop();
  const { seat, round } = a.last('round');
  await b.wait('peers', (m) => m.seats.find((s) => s.seat === seat).status === 'offline');
  const a2 = await w.rejoin(a);
  assert.equal(a2.last('welcome').state, 'drawing');
  const again = await a2.wait('round');
  assert.deepEqual([again.round, again.seat, again.ops], [round, seat, strokes(a.mark)]);
  a2.act('draw.sync', { ops: strokes(a.mark) });
  finish([a2, b]);
  await reveals([a2, b]);
  sameMarks([a2, b]);
  w.check();
});

test('rớt mạng không quay lại: đợi có hạn rồi reveal, mảnh vẫn là live', async (t) => {
  const w = await world(t);
  const [a, b] = await w.start(2);
  a.draw();
  b.draw();
  a.send('ping', { id: 1 });
  await a.wait('pong');
  finish([b]);
  await a.drop();
  const from = w.clock.now();
  const { pieces } = await b.wait('reveal');
  assert.ok(w.clock.now() - from >= OFFLINE_DONE_WAIT_MS / 2);
  assert.deepEqual(pieces[a.last('round').seat], { seat: a.last('round').seat, kind: 'live', ops: strokes(a.mark) });
  // Quay lại trong lúc phòng còn mở thì thấy tranh.
  const a2 = await w.rejoin(a);
  assert.equal(a2.last('welcome').state, 'reveal');
  await a2.wait('reveal');
  w.check();
});

test('rớt mạng khi đang tìm phòng: ra khỏi hàng đợi', async (t) => {
  const w = await world(t);
  const [a, b, c] = await w.join(3);
  w.clock.hold();
  a.send('queue.join');
  await a.wait('searching');
  await a.drop();
  [b, c].forEach((x) => x.send('queue.join'));
  await Promise.all([b, c].map((x) => x.wait('searching')));
  while (w.app.hub.stats().queue !== 2) await new Promise((r) => setTimeout(r, 5));
  w.clock.release();
  assert.equal((await b.wait('matched')).count, 2);
  const a2 = await w.rejoin(a);
  assert.equal(a2.last('welcome').state, 'idle');
  w.check();
});

test('rematch: 4 người còn 3, rồi 3 còn 2; vòng mới vẫn giấu nét', async (t) => {
  const w = await world(t);
  let list = await w.start(4);
  let previous;
  for (const size of [3, 2]) {
    list.forEach((c) => c.draw());
    finish(list);
    await reveals(list);
    sameMarks(list);
    previous = list[0].last('round');
    const out = list.slice(size);
    list = list.slice(0, size);
    out.forEach((c) => c.send('room.leave'));
    await Promise.all(out.map((c) => c.wait('idle')));
    list.forEach((c) => c.act('rematch'));
    await Promise.all(list.map((c) => c.wait('round')));
    assert.equal(list[0].last('round').layout, size);
    assert.notEqual(list[0].last('round').round, previous.round);
    assert.notEqual(list[0].last('round').seat, previous.seat);
  }
  list.forEach((c) => c.draw());
  finish(list);
  await reveals(list);
  sameMarks(list);
  w.check();
});

test('rematch chỉ có một phiếu: chỉ xóa phiếu, vẫn ở trong phòng', async (t) => {
  const w = await world(t);
  const [a, b] = await w.start(2);
  finish([a, b]);
  await reveals([a, b]);
  a.act('rematch');
  const { deadline } = await b.wait('rematch');
  assert.ok(deadline - w.clock.now() <= REMATCH_MS);
  await Promise.all([a, b].map((c) => c.wait('rematch', (m) => m.votes === 0 && m.of === 2)));
  a.send('queue.join');
  await a.wait('searching');
  w.check();
});
