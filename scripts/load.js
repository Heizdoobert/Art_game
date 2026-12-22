// node scripts/load.js [số client = 200]: server thật ở một thread riêng, giờ thật, DB tạm.
// Mỗi client vẽ 5 giây rồi bấm xong. In độ trễ; có lỗi hoặc có người không xem được reveal thì exit 1.
// Cũng là nơi giữ client và dữ liệu mẫu dùng chung cho test/server.test.js và test/sim.test.js.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';
import { PROTOCOL_VERSION } from '../shared/config.js';
import { isServerMessage } from '../shared/protocol.js';

// Mọi client giả đều đến từ một địa chỉ.
export const OPEN_LIMITS = {
  socketsPerAddress: Infinity, httpPerAddress: Infinity,
  connects: { burst: 1e6, every: 1 }, newPlayers: { burst: 1e6, every: 1 }, starts: { burst: 1e6, every: 1 },
};

// 60 điểm mỗi nét, 3 nét: đủ nội dung để lưu nửa.
export const strokes = (mark, n = 3) => Array.from({ length: n }, () => ({ c: 1, w: 1, p: Array(120).fill(mark) }));

export function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'art-game-'));
  for (const dir of ['web', 'data', 'server']) mkdirSync(join(root, dir));
  cpSync(join(import.meta.dirname, '../shared'), join(root, 'shared'), { recursive: true });
  const prompts = [1, 2, 3].map((n) => ({ id: `p-${n}`, layouts: [2, 3, 4], vi: `Đề ${n}`, en: `Prompt ${n}` }));
  writeFileSync(join(root, 'data/prompts.json'), JSON.stringify(prompts));
  writeFileSync(join(root, 'data/seed-halves.json'), JSON.stringify([{ prompt: 'p-1', side: 0, ops: strokes(999) }]));
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}

let marks = 0;

// Người chơi giả. `mark` là tọa độ riêng của người này, nên nhìn nét là biết của ai; nối lại thì truyền `mark` cũ.
export function connect(port, { cookie, hello = true, headers = {}, mark = ++marks } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { origin: `http://127.0.0.1:${port}`, ...(cookie && { cookie }), ...headers },
  });
  const waiting = new Set();
  let cursor = 0;
  const c = {
    ws, cookie, setCookie: null, mark, log: [], problems: [], closeCode: null,
    send: (t, rest = {}) => ws.send(JSON.stringify({ t, ...rest })),
    last: (t) => c.log.findLast((m) => m.t === t),
    // Gửi kèm round hiện tại.
    act: (t, rest = {}) => c.send(t, { round: c.last('round').round, ...rest }),
    draw: (n = 3) => strokes(c.mark, n).forEach((op, i) => c.act('draw.set', { i, op })),
    // Message loại `t` kế tiếp, tính từ sau message đã chờ được lần trước.
    wait(t, ok = () => true, ms = 15_000) {
      return new Promise((resolve, reject) => {
        const look = () => {
          const i = c.log.findIndex((m, k) => k >= cursor && m.t === t && ok(m));
          if (i < 0) return;
          cursor = i + 1;
          clearTimeout(timer);
          waiting.delete(look);
          resolve(c.log[i]);
        };
        const timer = setTimeout(() => {
          waiting.delete(look);
          reject(new Error(`chờ ${t} quá lâu; đã nhận: ${c.log.map((m) => m.t)}; close ${c.closeCode}`));
        }, ms);
        waiting.add(look);
        look();
      });
    },
    drop() { ws.terminate(); return c.closed; },
  };
  c.closed = new Promise((resolve) => ws.on('close', (code) => { c.closeCode = code; resolve(code); }));
  ws.on('upgrade', (res) => {
    c.setCookie = res.headers['set-cookie']?.[0];
    c.cookie = c.setCookie?.split(';')[0];
  });
  ws.on('message', (data) => {
    const m = JSON.parse(data);
    if (!isServerMessage(m)) c.problems.push(`sai hợp đồng: ${data}`);
    // Trước reveal chỉ được thấy nét của chính mình. Quét chuỗi thô nên không phụ thuộc tên trường.
    if (m.t !== 'reveal' && [...String(data).matchAll(/"p":\[(-?\d+)/g)].some(([, x]) => Number(x) !== c.mark)) {
      c.problems.push(`lộ nét người khác trong ${m.t}`);
    }
    c.log.push(m);
    [...waiting].forEach((look) => look());
  });
  return new Promise((resolve, reject) => {
    ws.on('error', reject);
    ws.on('unexpected-response', (req, res) => {
      req.destroy();
      reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
    });
    ws.on('open', () => {
      if (!hello) return resolve(c);
      c.send('hello', { v: PROTOCOL_VERSION });
      c.wait('welcome').then(() => resolve(c), reject);
    });
  });
}

const percentiles = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(1);
  return `p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, p99 ${at(0.99)} ms, max ${at(1)} ms (${s.length} mẫu)`;
};

async function main(count) {
  const { root, remove } = makeRoot();
  const worker = new Worker(new URL(import.meta.url), { workerData: { loadTestRoot: root } });
  const port = await new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); });
  const pings = [];
  const reveals = [];
  const doneAt = new Map(); // round -> lúc người cuối bấm xong
  const layouts = {};
  let finished = 0;
  const failures = [];

  async function play(c) {
    c.send('queue.join');
    await c.wait('round', undefined, 60_000);
    const { round, layout } = c.last('round');
    for (let i = 0; i < 20; i++) { // 5 giây, mỗi 250 ms một op như client thật
      c.act('draw.set', { i, op: strokes(c.mark, 1)[0] });
      if (i % 2) {
        const t = performance.now();
        c.send('ping', { id: i });
        await c.wait('pong', (m) => m.id === i);
        pings.push(performance.now() - t);
      }
      await sleep(250);
    }
    doneAt.set(round, performance.now());
    c.act('done', { value: true });
    const reveal = await c.wait('reveal');
    reveals.push(performance.now() - doneAt.get(round));
    layouts[layout] = (layouts[layout] ?? 0) + 1 / (c.last('round').partner === 'live' ? layout : 1);
    if (reveal.pieces[reveal.seat].ops.length !== 20) c.problems.push('reveal thiếu nét');
    c.problems.push(...c.log.filter((m) => m.t === 'error').map((m) => `error ${m.code}`));
    if (c.problems.length) throw new Error(c.problems[0]);
    finished++;
  }

  const start = performance.now();
  const clients = (await Promise.all(Array.from({ length: count }, () => connect(port).catch((e) => { failures.push(e.message); }))))
    .filter(Boolean);
  console.log(`${clients.length}/${count} client kết nối trong ${Math.round(performance.now() - start)} ms`);
  await Promise.all(clients.map((c) => play(c).catch((e) => failures.push(e.message))));
  clients.forEach((c) => c.ws.close());
  worker.postMessage('stop');
  await new Promise((resolve) => worker.once('exit', resolve));
  remove();

  console.log(`${finished}/${count} client xem được reveal, số phòng theo layout: ${JSON.stringify(layouts)}`);
  if (pings.length) console.log(`ping -> pong:             ${percentiles(pings)}`);
  if (reveals.length) console.log(`người cuối xong -> reveal: ${percentiles(reveals)}`);
  console.log(`lỗi: ${failures.length}${failures.length ? ` (${[...new Set(failures)].slice(0, 5).join('; ')})` : ''}`);
  if (finished !== count || failures.length) process.exitCode = 1;
}

if (!isMainThread && workerData?.loadTestRoot) {
  const app = await startServer({ port: 0, root: workerData.loadTestRoot, limits: OPEN_LIMITS });
  parentPort.once('message', () => app.close());
  parentPort.postMessage(app.port);
} else if (import.meta.main) {
  const count = Number(process.argv[2] ?? 200);
  if (Number.isInteger(count) && count > 0) await main(count);
  else {
    console.error('Cách dùng: node scripts/load.js [số client]');
    process.exitCode = 1;
  }
}
