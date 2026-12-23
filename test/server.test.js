import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect as tcp } from 'node:net';
import { join } from 'node:path';
import { startServer } from '../server/index.js';
import { openStore } from '../server/store.js';
import { addressKey, clientAddress, createLimiter } from '../server/limits.js';
import { connect, makeRoot, strokes } from '../scripts/load.js';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION } from '../shared/config.js';
import { isServerMessage } from '../shared/protocol.js';

const DAY = 86_400_000;
const INDEX = '<!doctype html><title>trang</title>';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Giờ thật nhưng timer nhanh gấp 20: đếm ngược 150 ms, ghép 2 người sau 400 ms.
const fast = (speed = 20) => {
  const start = Date.now();
  return {
    now: () => start + Math.floor((Date.now() - start) * speed),
    setTimeout: (fn, ms) => setTimeout(fn, ms / speed),
    clearTimeout,
  };
};

async function boot(t, { prepare, ...options } = {}) {
  const { root, remove } = makeRoot();
  writeFileSync(join(root, 'web/index.html'), INDEX);
  writeFileSync(join(root, 'web/app.js'), 'export {};');
  writeFileSync(join(root, 'server/index.js'), 'BÍ MẬT');
  prepare?.(root);
  const errors = [];
  const app = await startServer({ port: 0, root, log: (e) => errors.push(e), ...options });
  t.after(async () => { await app.close(); remove(); });
  const base = `http://127.0.0.1:${app.port}`;
  return {
    app, root, base, errors,
    join: (opts) => connect(app.port, opts),
    call: (method, path, { cookie, body, headers } = {}) => fetch(base + path, {
      method,
      headers: {
        origin: base,
        ...(cookie && { cookie }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
    // fetch tự rút gọn "..", nên đường dẫn thô phải gửi bằng http.request.
    raw: (path, headers = {}) => new Promise((resolve, reject) => {
      request({ port: app.port, host: '127.0.0.1', path, headers }, async (res) => {
        let text = '';
        for await (const chunk of res) text += chunk;
        resolve({ status: res.statusCode, headers: res.headers, text });
      }).on('error', reject).end();
    }),
  };
}

const code = async (res) => [res.status, (await res.json()).code];

// Hai người chơi xong một vòng, đang cùng xem reveal.
async function played(t, options) {
  const w = await boot(t, { clock: fast(), ...options });
  const [a, b] = await Promise.all([w.join(), w.join()]);
  a.send('room.create');
  b.send('room.join', { code: (await a.wait('lobby')).code });
  await a.wait('lobby', (m) => m.count === 2);
  a.send('room.start');
  await Promise.all([a, b].map((c) => c.wait('round')));
  for (const c of [a, b]) { c.draw(); c.act('done', { value: true }); }
  await Promise.all([a, b].map((c) => c.wait('reveal')));
  const id = a.last('round').round;
  return { ...w, a, b, id, api: `/api/pictures/${id}` };
}

// --- File tĩnh và trang ---

test('trang, module dùng chung, header an toàn, 304', async (t) => {
  const w = await boot(t);
  for (const path of ['/', '/?theme=a', '/r/ABCDEFGH', `/p/${'x'.repeat(22)}`]) {
    const res = await w.call('GET', path);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), INDEX);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    const csp = res.headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /unsafe|\*|https?:|data:/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('set-cookie'), null);
  }
  const js = await w.call('GET', '/shared/config.js');
  assert.match(js.headers.get('content-type'), /^text\/javascript/);
  assert.equal((await w.raw('/shared/config.js', { 'if-none-match': js.headers.get('etag') })).status, 304);
  assert.equal((await w.call('GET', '/app.js')).status, 200);
});

test('không phục vụ gì ngoài web/ và shared/', async (t) => {
  const w = await boot(t, {
    prepare(root) {
      writeFileSync(join(root, 'web/.env.js'), 'BÍ MẬT');
      writeFileSync(join(root, 'web/notes.sqlite'), 'BÍ MẬT');
      mkdirSync(join(root, 'web/dir.js'));
      symlinkSync(join(root, 'server/index.js'), join(root, 'web/link.js'));
    },
  });
  for (const path of [
    '/../server/index.js', '/shared/../server/index.js', '/shared/..%2fserver/index.js', '/%2e%2e/server/index.js',
    '/..\\server\\index.js', '/server/index.js', '/data/prompts.json', '/data/game.sqlite', '/game.sqlite', '/.env.js',
    '/notes.sqlite', '/link.js', '/dir.js', '//server/index.js', '/web/index.html', '/app.js%00.html', '/%', '/package.json',
    `http://127.0.0.1:${w.app.port}/app.js`, '/r/abc', '/r/ABCDEFG0', '/p/x', `/${'a/'.repeat(1000)}a.js`,
  ]) {
    const res = await w.raw(path);
    assert.deepEqual([res.status, res.text], [404, '{"code":"not_found"}'], path);
  }
  assert.deepEqual(w.errors, []);
});

test('chưa có HTML thì trả 404, phần còn lại vẫn chạy', async (t) => {
  const w = await boot(t, { prepare: (root) => rmSync(join(root, 'web'), { recursive: true }) });
  assert.deepEqual(await code(await w.call('GET', '/')), [404, 'not_found']);
  assert.equal((await w.call('GET', '/shared/config.js')).status, 200);
  assert.equal((await w.join()).last('welcome').state, 'idle');
});

test('đường dẫn lạ: trình duyệt nhận trang với status 404, còn lại là JSON', async (t) => {
  const w = await boot(t);
  const accept = 'text/html,application/xhtml+xml,*/*;q=0.8';
  for (const path of ['/p/nope', '/xyz', '/r/abc', '/../server/index.js', '/data/game.sqlite']) {
    const res = await w.raw(path, { accept, 'if-none-match': '*' });
    assert.deepEqual([res.status, res.text], [404, INDEX], path);
    assert.match(res.headers['content-type'], /^text\/html/);
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
  for (const [path, value] of [['/api/pictures/nope', accept], ['/api/xyz', accept], ['/no.css', 'text/css,*/*;q=0.1'], ['/no.js', '*/*']]) {
    const res = await w.raw(path, { accept: value });
    assert.deepEqual([res.status, res.text], [404, '{"code":"not_found"}'], path);
  }
  assert.deepEqual(await code(await w.call('POST', '/xyz', { headers: { accept } })), [404, 'not_found']);
});

// --- Danh tính, Origin, địa chỉ ---

test('cookie: HttpOnly, SameSite, không Secure khi chạy http; nối lại là cùng một người', async (t) => {
  const w = await boot(t);
  const a = await w.join();
  assert.match(a.setCookie, /^player=[\w-]{43}; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax$/);
  a.send('queue.join');
  await a.wait('searching');
  const b = await w.join({ cookie: a.cookie });
  assert.equal(b.cookie, a.cookie);
  assert.equal(b.last('welcome').state, 'queued');
  await b.wait('searching');
  assert.equal((await a.wait('idle')).reason, 'replaced');
  assert.equal(await a.closed, 4000);
  // Đã xác thực gần đây thì không ghi DB nữa.
  const auth = t.mock.method(w.app.store, 'authenticate');
  await w.call('GET', `/api/pictures/${'x'.repeat(22)}`, { cookie: a.cookie });
  assert.equal(auth.mock.callCount(), 0);
  const c = await w.join({ cookie: `player=${'x'.repeat(43)}` });
  assert.notEqual(c.cookie, `player=${'x'.repeat(43)}`);
});

test('PUBLIC_ORIGIN https: cookie Secure, chỉ nhận đúng Origin đó', async (t) => {
  const w = await boot(t, { publicOrigin: 'https://ve.example' });
  const a = await w.join({ headers: { origin: 'https://ve.example' } });
  assert.match(a.setCookie, /^__Host-player=.*; HttpOnly; SameSite=Lax; Secure$/);
  await assert.rejects(w.join(), { status: 403 });
});

test('WebSocket sai Origin, thiếu Origin, DNS rebinding hoặc sai đường dẫn đều bị từ chối', async (t) => {
  const w = await boot(t);
  const { port } = w.app;
  for (const headers of [
    { origin: 'http://evil.example' }, { origin: 'null' }, { origin: '' }, { origin: `https://127.0.0.1:${port}` },
    { origin: `http://127.0.0.1:${port + 1}` }, { origin: `http://evil.example:${port}`, host: `evil.example:${port}` },
  ]) await assert.rejects(w.join({ headers }), { status: 403 }, JSON.stringify(headers));
  await w.join({ headers: { origin: `http://localhost:${port}`, host: `localhost:${port}` } });
  await w.join({ headers: { origin: `http://192.168.1.5:${port}`, host: `192.168.1.5:${port}` } });
  const res = await w.raw('/khac', { connection: 'upgrade', upgrade: 'websocket', origin: w.base });
  assert.equal(res.status, 404);
});

test('mọi POST và DELETE sai Origin đều bị từ chối, dù có cookie đúng', async (t) => {
  const w = await played(t);
  for (const [method, action, body] of [
    ['DELETE', 'piece'], ['POST', 'saved-half'], ['DELETE', 'saved-half'],
    ['POST', 'block', { seat: 0 }], ['POST', 'report', { seat: 0, reason: 'other' }],
  ]) {
    for (const origin of ['http://evil.example', 'null']) {
      const res = await w.call(method, `${w.api}/${action}`, { cookie: w.a.cookie, body, headers: { origin } });
      assert.deepEqual(await code(res), [403, 'forbidden'], `${method} ${action}`);
    }
  }
  assert.equal((await w.call('GET', w.api)).status, 200);
});

test('địa chỉ: gộp IPv6 theo /64, bỏ qua X-Forwarded-For trừ khi bật', () => {
  assert.equal(addressKey('::ffff:10.0.0.1'), '10.0.0.1');
  assert.equal(addressKey('2001:db8:1:2:3:4:5:6'), addressKey('2001:0db8:1:2::9'));
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  assert.equal(addressKey('::1'), '0:0:0:0');
  const req = (xff) => ({ headers: { 'x-forwarded-for': xff }, socket: { remoteAddress: '10.0.0.9' } });
  assert.equal(clientAddress(req('1.1.1.1'), false), '10.0.0.9');
  assert.equal(clientAddress(req('1.1.1.1, 2.2.2.2'), true), '2.2.2.2');
  assert.equal(clientAddress(req('rác'), true), '10.0.0.9');
  assert.equal(clientAddress(req(undefined), true), '10.0.0.9');
});

// --- Giới hạn ---

test('limiter hồi dần và không giữ quá số khóa tối đa', () => {
  let time = 0;
  const take = createLimiter({ burst: 2, every: 100 }, () => time, 3);
  assert.deepEqual([take('a'), take('a'), take('a')], [true, true, false]);
  time = 100;
  assert.deepEqual([take('a'), take('a')], [true, false]);
  for (let i = 0; i < 1000; i++) take(i);
  assert.equal(take.size(), 3);
});

test('quá số socket hoặc số lần tạo người mới của một địa chỉ thì 429', async (t) => {
  const w = await boot(t, { limits: { socketsPerAddress: 2, newPlayers: { burst: 3, every: 1e9 } } });
  const a = await w.join();
  const b = await w.join();
  await assert.rejects(w.join(), { status: 429 });
  await Promise.all([a.drop(), b.drop()]);
  await sleep(50);
  await (await w.join()).drop();
  await sleep(50);
  await assert.rejects(w.join(), { status: 429 });
  await w.join({ cookie: a.cookie }); // người cũ vẫn vào được
});

// Kết nối thô từ một địa chỉ loopback cho trước.
function open(t, port, text = '', localAddress = '127.0.0.1') {
  const socket = tcp({ port, host: '127.0.0.1', localAddress });
  socket.on('error', () => {});
  t.after(() => socket.destroy());
  const c = { socket, text: '', closed: false };
  socket.on('data', (d) => { c.text += d; });
  socket.on('close', () => { c.closed = true; });
  return new Promise((resolve) => socket.on('connect', () => { socket.write(text); resolve(c); }));
}

test('một địa chỉ mở nhiều kết nối TCP không chiếm hết chỗ của người khác', async (t) => {
  const w = await boot(t, { limits: { httpPerAddress: 5, connections: 10 } });
  const list = [];
  for (let i = 0; i < 12; i++) list.push(await open(t, w.app.port));
  await sleep(50);
  assert.equal(list.filter((c) => c.closed).length, 7);
  const get = 'GET / HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n';
  const other = await open(t, w.app.port, get, '127.0.0.2');
  await sleep(50);
  assert.match(other.text, /^HTTP\/1.1 200/);
  list.forEach((c) => c.socket.destroy());
  await sleep(50);
  assert.equal((await w.call('GET', '/')).status, 200); // ngắt thì được trả chỗ
});

test('sau proxy: đếm request theo địa chỉ thật, không khóa cả proxy; bỏ đi giữa chừng thì trả chỗ', async (t) => {
  const w = await boot(t, { trustProxy: true, limits: { httpPerAddress: 5 } });
  const slow = (ip) => `POST /api/pictures/${'x'.repeat(22)}/report HTTP/1.1\r\nHost: a\r\nX-Forwarded-For: ${ip}\r\nContent-Length: 50\r\n\r\n{`;
  const from = async (ip) => (await w.raw('/', { 'x-forwarded-for': `9.9.9.9, ${ip}` })).status;
  const list = [];
  for (let i = 0; i < 8; i++) list.push(await open(t, w.app.port, slow('1.1.1.1')));
  await sleep(50);
  assert.equal(list.filter((c) => c.text.startsWith('HTTP/1.1 429')).length, 3);
  assert.deepEqual([await from('1.1.1.1'), await from('2.2.2.2')], [429, 200]);
  list.forEach((c) => c.socket.destroy());
  await sleep(50);
  assert.equal(await from('1.1.1.1'), 200);

  // Một kết nối dồn nhiều request (pipelining) rồi bỏ đi khi response còn xếp hàng.
  writeFileSync(join(w.root, 'web/app.js'), '/'.repeat(50_000));
  const flood = await open(t, w.app.port, 'GET /app.js HTTP/1.1\r\nHost: a\r\nX-Forwarded-For: 3.3.3.3\r\n\r\n'.repeat(100));
  await sleep(200);
  assert.ok(flood.text.split('HTTP/1.1 200').length - 1 < 50, 'phần lớn phải bị từ chối');
  writeFileSync(join(w.root, 'web/app.js'), '/'.repeat(8_000_000));
  const gone = await open(t, w.app.port, 'GET /app.js HTTP/1.1\r\nHost: a\r\nX-Forwarded-For: 4.4.4.4\r\n\r\n'.repeat(100));
  gone.socket.pause(); // response đầu kẹt trên đường, các response sau phải xếp hàng
  await sleep(200);
  // Windows loopback nhận trọn vài response đầu vào bộ đệm hệ điều hành dù bên kia không đọc (đo được 2, kể cả 64 MB),
  // nên các chỗ đó đã trả. Lấp lại bằng 2 request dở: 429 vẫn đòi response xếp hàng của `gone` giữ ít nhất 3 chỗ.
  const refill = [await open(t, w.app.port, slow('4.4.4.4')), await open(t, w.app.port, slow('4.4.4.4'))];
  await sleep(50);
  assert.equal(await from('4.4.4.4'), 429);
  refill.forEach((c) => c.socket.destroy());
  gone.socket.destroy();
  await sleep(200);
  assert.deepEqual([await from('3.3.3.3'), await from('4.4.4.4')], [200, 200]);
  assert.deepEqual(w.errors, []);
});

test('số lần vào vòng của một địa chỉ có giới hạn, vì mỗi vòng là một tranh được giữ mãi', async (t) => {
  const w = await played(t, { limits: { starts: { burst: 3, every: 1e9 } } }); // tạo phòng + vào phòng: còn 1
  w.a.act('rematch');
  await w.a.wait('rematch');
  for (const [c, send] of [
    [w.b, (c) => c.act('rematch')], [w.b, (c) => c.send('queue.join')], [w.b, (c) => c.send('room.create')],
    [w.b, (c) => c.send('room.join', { code: 'ABCDEFGH' })],
  ]) {
    send(c);
    assert.equal((await c.wait('error')).code, 'rate_limited');
  }
});

test('message rác, nhị phân, quá lớn, quá nhanh: chỉ socket đó chịu, server vẫn chạy', async (t) => {
  const w = await boot(t);
  const good = await w.join();
  const bad = await w.join();
  for (const raw of ['', '{', 'null', '[]', '{"t":"__proto__"}', '{"t":"queue.join","x":1}', Buffer.from([1, 2])]) {
    bad.ws.send(raw);
    assert.equal((await bad.wait('error')).code, 'bad_message');
  }
  for (const t of ['room.start', 'room.leave', 'queue.leave']) {
    bad.send(t);
    assert.equal((await bad.wait('error')).code, 'wrong_state');
  }
  bad.ws.send('x'.repeat(MAX_MESSAGE_BYTES + 1));
  assert.equal(await bad.closed, 1009);

  const flood = await w.join();
  for (let i = 0; i < 60; i++) flood.send('ping', { id: i });
  await flood.wait('error', (m) => m.code === 'rate_limited');
  assert.equal(flood.closeCode, null);
  for (let i = 0; i < 200; i++) flood.send('ping', { id: i });
  assert.equal(await flood.closed, 1006);

  const heavy = await w.join();
  for (let i = 0; i < 4; i++) heavy.ws.send('x'.repeat(MAX_MESSAGE_BYTES - 1));
  await heavy.wait('error', (m) => m.code === 'rate_limited');

  good.send('ping', { id: 5 });
  await good.wait('pong');
  assert.deepEqual(w.errors, []);
});

test('hello: sai phiên bản thì đóng, message khác bị từ chối, im lặng thì bị ngắt', async (t) => {
  const w = await boot(t, { limits: { heartbeatMs: 100 } });
  const old = await w.join({ hello: false });
  old.send('hello', { v: PROTOCOL_VERSION + 1 });
  assert.equal((await old.wait('error')).code, 'version');
  assert.equal(await old.closed, 4001);
  const silent = await w.join({ hello: false });
  silent.send('queue.join');
  assert.equal((await silent.wait('error')).code, 'wrong_state');
  assert.equal(await silent.closed, 1006);
  const alive = await w.join();
  const frozen = await w.join();
  frozen.ws._socket.pause(); // mất mạng đột ngột: không pong, không FIN
  while (w.app.hub.stats().sockets !== 1) await sleep(20);
  assert.equal(alive.closeCode, null);
  frozen.ws.terminate();
});

// --- Hàng đợi, phòng riêng ---

test('hủy tìm phòng; bấm tìm hai lần không mất chỗ', async (t) => {
  const w = await boot(t);
  const a = await w.join();
  a.send('queue.join');
  const { since } = await a.wait('searching');
  a.send('queue.join');
  assert.equal((await a.wait('searching')).since, since);
  a.send('queue.leave');
  assert.equal((await a.wait('idle')).reason, 'cancelled');
  assert.equal(w.app.hub.stats().queue, 0);
});

test('phòng riêng: vào bằng mã, mã sai và phòng đang chơi cùng một lỗi, giới hạn số lần thử', async (t) => {
  const w = await boot(t, { clock: fast(), limits: { codes: { burst: 3, every: 1e9 } } });
  const [a, b, c] = await Promise.all([w.join(), w.join(), w.join()]);
  a.send('room.create');
  const { code: old } = await a.wait('lobby');
  a.send('room.create'); // rời sảnh cũ
  const { code: room } = await a.wait('lobby');
  assert.ok(room !== old && w.app.hub.stats().rooms === 1);
  b.send('queue.join');
  await b.wait('searching');
  b.send('room.join', { code: room });
  assert.equal((await b.wait('lobby')).isHost, false);
  assert.equal(w.app.hub.stats().queue, 0);
  a.send('room.start');
  await b.wait('round');
  for (const code of [room, 'ABCDEFGH', room]) {
    c.send('room.join', { code });
    assert.equal((await c.wait('error')).code, 'room_unavailable');
  }
  c.send('room.join', { code: room });
  assert.equal((await c.wait('error')).code, 'rate_limited');
  // Đang chơi thì không đi chỗ khác được; đang xem reveal thì được.
  b.send('queue.join');
  assert.equal((await b.wait('error')).code, 'wrong_state');
  [a, b].forEach((x) => x.act('done', { value: true }));
  await b.wait('reveal');
  b.send('room.join', { code: room }); // tải lại trang ở chính phòng đó: không bị đẩy ra
  await b.wait('reveal');
  b.send('queue.join');
  await b.wait('idle');
  await b.wait('searching');
  a.send('room.create');
  await a.wait('lobby', (m) => m.code !== room);
  assert.deepEqual(w.app.hub.stats(), { sockets: 3, queue: 1, rooms: 1, members: 1, codes: 1 });
});

test('tab mới thay tab cũ giữa vòng: người kia không thấy offline, tab cũ hết quyền', async (t) => {
  const w = await boot(t, { clock: fast() });
  const [a, b] = await Promise.all([w.join(), w.join()]);
  [a, b].forEach((c) => c.send('queue.join'));
  await Promise.all([a, b].map((c) => c.wait('round')));
  a.ws._socket.pause(); // tab cũ chưa biết mình bị thay, vẫn gửi tiếp
  const a2 = await w.join({ cookie: a.cookie });
  a.act('done', { value: true });
  await sleep(100);
  a.ws._socket.resume();
  assert.equal(await a.closed, 4000);
  await a2.wait('round');
  a2.send('ping', { id: 1 });
  await a2.wait('pong');
  assert.ok(b.log.every((m) => m.t !== 'peers' || m.seats.every((s) => s.status === 'drawing')));
});

// --- API tranh ---

test('gỡ mảnh: người đang xem reveal thấy ngay, link cũng đổi, không gỡ được lần hai hay mảnh người khác', async (t) => {
  const w = await played(t);
  const get = async (cookie) => (await w.call('GET', w.api, { cookie })).json();
  const pic = await get();
  assert.ok(isServerMessage(pic));
  assert.deepEqual([pic.t, pic.seat, pic.half], ['reveal', null, 'none']);
  const { seat } = w.a.last('round');
  assert.deepEqual([(await get(w.a.cookie)).seat, (await get(w.a.cookie)).half], [seat, 'can_save']);

  assert.equal((await w.call('POST', `${w.api}/saved-half`, { cookie: w.a.cookie })).status, 204);
  assert.equal((await get(w.a.cookie)).half, 'saved');
  assert.equal((await w.call('DELETE', `${w.api}/saved-half`, { cookie: w.a.cookie })).status, 204);
  assert.deepEqual(await code(await w.call('DELETE', `${w.api}/saved-half`, { cookie: w.a.cookie })), [403, 'forbidden']);

  const stranger = await w.join();
  for (const cookie of [undefined, stranger.cookie]) {
    assert.deepEqual(await code(await w.call('DELETE', `${w.api}/piece`, { cookie })), [403, 'forbidden']);
  }
  assert.equal((await w.call('DELETE', `${w.api}/piece`, { cookie: w.a.cookie })).status, 204);
  const seen = await w.b.wait('reveal');
  assert.deepEqual(seen.pieces[seat], { seat, kind: 'removed', ops: [] });
  assert.deepEqual(seen.pieces[1 - seat].ops, strokes(w.b.mark));
  assert.deepEqual((await get()).pieces, seen.pieces);
});

test('body: sai loại, sai trường, quá lớn đều bị từ chối', async (t) => {
  const w = await played(t);
  const send = async (body, headers) =>
    code(await w.call('POST', `${w.api}/report`, { cookie: w.a.cookie, body, headers }));
  assert.deepEqual(await send('{'), [400, 'bad_request']);
  assert.deepEqual(await send({ seat: 9, reason: 'other' }), [400, 'bad_request']);
  assert.deepEqual(await send({ seat: 0, reason: 'other', x: 1 }), [400, 'bad_request']);
  assert.deepEqual(await send({ seat: 0, reason: 'other' }, { 'content-type': 'text/plain' }), [400, 'bad_request']);
  assert.deepEqual(await send('x'.repeat(5_000)), [413, 'bad_request']);
  assert.deepEqual(await code(await w.call('PUT', w.api)), [404, 'not_found']);
  assert.deepEqual(await code(await w.call('GET', '/api/pictures/../x')), [404, 'not_found']);
  assert.deepEqual(await code(await w.call('GET', `/api/pictures/${'z'.repeat(22)}`)), [404, 'not_found']);
  assert.equal((await w.call('GET', w.api)).status, 200);
});

test('chặn rồi báo cáo: tranh ẩn với người ngoài; báo cáo và API có giới hạn', async (t) => {
  const w = await played(t, { limits: { reports: { burst: 2, every: 1e9 }, api: { burst: 12, every: 1e9 } } });
  const other = w.b.last('round').seat;
  assert.deepEqual(await code(await w.call('POST', `${w.api}/block`, { body: { seat: other } })), [403, 'forbidden']);
  assert.equal((await w.call('POST', `${w.api}/block`, { cookie: w.a.cookie, body: { seat: other } })).status, 204);
  const report = (extra) => w.call('POST', `${w.api}/report`, { body: { seat: other, reason: 'other' }, ...extra });
  assert.equal((await report()).status, 204); // có link là báo cáo được, không cần cookie
  assert.deepEqual(await code(await w.call('GET', w.api)), [404, 'not_found']);
  assert.equal((await report()).status, 204);
  assert.deepEqual(await code(await report({ headers: { 'x-forwarded-for': '9.9.9.9' } })), [429, 'rate_limited']);
  let last;
  for (let i = 0; i < 12; i++) last = await w.call('GET', w.api);
  assert.deepEqual(await code(last), [429, 'rate_limited']);
});

test('lỗi bên trong chỉ trả mã, không lộ chi tiết', async (t) => {
  const w = await played(t);
  t.mock.method(w.app.store, 'getPicture', () => { throw new Error('SQL bí mật'); });
  const res = await w.call('GET', w.api);
  assert.equal(res.status, 500);
  assert.equal(await res.text(), '{"code":"bad_request"}');
  assert.equal(w.errors[0].message, 'SQL bí mật');
});

// --- Sức chịu lỗi, khởi động, tắt ---

test('một phòng ném lỗi trong timer: chỉ phòng đó đóng', async (t) => {
  const w = await boot(t, { clock: fast() });
  const [a, b, c] = await Promise.all([w.join(), w.join(), w.join()]);
  c.send('room.create');
  await c.wait('lobby');
  const broken = t.mock.method(Math, 'random', () => { throw new Error('phòng hỏng'); }); // chốt đề khi hết đếm ngược
  [a, b].forEach((x) => x.send('queue.join'));
  await Promise.all([a, b].map((x) => x.wait('matched')));
  for (const x of [a, b]) assert.equal((await x.wait('idle')).reason, 'expired');
  broken.mock.restore();
  assert.equal(w.errors[0].message, 'phòng hỏng');
  assert.deepEqual(w.app.hub.stats(), { sockets: 3, queue: 0, rooms: 1, members: 1, codes: 1 });
  [a, b].forEach((x) => x.send('queue.join'));
  await Promise.all([a, b].map((x) => x.wait('round')));
});

test('khởi động: nạp nửa mẫu một lần, dọn dữ liệu cũ ngay và mỗi ngày', async (t) => {
  let app;
  const old = {};
  const w = await boot(t, {
    clock: fast(1e6), // một ngày mất 86 ms
    prepare(root) {
      const store = openStore(join(root, 'data/game.sqlite'));
      old.token = store.createPlayer(Date.now() - 181 * DAY).token;
      store.seedHalves([{ prompt: 'p-1', side: 0, ops: strokes(999) }]);
      store.close();
    },
  });
  ({ app } = w);
  assert.equal(app.store.authenticate(old.token, Date.now()), null);
  const { playerId } = app.store.createPlayer(0);
  assert.equal(app.store.chooseHalf(playerId).kind, 'seed');
  const again = app.store.createPlayer(0); // last_seen rất cũ: lần dọn sau phải xóa
  await sleep(300);
  assert.equal(app.store.authenticate(again.token, 0), null);
  assert.deepEqual(w.errors, []);
});

test('dữ liệu hoặc cấu hình sai thì không chạy và nói rõ lý do', async () => {
  const cases = [
    ['prompts.json', null, /Thiếu file .*prompts\.json/],
    ['prompts.json', '[', /Không đọc được .*prompts\.json/],
    ['prompts.json', '[{"id":"a"}]', /prompts\.json không hợp lệ:\n  prompts\[0\]/],
    ['prompts.json', '[{"id":"p-1","layouts":[2],"vi":"a","en":"a"}]', /không có đề nào cho layout 3\n.*layout 4/],
    ['seed-halves.json', '[{"prompt":"khong-co","side":0,"ops":[]}]', /seed-halves\.json không hợp lệ:.*\n?.*khong-co/],
  ];
  for (const [name, content, expected] of cases) {
    const { root, remove } = makeRoot();
    if (content === null) rmSync(join(root, 'data', name));
    else writeFileSync(join(root, 'data', name), content);
    await assert.rejects(startServer({ port: 0, root, log() {} }), expected);
    remove();
  }
  await assert.rejects(startServer({ port: 0, publicOrigin: 'https://a.example/x' }), /PUBLIC_ORIGIN/);
});

test('tắt sạch: socket nhận 1001, cổng được trả, tranh vẫn còn khi mở lại', async (t) => {
  const w = await played(t);
  await Promise.all([w.app.close(), w.app.close()]);
  assert.equal(await w.a.closed, 1001);
  await assert.rejects(fetch(w.base));
  const again = await startServer({ port: w.app.port, root: w.root });
  assert.equal((await fetch(`${w.base}${w.api}`)).status, 200);
  await again.close();
  assert.deepEqual(w.errors, []);
});

test('chạy như npm start: in địa chỉ, SIGTERM thì thoát 0; cổng bận thì báo rõ', async (t) => {
  const w = await boot(t);
  // Windows không có tín hiệu: child.kill('SIGTERM') giết thẳng tiến trình. Ở đó con nhận message qua IPC
  // rồi tự phát 'SIGTERM', nên vẫn chạy đúng đoạn tắt server trong server/index.js.
  const windows = process.platform === 'win32';
  const relay = "data:text/javascript,process.once('message',()=>{process.disconnect();process.emit('SIGTERM')});process.channel.unref()";
  const run = (env) => {
    const child = spawn(process.execPath, [...(windows ? ['--import', relay] : []), join(import.meta.dirname, '../server/index.js')], {
      env: { ...process.env, DB_PATH: join(w.root, 'run.sqlite'), ...env },
      stdio: ['pipe', 'pipe', 'pipe', ...(windows ? ['ipc'] : [])],
    });
    t.after(() => child.kill('SIGKILL'));
    const out = { text: '' };
    child.stdout.on('data', (d) => { out.text += d; });
    child.stderr.on('data', (d) => { out.text += d; });
    return { child, out };
  };
  const busy = run({ PORT: String(w.app.port) });
  assert.equal((await once(busy.child, 'close'))[0], 1);
  assert.match(busy.out.text, /đang được dùng/);
  const ok = run({ PORT: '0' });
  while (!/http:\S+:\d+/.test(ok.out.text)) {
    assert.equal(ok.child.exitCode, null, ok.out.text);
    await sleep(20);
  }
  const exit = once(ok.child, 'exit');
  if (windows) ok.child.send('SIGTERM');
  else ok.child.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
});

test('sau Cloudflare: đếm theo CF-Connecting-IP, bỏ qua X-Forwarded-For', () => {
  const at = (headers, trust = 'cloudflare') => clientAddress({ headers, socket: { remoteAddress: '10.0.0.1' } }, trust);
  assert.equal(at({ 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '6.6.6.6, 9.9.9.9' }), '1.1.1.1');
  assert.equal(at({ 'x-forwarded-for': '6.6.6.6' }), '10.0.0.1');
  assert.equal(at({ 'cf-connecting-ip': 'rác' }), '10.0.0.1');
  assert.equal(at({ 'cf-connecting-ip': '6.6.6.6', 'x-forwarded-for': '2.2.2.2' }, true), '2.2.2.2'); // chế độ thường không tin nó
  assert.equal(at({ 'cf-connecting-ip': '6.6.6.6' }, false), '10.0.0.1');
});
