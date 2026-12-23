// node scripts/load.js [số client = 200] [puzzle | guess | both | escape]: server thật ở một thread riêng, giờ thật, DB tạm.
// puzzle (mặc định): mỗi client vẽ 5 giây rồi bấm xong. guess: chơi trọn trận, mỗi lượt vẽ 5 giây rồi mọi người đoán đúng, có cả trò chuyện và cảm xúc.
// both: chia đôi số client cho hai chế độ đó. escape: chơi trọn trận Thoát nạn, lượt lẻ thắng, lượt chẵn thua cho đến hết mạng.
// In độ trễ; có lỗi hoặc có người không chơi được đến cuối thì exit 1.
// Cũng là nơi giữ client và dữ liệu mẫu dùng chung cho test/server.test.js và test/sim.test.js.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';
import { GUESS_TWICE_MAX, PROTOCOL_VERSION } from '../shared/config.js';
import { CHALLENGES, limitAt } from '../shared/escape.js';
import { isServerMessage } from '../shared/protocol.js';

// Mọi client giả đều đến từ một địa chỉ.
export const OPEN_LIMITS = {
  socketsPerAddress: Infinity, httpPerAddress: Infinity,
  connects: { burst: 1e6, every: 1 }, newPlayers: { burst: 1e6, every: 1 }, starts: { burst: 1e6, every: 1 },
};

// 60 điểm mỗi nét, 3 nét: đủ nội dung để lưu nửa.
export const strokes = (mark, n = 3) => Array.from({ length: n }, () => ({ c: 1, w: 1, p: Array(120).fill(mark) }));

// Từ mẫu dài và lạ, nên thấy trong chuỗi là chắc chắn bị lộ.
export const WORDS = Array.from('abcdefghijkl', (c) => (
  { id: `w-${c}`, topic: 'object', vi: `từ ${c.repeat(9)}`, en: `word ${c.repeat(9)}`, also: [`also ${c.repeat(9)}`] }));

export function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'art-game-'));
  for (const dir of ['web', 'data', 'server']) mkdirSync(join(root, dir));
  cpSync(join(import.meta.dirname, '../shared'), join(root, 'shared'), { recursive: true });
  const prompts = [1, 2, 3].map((n) => ({ id: `p-${n}`, layouts: [2, 3, 4], vi: `Đề ${n}`, en: `Prompt ${n}` }));
  writeFileSync(join(root, 'data/prompts.json'), JSON.stringify(prompts));
  writeFileSync(join(root, 'data/seed-halves.json'), JSON.stringify([{ prompt: 'p-1', side: 0, ops: strokes(999) }]));
  writeFileSync(join(root, 'data/words.json'), JSON.stringify(WORDS));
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
    act: (t, rest = {}) => c.send(t, { round: c.log.findLast((m) => ['round', 'guess.state', 'escape.state'].includes(m.t)).round, ...rest }),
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
    // Vẽ & đoán: isServerMessage không cho người đoán nhận `word` hay `choices`; ở đây tìm cả trong chuỗi thô.
    // Chữ của chính mình, của lượt trước, hoặc nhận sau khi đã đoán ra thì được.
    if (m.t === 'guess.state') Object.assign(c, { secret: m.phase === 'draw' && m.seat !== m.drawer, seat: m.seat });
    const said = m.t === 'guess.said' ? [m] : m.t === 'guess.feed' ? m.items.filter((s) => s.round === m.round) : null;
    if (said?.some((s) => s.seat === c.seat && s.result === 'right')) c.secret = false;
    const seen = said ? JSON.stringify(said.filter((s) => s.seat !== c.seat)) : String(data);
    if (c.secret && (said?.some((s) => s.aside) || WORDS.some((w) => seen.includes(w.vi.slice(3))))) c.problems.push(`lộ từ trong ${m.t}`);
    // Ghép tranh: trước reveal chỉ được thấy nét của chính mình. Quét chuỗi thô nên không phụ thuộc tên trường.
    if (m.t !== 'reveal' && !m.t.startsWith('guess.') && [...String(data).matchAll(/"p":\[(-?\d+)/g)].some(([, x]) => Number(x) !== c.mark)) {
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

async function main(count, mode) {
  const { root, remove } = makeRoot();
  const worker = new Worker(new URL(import.meta.url), { workerData: { loadTestRoot: root } });
  const port = await new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); });
  const pings = [];
  const reveals = [];
  const doneAt = new Map(); // round -> lúc người cuối bấm xong
  const layouts = {};
  const relays = [];
  const sentAt = new Map(); // `${round}/${i}` -> lúc người vẽ gửi nét
  const answers = new Map(); // round -> từ, do client vẽ đưa cho các client đoán
  const judged = []; // gửi escape.result đến lúc thấy mình hết 'playing'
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

  // Trận Vẽ & đoán: đo từ lúc người vẽ gửi nét đến lúc từng người đoán nhận.
  async function guess(c) {
    c.ws.on('message', () => {
      const m = c.log.at(-1);
      if (m.t === 'guess.set') relays.push(performance.now() - sentAt.get(`${m.round}/${m.i}`));
    });
    c.send('queue.join', { mode: 'guess' });
    let first;
    for (;;) {
      const s = await c.wait('guess.state', (m) => m.phase !== 'result', 60_000);
      first ??= s;
      if (s.phase === 'over') {
        if (s.turn !== s.players.length * (s.players.length <= GUESS_TWICE_MAX ? 2 : 1) || s.players.some((p) => p.score < 100)) c.problems.push('trận thiếu lượt hoặc điểm');
        break;
      }
      const { round } = s;
      const draws = s.seat === s.drawer;
      if (s.phase === 'pick') {
        if (draws) c.send('guess.pick', { round, i: 0 });
        else c.send('guess.react', { round, i: 1 });
      } else if (draws) {
        answers.set(round, s.word);
        for (let i = 0; i < 20; i++) {
          sentAt.set(`${round}/${i}`, performance.now());
          c.send('draw.set', { round, i, op: strokes(c.mark, 1)[0] });
          await sleep(250);
        }
      } else {
        await c.wait('guess.set', (m) => m.round === round && m.i === 19);
        c.send('guess.say', { round, text: 'sai' });
        c.send('guess.say', { round, text: answers.get(round).vi });
        await c.wait('guess.said', (m) => m.round === round && m.seat === s.seat && m.result === 'right');
        c.send('guess.say', { round, text: `đúng là ${answers.get(round).vi}` }); // chỉ người biết thấy, hoặc cả phòng nếu đã hết lượt
      }
    }
    const key = `guess ${first.players.length}`;
    layouts[key] = (layouts[key] ?? 0) + 1 / first.players.length;
    c.problems.push(...c.log.filter((m) => m.t === 'error').map((m) => `error ${m.code}`));
    if (c.problems.length) throw new Error(c.problems[0]);
    finished++;
  }

  // Trận Thoát nạn: lượt lẻ thắng, lượt chẵn thua, nên hết ba mạng cùng lúc ở lượt 6.
  async function escape(c) {
    c.send('queue.join', { mode: 'escape' });
    let score = 0;
    let s;
    for (let pingId = 0; ; pingId++) {
      s = await c.wait('escape.state', (m) => m.phase !== 'result', pingId ? 15_000 : 60_000);
      if (s.phase === 'over') break;
      const { turn, seat, startsAt, challenge } = s;
      if (s.players[seat].out !== null) continue;
      const sent = performance.now();
      c.send('ping', { id: pingId });
      const pong = await c.wait('pong', (m) => m.id === pingId);
      const got = performance.now();
      pings.push(got - sent);
      const serverNow = () => pong.now + performance.now() - got; // chậm hơn server một chiều mạng, nên không gửi sớm
      const limit = limitAt(turn);
      // Ong đáp đòi 75% giờ, nên 60-90% thôi chưa chắc qua được minMs.
      const at = Math.max(limit * (0.6 + 0.3 * Math.random()), CHALLENGES[challenge].minMs(limit) + 100);
      await sleep(startsAt + at - serverNow());
      const win = turn % 2 === 1;
      const ms = Math.min(limit, Math.round(serverNow() - startsAt));
      if (win) score += 100 + Math.round((50 * (limit - ms)) / limit);
      const t = performance.now();
      c.act('escape.result', { turn, win, ms });
      await c.wait('escape.players', (m) => m.turn === turn && m.players[seat].status !== 'playing');
      judged.push(performance.now() - t);
    }
    const me = s.players[s.seat];
    if (s.turn !== 6 || me.score !== score || me.lives !== 0 || me.out !== 6) {
      c.problems.push(`trận sai: lượt ${s.turn}, điểm ${me.score}/${score}, mạng ${me.lives}, out ${me.out}`);
    }
    const key = `escape ${s.players.length}`;
    layouts[key] = (layouts[key] ?? 0) + 1 / s.players.length;
    c.problems.push(...c.log.filter((m) => m.t === 'error').map((m) => `error ${m.code}`));
    if (c.problems.length) throw new Error(c.problems[0]);
    finished++;
  }

  const start = performance.now();
  const clients = (await Promise.all(Array.from({ length: count }, () => connect(port).catch((e) => { failures.push(e.message); }))))
    .filter(Boolean);
  console.log(`${clients.length}/${count} client kết nối trong ${Math.round(performance.now() - start)} ms`);
  await Promise.all(clients.map((c, i) => (mode === 'escape' ? escape : mode === 'guess' || (mode === 'both' && i % 2) ? guess : play)(c).catch((e) => failures.push(e.message))));
  clients.forEach((c) => c.ws.close());
  worker.postMessage('stop');
  await new Promise((resolve) => worker.once('exit', resolve));
  remove();

  console.log(`${finished}/${count} client chơi được đến cuối, số phòng theo số người: ${JSON.stringify(layouts, (k, v) => (v.toFixed ? Math.round(v) : v))}`);
  if (pings.length) console.log(`ping -> pong:             ${percentiles(pings)}`);
  if (reveals.length) console.log(`người cuối xong -> reveal: ${percentiles(reveals)}`);
  if (relays.length) console.log(`nét -> người đoán:        ${percentiles(relays)}`);
  if (judged.length) console.log(`kết quả -> trạng thái:    ${percentiles(judged)}`);
  console.log(`lỗi: ${failures.length}${failures.length ? ` (${[...new Set(failures)].slice(0, 5).join('; ')})` : ''}`);
  if (finished !== count || failures.length) process.exitCode = 1;
}

if (!isMainThread && workerData?.loadTestRoot) {
  const app = await startServer({ port: 0, root: workerData.loadTestRoot, limits: OPEN_LIMITS });
  parentPort.once('message', () => app.close());
  parentPort.postMessage(app.port);
} else if (import.meta.main) {
  const count = Number(process.argv[2] ?? 200);
  const mode = process.argv[3] ?? 'puzzle';
  if (Number.isInteger(count) && count > 0 && ['puzzle', 'guess', 'both', 'escape'].includes(mode)) await main(count, mode);
  else {
    console.error('Cách dùng: node scripts/load.js [số client] [puzzle | guess | both | escape]');
    process.exitCode = 1;
  }
}
