// Quyền riêng tư nhìn từ bên ngoài: server thật, đọc từng byte mà người chơi, người xem link và file DB có được.
// Nét người khác trước reveal: client giả trong scripts/load.js quét mọi message (xem `problems`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../server/index.js';
import { openStore } from '../server/store.js';
import { OPEN_LIMITS, connect, makeRoot, strokes } from '../scripts/load.js';

const DAY = 86_400_000;
const SPEED = 20;
// Id bắt đầu từ số lớn và riêng biệt, để tìm thấy trong chuỗi là chắc chắn bị lộ.
const PLAYER = 730_000_000;
const HALF = 810_000_000;

function setup(t) {
  const { root, remove } = makeRoot();
  // Đóng server và DB rồi mới xóa thư mục, trong cùng một hook: Windows không xóa được file đang mở,
  // và hook xóa mà ném lỗi thì các hook sau không chạy, server còn nghe nên tiến trình test treo.
  const closers = [];
  t.after(async () => {
    for (const close of closers) await close();
    remove();
  });
  writeFileSync(join(root, 'data/seed-halves.json'), '[]'); // kho chỉ có nửa do người chơi đồng ý
  const db = join(root, 'data/game.sqlite');
  openStore(db).close();
  const raw = new DatabaseSync(db);
  raw.exec(`INSERT INTO sqlite_sequence (name, seq) VALUES ('players', ${PLAYER}), ('saved_halves', ${HALF})`);
  raw.close();
  return { root, db, closers };
}

async function boot(t, { root, closers }, { limits, later = 0 } = {}) {
  const start = Date.now();
  const clock = {
    now: () => start + later + Math.floor((Date.now() - start) * SPEED),
    setTimeout: (fn, ms) => setTimeout(fn, ms / SPEED),
    clearTimeout,
  };
  const errors = [];
  const app = await startServer({ port: 0, root, clock, limits: { ...OPEN_LIMITS, ...limits }, log: (e) => errors.push(e) });
  closers.push(() => app.close());
  const base = `http://127.0.0.1:${app.port}`;
  const bodies = []; // mọi thứ HTTP đã trả: status, header, body
  return {
    app, errors, bodies,
    join: (opts) => connect(app.port, opts),
    async call(method, path, { cookie, body } = {}) {
      const res = await fetch(base + path, {
        method,
        headers: { origin: base, ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
        body: typeof body === 'object' ? JSON.stringify(body) : body,
      });
      const text = await res.text();
      bodies.push(`${res.status} ${JSON.stringify([...res.headers])} ${text}`);
      return { status: res.status, text, json: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
    },
  };
}

async function privateRound(list, midRound) {
  list[0].send('room.create');
  const { code } = await list[0].wait('lobby');
  for (const c of list.slice(1)) { c.send('room.join', { code }); await c.wait('lobby'); }
  await list[0].wait('lobby', (m) => m.count === list.length);
  if (list.length < 4) list[0].send('room.start');
  await Promise.all(list.map((c) => c.wait('round')));
  list.forEach((c) => c.draw());
  await midRound?.(list[0].last('round').round);
  return finish(list);
}

async function finish(list) {
  list.forEach((c) => c.act('done', { value: true }));
  await Promise.all(list.map((c) => c.wait('reveal')));
  return list[0].last('reveal').round;
}

const tokenOf = (c) => c.cookie.split('=')[1];

test('không message, response hay log nào chứa id, token hoặc hash; trước reveal link chưa mở được', async (t) => {
  const s = setup(t);
  const w = await boot(t, s, { limits: { reports: { burst: 2, every: 1e9 } } });
  const list = await Promise.all([1, 2, 3, 4].map(() => w.join()));
  const [a, b] = list;
  await privateRound(list, async (round) => {
    await a.drop(); // nối lại giữa vòng: message `round` có kèm nét
    list[0] = await w.join({ cookie: a.cookie, mark: a.mark });
    assert.deepEqual((await list[0].wait('round')).ops, strokes(a.mark));
    for (const cookie of [undefined, a.cookie, b.cookie]) {
      assert.deepEqual((await w.call('GET', `/api/pictures/${round}`, { cookie })).json, { code: 'not_found' });
    }
  });

  const pair = [await w.join(), await w.join()];
  const id = await privateRound(pair);
  const api = `/api/pictures/${id}`;
  const cookie = pair[0].cookie;
  const seat = pair[1].last('reveal').seat;
  const statuses = [];
  const call = async (...args) => statuses.push((await w.call(...args)).status);
  await call('POST', `${api}/saved-half`, { cookie });
  for (const who of [undefined, cookie, pair[1].cookie, b.cookie]) await call('GET', api, { cookie: who });
  await call('DELETE', `${api}/piece`, { cookie: b.cookie });
  await call('POST', `${api}/block`, { cookie, body: { seat } });
  await call('POST', `${api}/block`, { cookie, body: { seat: 3 } });
  await call('POST', `${api}/report`, { cookie, body: '{' });
  await call('POST', `${api}/report`, { cookie, body: 'x'.repeat(2000) });
  await call('DELETE', `${api}/piece`, { cookie });
  await pair[1].wait('reveal');
  for (let i = 0; i < 3; i++) await call('POST', `${api}/report`, { cookie, body: { seat, reason: 'other' } });
  await call('GET', api, { cookie });
  const broken = t.mock.method(w.app.store, 'getPicture', () => { throw new Error('hỏng'); });
  await call('GET', api, { cookie });
  broken.mock.restore();
  assert.deepEqual(statuses, [204, 200, 200, 200, 200, 403, 204, 403, 400, 413, 204, 204, 204, 429, 404, 500]);

  const everyone = [a, ...list, ...pair];
  const secrets = everyone.flatMap((c) => {
    const hash = createHash('sha256').update(tokenOf(c)).digest();
    return [tokenOf(c), hash.toString('hex'), hash.toString('base64url')];
  });
  const seen = [...everyone.flatMap((c) => c.log.map((m) => JSON.stringify(m))), ...w.bodies, ...w.errors.map((e) => e.stack)];
  assert.ok(seen.length > 60);
  for (const text of seen) {
    assert.doesNotMatch(text, /7300000\d\d|8100000\d\d|player|token/i);
    for (const secret of secrets) assert.ok(!text.includes(secret), text.slice(0, 200));
  }
  assert.deepEqual(everyone.flatMap((c) => c.problems), []);
  assert.equal(w.errors.length, 1);
  // Phép thử có nghĩa: id trong DB đúng là loại số đang tìm.
  const db = new DatabaseSync(s.db, { readOnly: true });
  s.closers.push(() => db.close());
  assert.match(String(db.prepare('SELECT max(id) AS id FROM players').get().id), /^7300000\d\d$/);
  assert.match(String(db.prepare('SELECT max(id) AS id FROM saved_halves').get().id), /^8100000\d\d$/);
});

test('nửa tranh chỉ vào kho khi tác giả đồng ý; gỡ mảnh thì nét biến khỏi mọi tranh và khỏi file DB', async (t) => {
  const s = setup(t);
  const w = await boot(t, s);
  const [a, b, c] = await Promise.all([w.join({ mark: 1201 }), w.join({ mark: 1202 }), w.join({ mark: 1203 })]);
  const first = await privateRound([a, b]);

  c.send('queue.join');
  assert.equal((await c.wait('searching')).savedAt, null); // không ai đồng ý thì kho trống
  c.send('queue.leave');
  await c.wait('idle');

  assert.equal((await w.call('POST', `/api/pictures/${first}/saved-half`, { cookie: a.cookie })).status, 204);
  a.send('queue.join'); // chỉ có nửa của chính a, nên nửa của b vẫn chưa vào kho
  assert.equal((await a.wait('searching')).savedAt, null);
  a.send('queue.leave');
  c.send('queue.join');
  assert.notEqual((await c.wait('searching')).savedAt, null);
  await c.wait('round');
  c.draw();
  const second = await finish([c]);
  const borrowed = c.last('reveal').pieces.find((p) => p.kind === 'saved');
  assert.deepEqual(borrowed.ops, strokes(a.mark));

  const count = (mark) => readFileSync(s.db, 'latin1').split(`${mark},${mark},${mark},${mark}`).length - 1;
  assert.ok(count(a.mark) > 0);
  assert.equal((await w.call('DELETE', `/api/pictures/${first}/piece`, { cookie: a.cookie })).status, 204);
  const live = await c.wait('reveal'); // người đang xem tranh mượn nửa đó cũng thấy ngay
  for (const pieces of [live.pieces, ...await Promise.all([first, second].map(async (id) => (await w.call('GET', `/api/pictures/${id}`)).json.pieces))]) {
    assert.ok(pieces.some((p) => p.kind === 'removed'));
    assert.ok(!JSON.stringify(pieces).includes(a.mark));
  }
  await w.app.close();
  assert.equal(count(a.mark), 0);
  assert.ok(count(b.mark) > 0 && count(c.mark) > 0); // mảnh người khác giữ nguyên
  assert.deepEqual([a, b, c].flatMap((x) => x.problems), []);
});

// Đúng mốc 90 và 180 ngày: test/store.test.js. Ở đây: khởi động lại sau ngần ấy ngày thì còn lại gì trong DB.
test('sau 90 ngày không còn báo cáo; sau 180 ngày không cột nào còn trỏ tới người chơi, tranh vẫn mở được', async (t) => {
  const s = setup(t);
  const w = await boot(t, s);
  const pair = [await w.join(), await w.join()];
  const [a, b] = pair;
  const kept = await privateRound(pair);
  const other = await privateRound([await w.join(), await w.join()]);
  await w.call('POST', `/api/pictures/${kept}/saved-half`, { cookie: a.cookie });
  await w.call('POST', `/api/pictures/${kept}/block`, { cookie: a.cookie, body: { seat: b.last('reveal').seat } });
  await w.call('POST', `/api/pictures/${other}/report`, { cookie: a.cookie, body: { seat: 0, reason: 'other' } });
  await w.app.close();

  const rows = () => {
    const db = new DatabaseSync(s.db, { readOnly: true });
    const n = (sql) => db.prepare(`SELECT count(*) AS n FROM ${sql}`).get().n;
    const out = {
      players: n('players'), reports: n('reports'), blocks: n('blocks'), seen: n('seen_halves'),
      pieces: n('pieces WHERE player_id IS NOT NULL'), halves: n('saved_halves WHERE player_id IS NOT NULL'),
    };
    db.close();
    return out;
  };
  assert.deepEqual(rows(), { players: 4, reports: 1, blocks: 1, seen: 1, pieces: 4, halves: 1 });
  await (await boot(t, s, { later: 91 * DAY })).app.close();
  assert.deepEqual(rows(), { players: 4, reports: 0, blocks: 1, seen: 1, pieces: 4, halves: 1 });
  const after = await boot(t, s, { later: 181 * DAY });
  assert.deepEqual(rows(), { players: 0, reports: 0, blocks: 0, seen: 0, pieces: 0, halves: 0 });
  const pic = (await after.call('GET', `/api/pictures/${kept}`, { cookie: a.cookie })).json;
  assert.deepEqual([pic.seat, pic.half, pic.pieces.length], [null, 'none', 2]);
});
