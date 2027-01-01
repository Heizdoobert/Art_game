// Nối socket với hàng đợi và phòng. Mỗi người chơi có một socket hiện tại; tab mới thay tab cũ.
import { STATUS_CODES } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import {
  MATCH_TICK_MS, MAX_MESSAGE_BYTES, MODES, PROTOCOL_VERSION, ROOM_CODE_CHARS, ROOM_CODE_LENGTH, SAVED_HALF_AFTER_MS,
} from '../shared/config.js';
import { parseClient } from '../shared/protocol.js';
import { pathOf } from './http.js';
import { isForbidden } from './chat.js';
import { createEscape } from './escape.js';
import { createFarm } from './farm.js';
import { createGuess } from './guess.js';
import { createRelay } from './relay.js';
import { createBucket, createLimiter } from './limits.js';
import { planRooms } from './matchmaker.js';
import { createRoom } from './room.js';

const GAMES = { puzzle: createRoom, guess: createGuess, relay: createRelay, escape: createEscape, farm: createFarm };

// Mã đóng socket. Client không tự nối lại khi nhận hai mã đầu.
export const CLOSE = { replaced: 4000, version: 4001, goingAway: 1001 };

// Lặp fn mỗi ms; fn lỗi thì ghi log rồi chạy tiếp. Trả hàm dừng.
export function every(clock, ms, fn, log) {
  let timer;
  const arm = () => {
    timer = clock.setTimeout(() => {
      arm();
      try { fn(); } catch (e) { log(e); }
    }, ms);
  };
  arm();
  return () => clock.clearTimeout(timer);
}

export function createHub({ store, prompts, words, access, clock, limits, log }) {
  const { now } = clock;
  const sockets = new Map(); // playerId -> conn hiện tại (đã hello)
  const queue = new Map(); // playerId -> { mode, since }; mỗi chế độ ghép riêng
  const rooms = new Set(); // { room, mode, code, members, timers }
  const roomOf = new Map(); // playerId -> phần tử của rooms
  const codes = new Map(); // mã phòng riêng -> phần tử của rooms
  const promptIds = new Set(prompts.map((p) => p.id));
  const socketsAt = new Map(); // địa chỉ -> số socket
  const connects = createLimiter(limits.connects, now);
  const newPlayers = createLimiter(limits.newPlayers, now);
  const playerCodes = createLimiter(limits.codes, now);
  const addressCodes = createLimiter(limits.addressCodes, now);
  const guesses = createLimiter(limits.guesses, now);
  const starts = createLimiter(limits.starts, now);
  let closed = false;

  // --- Gửi ---

  function write(conn, msg) {
    if (conn.ws.readyState !== conn.ws.OPEN) return;
    if (conn.ws.bufferedAmount > limits.bufferedBytes) return conn.ws.terminate();
    conn.ws.send(JSON.stringify(msg));
  }
  const send = (id, msg) => { const conn = sockets.get(id); if (conn) write(conn, msg); };
  const error = (id, code) => send(id, { t: 'error', code });

  // --- Hàng đợi ---

  function hasHalf(id) {
    try { return store.hasHalf(id); } catch (e) { log(e); return false; }
  }

  function enqueue(id, mode, since) {
    queue.set(id, { mode, since });
    send(id, { t: 'searching', mode, since, savedAt: mode === 'puzzle' && hasHalf(id) ? since + SAVED_HALF_AFTER_MS : null });
  }

  function match() {
    for (const mode of MODES) {
      const waiting = [...queue].filter(([, q]) => q.mode === mode).map(([id, { since }]) => ({ id, since }));
      if (waiting.length) matchMode(mode, waiting);
    }
  }

  function matchMode(mode, waiting) {
    const plan = planRooms(waiting, now(), store.isBlocked);
    for (const ids of plan.rooms) openRoom(mode, { players: ids.map((id) => ({ id, since: queue.get(id).since })) });
    if (mode !== 'puzzle') return; // chỉ ghép tranh có nửa lưu sẵn
    for (const id of plan.saved) {
      const half = store.hasHalf(id) && store.chooseHalf(id);
      if (!half) continue; // kho trống: chờ tiếp, client đã biết từ `searching`
      if (promptIds.has(half.promptId)) openRoom(mode, { players: [{ id }], half });
      else log(new Error(`nửa ${half.savedHalfId} dùng đề không còn trong prompts.json: ${half.promptId}`));
    }
  }

  // --- Phòng ---

  function forget(r) {
    rooms.delete(r);
    if (codes.get(r.code) === r) codes.delete(r.code);
    r.timers.forEach(clock.clearTimeout);
    r.timers.clear();
  }

  // Phòng ném lỗi thì chỉ phòng đó đóng, mọi người trong phòng về trang đầu.
  function run(r, fn) {
    if (!rooms.has(r)) return undefined;
    try {
      return fn(r.room);
    } catch (e) {
      log(e);
      forget(r);
      for (const id of r.members) {
        roomOf.delete(id);
        send(id, { t: 'idle', reason: 'expired' });
      }
      return undefined;
    }
  }

  function enterRoom(r, id) {
    queue.delete(id);
    r.members.add(id);
    roomOf.set(id, r);
  }

  function openRoom(mode, options) {
    const r = { room: null, mode, code: options.code, members: new Set(), timers: new Set() };
    rooms.add(r);
    if (r.code) codes.set(r.code, r);
    options.players.forEach(({ id }) => enterRoom(r, id));
    run(r, () => {
      r.room = GAMES[mode]({
        store, prompts, words, now, send, random: Math.random, randomBytes, onError: log,
        setTimeout(fn, ms) {
          const timer = clock.setTimeout(() => {
            r.timers.delete(timer);
            run(r, fn);
          }, ms);
          r.timers.add(timer);
          return timer;
        },
        clearTimeout(timer) {
          r.timers.delete(timer);
          clock.clearTimeout(timer);
        },
        onExit(id, since) {
          r.members.delete(id);
          roomOf.delete(id);
          if (since !== undefined && sockets.has(id)) enqueue(id, mode, since);
        },
        onClose: () => forget(r),
      }, options);
    });
  }

  function newCode() {
    for (;;) {
      const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_CHARS[randomInt(ROOM_CODE_CHARS.length)]).join('');
      if (!codes.has(code)) return code;
    }
  }

  // --- Message ---

  // Muốn sang chỗ khác: đang ở sảnh hay màn cuối (reveal, xếp hạng) thì tự rời, còn đang chơi thì không cho.
  function free(id) {
    const r = roomOf.get(id);
    if (r && (r.room.finished || r.room.state === 'lobby')) run(r, (room) => room.message(id, { t: 'room.leave' }));
    if (!roomOf.has(id)) return true;
    error(id, 'wrong_state');
    return false;
  }

  function joinCode(conn, code, name) {
    const { id } = conn;
    if (!playerCodes(id) || !addressCodes(conn.address)) return error(id, 'rate_limited');
    const target = codes.get(code);
    // Tải lại trang /r/CODE khi đang ở chính phòng đó.
    if (target && target === roomOf.get(id)) return run(target, (room) => room.join(id, name));
    // Rời reveal trước khi biết mã có dùng được không, để cách trả lời không lộ lý do.
    if (!free(id)) return;
    if (!target || !run(target, (room) => room.join(id, name))) return error(id, 'room_unavailable');
    enterRoom(target, id);
  }

  function handle(conn, m) {
    const { id } = conn;
    const r = roomOf.get(id);
    const name = m.name?.trim().normalize('NFC');
    if (m.t === 'ping') write(conn, { t: 'pong', id: m.id, now: now() });
    else if (m.t === 'hello') error(id, 'wrong_state');
    else if (['queue.join', 'room.create', 'room.join', 'rematch'].includes(m.t) && !starts(conn.address)) error(id, 'rate_limited');
    else if (name && isForbidden(name)) error(id, 'not_allowed');
    else if (m.t === 'queue.join') {
      const { mode = 'puzzle' } = m;
      const q = queue.get(id);
      if (q?.mode === mode) enqueue(id, mode, q.since);
      else if (free(id)) enqueue(id, mode, now()); // đang chờ ở chế độ kia thì chuyển sang
    } else if (m.t === 'room.create') {
      if (free(id)) openRoom(m.mode ?? 'puzzle', { players: [{ id, name }], code: newCode() });
    } else if (m.t === 'room.join') joinCode(conn, m.code, name);
    else if ((m.t === 'guess.say' || m.t === 'guess.react') && !guesses(id)) error(id, 'rate_limited');
    else if (r) run(r, (room) => room.message(id, m));
    else if (m.t === 'queue.leave' && queue.delete(id)) send(id, { t: 'idle', reason: 'cancelled' });
    else if (m.round === undefined) error(id, 'wrong_state'); // có `round` là message đến muộn: bỏ qua
  }

  function hello(conn, m) {
    if (m.t !== 'hello') return write(conn, { t: 'error', code: 'wrong_state' });
    if (m.v !== PROTOCOL_VERSION) {
      write(conn, { t: 'error', code: 'version' });
      return conn.ws.close(CLOSE.version);
    }
    const { id } = conn;
    const old = sockets.get(id);
    conn.ready = true;
    sockets.set(id, conn);
    if (old) {
      write(old, { t: 'idle', reason: 'replaced' });
      old.ws.close(CLOSE.replaced);
    }
    const r = roomOf.get(id);
    write(conn, { t: 'welcome', now: now(), state: r ? r.room.state : queue.has(id) ? 'queued' : 'idle' });
    if (r) run(r, (room) => room.attach(id));
    else if (queue.has(id)) enqueue(id, queue.get(id).mode, queue.get(id).since);
  }

  function receive(conn, data, isBinary) {
    // Socket đang đóng (bị thay, sai phiên bản) vẫn có thể còn message trong đường ống.
    if (closed || conn.ws.readyState !== conn.ws.OPEN) return;
    if (!conn.messages() || !conn.bytes(data.length)) {
      if (!conn.strikes()) return conn.ws.terminate();
      return write(conn, { t: 'error', code: 'rate_limited' });
    }
    const m = isBinary ? null : parseClient(data.toString('utf8'));
    if (!m) write(conn, { t: 'error', code: 'bad_message' });
    else if (conn.ready) handle(conn, m);
    else hello(conn, m);
  }

  function gone(conn) {
    if (closed || sockets.get(conn.id) !== conn) return;
    sockets.delete(conn.id);
    queue.delete(conn.id);
    const r = roomOf.get(conn.id);
    if (r) run(r, (room) => room.detach(conn.id));
  }

  // --- Socket ---

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, closeTimeout: 2_000 });
  wss.on('headers', (headers, req) => headers.push(`Set-Cookie: ${req.playerCookie}`));

  function accept(ws, id, address) {
    const conn = {
      ws, id, address, ready: false, alive: true, beats: 0,
      messages: createBucket(limits.messages, now),
      bytes: createBucket(limits.bytes, now),
      strikes: createBucket(limits.strikes, now),
    };
    ws.conn = conn;
    socketsAt.set(address, (socketsAt.get(address) ?? 0) + 1);
    const guard = (fn) => (...args) => { try { fn(conn, ...args); } catch (e) { log(e); } };
    ws.on('error', () => {}); // message quá lớn, frame sai: ws tự đóng rồi phát 'close'
    ws.on('pong', () => { conn.alive = true; });
    ws.on('message', guard(receive));
    ws.on('close', () => {
      const left = socketsAt.get(address) - 1;
      if (left) socketsAt.set(address, left);
      else socketsAt.delete(address);
      guard(gone)();
    });
  }

  function upgrade(req, socket, head) {
    socket.on('error', () => {});
    const refuse = (status) => {
      socket.once('finish', () => socket.destroy());
      socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    try {
      if (closed) return refuse(503);
      // Cho phép path /ws hoặc /ws/ (Cloudflare có thể thêm trailing slash)
      const path = pathOf(req);
      if (path !== '/ws' && path !== '/ws/') return refuse(404);
      // Bỏ qua origin check cho WebSocket khi behind Cloudflare (trustProxy='cloudflare')
      // Cloudflare proxy sẽ set CF-Connecting-IP và forward Origin, nhưng đôi khi không chính xác
      const isCloudflareProxy = req.headers['cf-connecting-ip'] || req.headers['cf-ray'];
      if (!isCloudflareProxy && !access.originOk(req)) return refuse(403);
      const address = access.address(req);
      if ((socketsAt.get(address) ?? 0) >= limits.socketsPerAddress || !connects(address)) return refuse(429);
      const player = access.enter(req, () => newPlayers(address));
      if (!player) return refuse(429);
      req.playerCookie = player.cookie;
      wss.handleUpgrade(req, socket, head, (ws) => accept(ws, player.playerId, address));
    } catch (e) {
      log(e);
      refuse(500);
    }
  }

  // Theo giờ thật, kể cả khi test tăng tốc đồng hồ. Mất mạng đột ngột hoặc không chịu `hello` thì ngắt.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const { conn } = ws;
      if (!conn.alive || (!conn.ready && conn.beats > 0)) ws.terminate();
      else ws.ping();
      conn.alive = false;
      conn.beats++;
    }
  }, limits.heartbeatMs);
  const stopMatching = every(clock, MATCH_TICK_MS, match, log);

  return {
    upgrade,

    // Kết quả của store.removePiece: ai đang xem hoặc đang vẽ với mảnh đó đều được cập nhật.
    pieceRemoved(result) {
      for (const r of [...rooms]) run(r, (room) => room.pieceRemoved?.(result));
    },

    stats: () => ({ sockets: sockets.size, queue: queue.size, rooms: rooms.size, members: roomOf.size, codes: codes.size }),

    // Vòng đang chơi bị bỏ; tranh đã reveal nằm trong store.
    async close() {
      closed = true;
      stopMatching();
      clearInterval(heartbeat);
      [...rooms].forEach(forget);
      const done = new Promise((resolve) => wss.close(resolve));
      for (const ws of wss.clients) ws.close(CLOSE.goingAway);
      await done;
    },
  };
}
