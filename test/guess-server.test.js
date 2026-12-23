// Vẽ & đoán qua server và WebSocket thật, đồng hồ nhanh gấp SPEED lần. Client giả (scripts/load.js) kiểm tra
// hợp đồng của mọi message và quét chuỗi thô để tìm từ bị lộ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../server/index.js';
import { LIMITS } from '../server/limits.js';
import { OPEN_LIMITS, WORDS, connect, makeRoot, strokes } from '../scripts/load.js';
import { GUESS_DRAW_MS, SAVED_HALF_AFTER_MS } from '../shared/config.js';

const SPEED = 20;
const FREE = { ...OPEN_LIMITS, guesses: { burst: 1e6, every: 1 } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(t, { limits, files = makeRoot(), speed = SPEED } = {}) {
  const start = Date.now();
  const clock = {
    now: () => start + Math.floor((Date.now() - start) * speed),
    setTimeout: (fn, ms) => setTimeout(fn, ms / speed),
    clearTimeout,
  };
  const errors = [];
  const app = await startServer({ port: 0, root: files.root, clock, limits: { ...FREE, ...limits }, log: (e) => errors.push(e) });
  t.after(async () => { await app.close(); files.remove(); });
  const all = [];
  const enter = async (opts) => { const c = await connect(app.port, opts); all.push(c); return c; };
  return {
    app, files, errors, all, enter,
    many: (n) => Promise.all(Array.from({ length: n }, () => enter())),
    async room(n, name) {
      const list = await this.many(n);
      list[0].send('room.create', { mode: 'guess', name });
      const { code, mode } = await list[0].wait('lobby');
      assert.equal(mode, 'guess');
      for (const c of list.slice(1)) { c.send('room.join', { code }); await c.wait('lobby'); }
      if (n < 8) list[0].send('room.start');
      await Promise.all(list.map((c) => c.wait('guess.state')));
      return { list, code };
    },
    check() {
      assert.deepEqual(all.flatMap((c) => c.problems), []);
      assert.deepEqual(errors, []);
    },
  };
}

const state = (c) => c.last('guess.state');
const drawerOf = (list) => list.find((c) => state(c).seat === state(c).drawer);
const phase = (list, name) => Promise.all(list.map((c) => c.wait('guess.state', (m) => m.phase === name)));
async function toDraw(list) {
  const d = drawerOf(list);
  d.act('guess.pick', { i: 0 });
  await phase(list, 'draw');
  return { d, others: list.filter((c) => c !== d), word: state(d).word };
}
// Chơi trọn trận: mỗi lượt vẽ một nét rồi mọi người đoán đúng.
async function playAll(list) {
  const { turns } = state(list[0]);
  for (let turn = 1; turn <= turns; turn++) {
    const { d, others, word } = await toDraw(list);
    d.act('draw.set', { i: 0, op: strokes(d.mark, 1)[0] });
    await Promise.all(others.map((c) => c.wait('guess.set')));
    others.forEach((c) => c.act('guess.say', { text: word.en }));
    await phase(list, 'result');
    await phase(list, turn < turns ? 'pick' : 'over');
  }
}

test('nhiều phòng cả hai chế độ cùng lúc: hàng đợi riêng, không lẫn nhau, đóng hết thì không còn gì', async (t) => {
  const w = await boot(t);
  const guess = await w.many(7);
  const puzzle = await w.many(4);
  guess.forEach((c) => c.send('queue.join', { mode: 'guess' }));
  puzzle.forEach((c) => c.send('queue.join'));
  const [{ mode, savedAt }] = await Promise.all(guess.map((c) => c.wait('searching')));
  assert.deepEqual([mode, savedAt], ['guess', null]);
  const [priv] = await Promise.all([w.room(8), ...guess.map((c) => c.wait('guess.state')), ...puzzle.map((c) => c.wait('round'))]);
  const rooms = Object.values(Object.groupBy(guess, (c) => state(c).round));
  assert.ok(rooms.every((r) => r.length >= 2 && r.length <= 4 && state(r[0]).players.length === r.length && !state(r[0]).isPrivate));
  assert.ok(state(priv.list[0]).isPrivate);
  puzzle.forEach((c) => { c.draw(); c.act('done', { value: true }); });
  await Promise.all([playAll(priv.list), ...rooms.map(playAll), ...puzzle.map((c) => c.wait('reveal'))]);
  assert.ok(puzzle.every((c) => !state(c)) && guess.every((c) => !c.last('round')));
  for (const c of w.all) c.send('room.leave');
  await Promise.all(w.all.map((c) => c.wait('idle')));
  assert.deepEqual(w.app.hub.stats(), { sockets: w.all.length, queue: 0, rooms: 0, members: 0, codes: 0 });
  w.check();
});

test('một người chỉ ở một chỗ: đổi hàng đợi thì chờ lại từ đầu; đang chơi thì không đi được, xếp hạng thì đi được', async (t) => {
  const w = await boot(t);
  const [a, b] = await w.many(2);
  a.send('queue.join');
  const first = await a.wait('searching');
  await sleep(20);
  a.send('queue.join', { mode: 'guess' });
  const second = await a.wait('searching');
  assert.ok(first.mode === 'puzzle' && second.mode === 'guess' && second.since > first.since);
  a.send('queue.join', { mode: 'guess' });
  assert.equal((await a.wait('searching')).since, second.since);
  assert.equal(w.app.hub.stats().queue, 1);
  await sleep((SAVED_HALF_AFTER_MS * 1.5) / SPEED);
  assert.equal(a.last('matched'), undefined); // một mình thì chờ tiếp, không có nửa lưu sẵn
  b.send('queue.join', { mode: 'guess' });
  await Promise.all([a, b].map((c) => c.wait('guess.state')));
  for (const [t2, rest] of [['queue.join', {}], ['queue.join', { mode: 'guess' }], ['room.create', { mode: 'guess' }]]) {
    a.send(t2, rest);
    assert.equal((await a.wait('error')).code, 'wrong_state');
  }
  await playAll([a, b]);
  a.send('queue.join');
  assert.equal((await a.wait('searching')).mode, 'puzzle');
  await b.wait('guess.players', (m) => m.players.some((p) => p.status === 'left'));
  w.check();
});

test('nối lại: welcome là guessing, người đoán không nhận từ; tab mới thay tab cũ', async (t) => {
  const w = await boot(t, { speed: 5 });
  const { list } = await w.room(3);
  const { d, others: [a], word } = await toDraw(list);
  d.act('draw.set', { i: 0, op: strokes(d.mark, 1)[0] });
  await a.wait('guess.set');
  d.act('guess.say', { text: `đố ai biết ${word.vi}` }); // aside: a không nhận, cả khi nối lại
  await d.wait('guess.said', (m) => m.aside);
  a.act('guess.say', { text: 'sai rồi' });
  a.act('guess.react', { i: 3 });
  await a.wait('guess.said', (m) => m.result === 'react');
  await a.drop();
  const a2 = await w.enter({ cookie: a.cookie, mark: a.mark });
  assert.equal(a2.last('welcome').state, 'guessing');
  const s = await a2.wait('guess.state');
  assert.deepEqual([s.phase, s.ops, 'word' in s], ['draw', strokes(d.mark, 1), false]);
  assert.deepEqual((await a2.wait('guess.feed')).items.map((m) => m.text ?? m.i), ['sai rồi', 3]);
  const d2 = await w.enter({ cookie: d.cookie, mark: d.mark });
  assert.deepEqual((await d2.wait('guess.state')).word, word);
  assert.equal((await d.wait('idle')).reason, 'replaced');
  a2.act('guess.say', { text: word.vi });
  assert.equal((await a2.wait('guess.said')).result, 'right');
  w.check();
});

test('guess.say: dồn được 4 câu, rồi 700 ms một câu, tính theo người nên đổi tab không né được', async (t) => {
  const w = await boot(t, { speed: 1, limits: { guesses: LIMITS.guesses } });
  const { list } = await w.room(2);
  const { others: [a] } = await toDraw(list);
  for (let i = 0; i < 6; i++) a.act('guess.say', { text: `sai ${i}` });
  a.act('guess.react', { i: 0 }); // chung giới hạn
  a.send('ping', { id: 1 });
  await a.wait('pong');
  assert.deepEqual(a.log.filter((m) => m.t === 'guess.said').map((m) => m.text), ['sai 0', 'sai 1', 'sai 2', 'sai 3']);
  assert.deepEqual(a.log.filter((m) => m.t === 'error').map((m) => m.code), Array(3).fill('rate_limited'));
  const a2 = await w.enter({ cookie: a.cookie, mark: a.mark });
  await a2.wait('guess.state');
  a2.act('guess.say', { text: 'sai' });
  assert.equal((await a2.wait('error')).code, 'rate_limited');
  await sleep(750);
  a2.act('guess.say', { text: 'sai' });
  await a2.wait('guess.said');
  w.check();
});

test('mã phòng dùng cho cả hai chế độ, người thứ 9 không vào được', async (t) => {
  const w = await boot(t);
  const { list, code } = await w.room(8);
  const [late] = await w.many(1);
  late.send('room.join', { code });
  assert.equal((await late.wait('error')).code, 'room_unavailable');
  late.send('room.create');
  assert.equal((await late.wait('lobby')).mode, 'puzzle');
  assert.equal(state(list[7]).players.length, 8);
  w.check();
});

test('sảnh cũ không giữ người: hàng đợi, phòng mới, liên kết phòng khác đều rời sảnh; đang đếm ngược thì không', async (t) => {
  const w = await boot(t, { speed: 5 });
  const [a, b] = await w.many(2);
  const lobby = async (c) => { c.send('room.create', { mode: 'guess' }); return (await c.wait('lobby')).code; };
  const first = await lobby(a);
  const second = await lobby(a);
  assert.notEqual(first, second);
  assert.equal(w.app.hub.stats().rooms, 1);
  const target = await lobby(b);
  a.send('room.join', { code: target });
  assert.equal((await a.wait('lobby')).code, target);
  a.send('queue.join', { mode: 'guess' });
  assert.equal((await a.wait('searching')).mode, 'guess');
  await b.wait('lobby', (m) => m.count === 1 && m.names.length === 1);
  a.send('room.join', { code: target });
  await a.wait('lobby');
  b.send('room.start');
  await a.wait('matched');
  a.send('queue.join', { mode: 'guess' });
  assert.equal((await a.wait('error')).code, 'wrong_state');
  w.check();
});

test('liên kết phòng riêng giữa trận: máy ngủ lúc bắt đầu và người mới đều vào được, không nhận từ', async (t) => {
  const w = await boot(t, { speed: 5 });
  const list = await w.many(3);
  const [a, b, c] = list;
  a.send('room.create', { mode: 'guess', name: '  An ' });
  const { code, names } = await a.wait('lobby');
  assert.deepEqual(names, ['An']);
  for (const x of [b, c]) { x.send('room.join', { code }); await x.wait('lobby'); }
  await c.drop();
  await a.wait('lobby', (m) => m.count === 2);
  a.send('room.start');
  await phase([a, b], 'pick');
  await toDraw([a, b]);
  const back = await w.enter({ cookie: c.cookie });
  assert.equal(back.last('welcome').state, 'idle');
  back.send('room.join', { code, name: 'xem abc.com' });
  assert.equal((await back.wait('error')).code, 'not_allowed');
  back.send('room.join', { code, name: 'Cúc' });
  const s = await back.wait('guess.state');
  assert.deepEqual([s.phase, s.seat, s.code, 'word' in s, s.players.map((p) => p.name)[2]], ['draw', 2, code, false, 'Cúc']);
  await a.wait('guess.players', (m) => m.players.length === 3);
  back.act('guess.say', { text: 'chào' });
  await a.wait('guess.said', (m) => m.text === 'chào' && m.seat === 2);
  w.check();
});

test('người nhận chậm bị ngắt, người khác vẫn nhận đủ; bộ đệm có trần', async (t) => {
  const max = 256 * 1024;
  const w = await boot(t, { speed: 1, limits: { bufferedBytes: max, bytes: { burst: 1e9, every: 1 }, messages: { burst: 1e6, every: 1 } } });
  const list = await w.many(8);
  list[0].send('room.create', { mode: 'guess' });
  const { code } = await list[0].wait('lobby');
  for (const c of list.slice(1)) { c.send('room.join', { code }); await c.wait('lobby'); }
  await phase(list, 'pick');
  const { d, others } = await toDraw(list);
  const [slow, ...fine] = others;
  slow.ws._socket.pause();
  const seat = state(slow).seat;
  const ops = Array.from({ length: 300 }, () => ({ c: 1, w: 1, p: Array(40).fill(1000) }));
  const size = JSON.stringify(ops).length;
  let sent = 0;
  while (!d.log.some((m) => m.t === 'guess.players' && m.players[seat].status === 'offline')) {
    assert.ok(++sent < 1000, 'không bị ngắt');
    d.act('draw.sync', { ops });
    await sleep(2);
  }
  console.log(`# ngắt sau ${sent} lần gửi, ${Math.round((sent * size) / 1024)} KB (gồm bộ đệm của hệ điều hành)`);
  await Promise.all(fine.map((c) => c.wait('guess.players', (m) => m.players[seat].status === 'offline')));
  assert.ok(fine.every((c) => c.closeCode === null && c.last('guess.sync').ops.length === 300));
  slow.ws.terminate();
  w.check();
});

test('không từ, câu đoán, nét hay điểm nào vào DB hoặc log; chỉ có việc chặn; khởi động lại thì về trang đầu', async (t) => {
  const { root, remove } = makeRoot();
  // Hai server dùng chung thư mục: đóng cả hai rồi mới xóa (Windows không xóa được file đang mở).
  let w, again;
  t.after(async () => {
    await w?.app.close();
    await again?.app.close();
    remove();
  });
  const files = { root, remove() {} };
  w = await boot(t, { files });
  const { list } = await w.room(3, 'Tenrieng');
  assert.ok(state(list[1]).players.some((p) => p.name === 'Tenrieng'));
  const secret = 'cauđoanbimat';
  const { d, others: [a, b] } = await toDraw(list);
  d.act('draw.sync', { ops: strokes(1123) });
  a.act('guess.say', { text: secret });
  await b.wait('guess.said', (m) => m.text === secret); // câu sai hiện cho cả phòng
  d.act('guess.say', { text: secret });
  await d.wait('guess.said', (m) => m.aside);
  a.act('guess.block', { seat: state(b).seat });
  a.send('ping', { id: 1 });
  await a.wait('pong');
  const db = join(files.root, 'data/game.sqlite');
  const bytes = () => [db, `${db}-wal`].filter(existsSync).map((f) => readFileSync(f, 'latin1')).join('');
  const scan = (text) => {
    for (const s of [secret, 'Tenrieng', Buffer.from(secret).toString('latin1'), '1123,1123', ...WORDS.map((x) => x.vi.slice(3))]) assert.ok(!text.includes(s), s);
  };
  scan(bytes());
  await w.app.close();
  scan(bytes());
  assert.deepEqual(await Promise.all(list.map((c) => c.closed)), [1001, 1001, 1001]);
  const raw = new DatabaseSync(db, { readOnly: true });
  const rows = (table) => raw.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  assert.deepEqual(['players', 'blocks', 'pictures', 'pieces', 'reports'].map(rows), [3, 1, 0, 0, 0]);
  raw.close();
  w.check();

  again = await boot(t, { files });
  const [a2, b2] = await Promise.all([a, b].map(({ cookie, mark }) => again.enter({ cookie, mark })));
  assert.deepEqual([a2, b2].map((c) => c.last('welcome').state), ['idle', 'idle']);
  [a2, b2].forEach((c) => c.send('queue.join', { mode: 'guess' }));
  await sleep(GUESS_DRAW_MS / SPEED / 3);
  assert.ok(!a2.last('matched') && !b2.last('matched'), 'đã chặn nhau thì không ghép');
  again.check();
});

test('words.json thiếu, sai hoặc quá ít từ thì không chạy', async (t) => {
  const { root, remove } = makeRoot();
  t.after(remove);
  for (const [data, reason] of [['{', /words\.json/], ['[{"id":"a"}]', /words\.json không hợp lệ/], [JSON.stringify(WORDS.slice(0, 2)), /ít nhất 3 từ/]]) {
    writeFileSync(join(root, 'data/words.json'), data);
    await assert.rejects(startServer({ port: 0, root }), reason);
  }
});
