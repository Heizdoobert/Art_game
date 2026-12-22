// Route HTTP, danh tính, kiểm tra Origin và file tĩnh. Lỗi luôn là {code}, không kèm chi tiết.
import { readFile, realpath, stat } from 'node:fs/promises';
import { isIP } from 'node:net';
import { extname, join, sep } from 'node:path';
import { isBlockBody, isReportBody, isRoomCode, isRoundId } from '../shared/protocol.js';
import { clientAddress, createCounter, createLimiter } from './limits.js';

const MAX_BODY_BYTES = 1024;
const COOKIE_SECONDS = 180 * 86_400; // bằng thời hạn giữ người chơi trong store.cleanup

// Mỗi lần xác thực là một lần ghi đồng bộ xuống ổ đĩa (~150 ms trên ổ dự án), nên nhớ kết quả trong RAM.
const REMEMBER_MS = 3_600_000;
const REMEMBER_MAX = 10_000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
// Không giải mã %, không có thư mục hay file bắt đầu bằng dấu chấm, nên không thể đi ngược lên trên.
const STATIC_PATH = /^(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/;

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; "
    + "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin', // mã phòng và link tranh nằm trong URL
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export const pathOf = (req) => req.url.split('?', 1)[0];

// Ai đang gọi, từ đâu. Dùng chung cho HTTP và WebSocket.
export function createAccess({ store, clock, publicOrigin, trustProxy }) {
  const secure = publicOrigin?.startsWith('https:') ?? false;
  const name = secure ? '__Host-player' : 'player';
  const cookieRe = new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{43})(?:;|$)`);

  const remembered = new Map(); // token -> { id, at }, cũ nhất đứng đầu
  const remember = (token, id) => {
    remembered.delete(token);
    remembered.set(token, { id, at: clock.now() });
    if (remembered.size > REMEMBER_MAX) remembered.delete(remembered.keys().next().value);
    return id;
  };

  const tokenOf = (req) => cookieRe.exec(req.headers.cookie ?? '')?.[1];
  const cookie = (token) =>
    `${name}=${token}; Path=/; Max-Age=${COOKIE_SECONDS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

  return {
    address: (req) => clientAddress(req, trustProxy),

    // Không đặt PUBLIC_ORIGIN thì chỉ nhận localhost hoặc địa chỉ IP: tên miền lạ trỏ về máy này
    // (DNS rebinding) cũng có Origin khớp Host.
    originOk({ headers: { origin, host = '' } }) {
      if (publicOrigin) return origin === publicOrigin;
      const hostname = host.replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');
      return origin === `http://${host}` && (hostname === 'localhost' || isIP(hostname) !== 0);
    },

    playerId(req) {
      const token = tokenOf(req);
      if (!token) return null;
      const hit = remembered.get(token);
      if (hit && clock.now() - hit.at < REMEMBER_MS) return hit.id;
      const id = store.authenticate(token, clock.now());
      return id === null ? null : remember(token, id);
    },

    // {playerId, cookie}; allowNew() cho biết có được tạo người mới không. null nếu không.
    enter(req, allowNew) {
      const known = this.playerId(req);
      if (known !== null) return { playerId: known, cookie: cookie(tokenOf(req)) };
      if (!allowNew()) return null;
      const { playerId, token } = store.createPlayer(clock.now());
      return { playerId: remember(token, playerId), cookie: cookie(token) };
    },
  };
}

// Trả chuỗi, hoặc null nếu quá dài.
async function readBody(req) {
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const parseJson = (text) => {
  try { return JSON.parse(text); } catch { return null; }
};

export function createHttp({ store, prompts, root, access, clock, limits, onPieceRemoved, log }) {
  const promptById = new Map(prompts.map(({ id, vi, en }) => [id, { vi, en }]));
  const api = createLimiter(limits.api, clock.now);
  const reports = createLimiter(limits.reports, clock.now);
  const pending = createCounter(limits.httpPerAddress);

  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  const fail = (res, status, code) => json(res, status, { code });

  // Không đúng quyền và không tồn tại đều là 403 `forbidden`, riêng báo cáo thì là 404.
  const actions = {
    'DELETE piece'(id, me) {
      const result = store.removePiece(id, me);
      if (result) onPieceRemoved(result);
      return result !== null;
    },
    'POST saved-half': (id, me) => store.saveHalf(id, me),
    'DELETE saved-half': (id, me) => store.withdrawHalf(id, me),
    'POST block': (id, me, body) => store.block(id, me, body.seat),
    'POST report': (id, me, body) => store.report(id, me, body.seat, body.reason, clock.now()),
  };
  const bodyChecks = { block: isBlockBody, report: isReportBody };

  async function serveApi(req, res, path) {
    const [, id, action] = /^\/api\/pictures\/([^/]+)(?:\/([a-z-]+))?$/.exec(path) ?? [];
    if (!isRoundId(id)) return fail(res, 404, 'not_found');
    const run = action && Object.hasOwn(actions, `${req.method} ${action}`) && actions[`${req.method} ${action}`];
    const reading = !action && (req.method === 'GET' || req.method === 'HEAD');
    if (!run && !reading) return fail(res, 404, 'not_found');
    // Đọc body (tối đa 1 KB) trước mọi lời từ chối, để client luôn nhận được mã lỗi thay vì bị ngắt giữa chừng.
    const text = run ? await readBody(req) : '';
    if (text === null) return fail(res, 413, 'bad_request');
    if (run && !access.originOk(req)) return fail(res, 403, 'forbidden');

    const address = access.address(req);
    if (!api(address)) return fail(res, 429, 'rate_limited');
    const me = access.playerId(req);
    if (me !== null && !api(me)) return fail(res, 429, 'rate_limited');

    if (reading) {
      const picture = store.getPicture(id, me);
      const prompt = promptById.get(picture?.promptId);
      if (!prompt) return fail(res, 404, 'not_found');
      const { promptId, ...rest } = picture;
      return json(res, 200, { t: 'reveal', ...rest, prompt });
    }

    if (me === null && action !== 'report') return fail(res, 403, 'forbidden');
    const check = bodyChecks[action];
    const body = check && parseJson(text);
    if (check && (!/^application\/json\b/i.test(req.headers['content-type'] ?? '') || !check(body))) {
      return fail(res, 400, 'bad_request');
    }
    if (action === 'report' && !(reports(address) && (me === null || reports(me)))) return fail(res, 429, 'rate_limited');
    if (!run(id, me, body)) return action === 'report' ? fail(res, 404, 'not_found') : fail(res, 403, 'forbidden');
    res.writeHead(204, { 'Cache-Control': 'no-store' }).end();
  }

  // Trang nào cũng là index.html; client đọc đường dẫn để biết mở gì.
  const isPage = (path) =>
    path === '/' || (path.startsWith('/r/') && isRoomCode(path.slice(3))) || (path.startsWith('/p/') && isRoundId(path.slice(3)));

  // Chỉ hai thư mục web/ và shared/, và file thật (sau symlink) phải nằm trong đó.
  async function findFile(path) {
    const [dir, name] = path.startsWith('/shared/') ? ['shared', path.slice(8)] : ['web', path.slice(1)];
    try {
      const base = await realpath(join(root, dir));
      const file = await realpath(join(base, name));
      const info = await stat(file);
      return file.startsWith(base + sep) && info.isFile() ? { file, info } : null;
    } catch (e) {
      if (['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG'].includes(e.code)) return null;
      throw e;
    }
  }

  // Mở một đường dẫn lạ trong trình duyệt: vẫn là index.html, client tự báo không tìm thấy. Script, ảnh, font
  // và fetch không gửi Accept text/html nên vẫn nhận JSON.
  async function notFound(req, res) {
    const page = req.method === 'GET' && /\btext\/html\b/i.test(req.headers.accept ?? '') && await findFile('/index.html');
    if (!page) return fail(res, 404, 'not_found');
    const body = await readFile(page.file);
    res.writeHead(404, { 'Cache-Control': 'no-store', 'Content-Type': TYPES['.html'], 'Content-Length': body.length }).end(body);
  }

  async function serveStatic(req, res, path) {
    const wanted = isPage(path) ? '/index.html' : path;
    const type = TYPES[extname(wanted)];
    const found = type && STATIC_PATH.test(wanted) && (req.method === 'GET' || req.method === 'HEAD') && await findFile(wanted);
    if (!found) return notFound(req, res);
    const etag = `W/"${found.info.size.toString(36)}-${found.info.mtimeMs.toString(36)}"`;
    const headers = { 'Cache-Control': 'no-cache', ETag: etag };
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    const body = await readFile(found.file);
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': body.length }).end(body);
  }

  return async function handle(req, res) {
    // Trả lời khi chưa đọc hết body thì đóng luôn kết nối, không ngồi nhận nốt.
    res.on('finish', () => { if (!req.complete) req.destroy(); });
    try {
      for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
      if (req.method !== 'GET' && req.method !== 'HEAD') res.setHeader('Connection', 'close');
      const release = pending(access.address(req));
      if (!release) return fail(res, 429, 'rate_limited');
      res.on('close', release);
      const path = pathOf(req);
      await (path.startsWith('/api/') ? serveApi : serveStatic)(req, res, path);
    } catch (e) {
      if (req.destroyed && !req.complete) return; // client bỏ đi giữa chừng
      log(e);
      // Hợp đồng chưa có mã riêng cho lỗi server; client phân biệt bằng status.
      if (res.headersSent) res.destroy();
      else fail(res, 500, 'bad_request');
    }
  };
}
