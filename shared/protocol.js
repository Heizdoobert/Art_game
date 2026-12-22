import { LANGS, MAX_MESSAGE_BYTES, MAX_OPS, ROOM_CODE_CHARS, ROOM_CODE_LENGTH } from './config.js';
import { isLayout } from './layouts.js';
import { isOps } from './ops.js';

export const STATES = ['idle', 'queued', 'lobby', 'starting', 'drawing', 'closing', 'reveal'];
export const PEER_STATUSES = ['drawing', 'done', 'offline', 'left'];
export const PARTNERS = ['live', 'saved', 'seed'];
export const PIECE_KINDS = ['live', 'left', 'saved', 'seed', 'removed'];
export const HALF_STATES = ['none', 'can_save', 'saved'];
// cancelled: tự rời; replaced: tab mới thay tab này; rematch_failed: không đủ phiếu;
// rematch_missed: người khác chơi tiếp mà mình không bỏ phiếu; expired: phòng riêng hoặc reveal hết hạn.
export const IDLE_REASONS = ['cancelled', 'replaced', 'rematch_failed', 'rematch_missed', 'expired'];
export const ERROR_CODES = [
  'version', 'bad_message', 'bad_op', 'wrong_state', 'rate_limited', 'room_unavailable', // WebSocket
  'bad_request', 'forbidden', 'not_found', // chỉ HTTP, cùng 'rate_limited'
];
export const REPORT_REASONS = ['sexual', 'hate', 'harassment', 'personal_info', 'other'];

const int = (min, max = Number.MAX_SAFE_INTEGER) => (v) => Number.isSafeInteger(v) && v >= min && v <= max;
const oneOf = (list) => (v) => list.includes(v);
const match = (re) => (v) => typeof v === 'string' && re.test(v);
const opt = (check) => (v) => v === undefined || check(v);
const orNull = (check) => (v) => v === null || check(v);
const bool = (v) => typeof v === 'boolean';
const array = (v) => Array.isArray(v);
const time = int(0);
const seat = int(0, 3);

// Đúng các trường trong `shape`, không thiếu, không thừa.
const isShape = (v, shape) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).every((k) => Object.hasOwn(shape, k)) &&
  Object.entries(shape).every(([k, check]) => check(Object.hasOwn(v, k) ? v[k] : undefined));
const shape = (s) => (v) => isShape(v, s);

export const isRoundId = match(/^[A-Za-z0-9_-]{22}$/); // randomBytes(16).toString('base64url')
export const isRoomCode = match(new RegExp(`^[${ROOM_CODE_CHARS}]{${ROOM_CODE_LENGTH}}$`));

const promptText = (v) =>
  typeof v === 'string' && v.length <= 80 && /^\S(.*\S)?$/.test(v) && v === v.normalize('NFC');
const texts = Object.fromEntries(LANGS.map((lang) => [lang, promptText]));
const promptId = match(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const CLIENT = {
  hello: { v: int(1) },
  ping: { id: int(0) },
  'queue.join': {},
  'queue.leave': {},
  'room.create': {},
  'room.join': { code: isRoomCode },
  'room.start': {},
  'room.leave': {},
  // Nội dung op cần layout, nên phòng chơi kiểm tra bằng setOp / cleanOps.
  'draw.set': { round: isRoundId, i: int(0, MAX_OPS - 1), op: (v) => v !== null && typeof v === 'object' },
  'draw.trim': { round: isRoundId, n: int(0, MAX_OPS) },
  'draw.sync': { round: isRoundId, ops: (v) => array(v) && v.length <= MAX_OPS },
  'draw.final': { round: isRoundId },
  done: { round: isRoundId, value: bool },
  rematch: { round: isRoundId },
};

const peers = (v) =>
  array(v) && v.length >= 1 && v.length <= 4 &&
  v.every(shape({ seat, status: oneOf(PEER_STATUSES) })) &&
  new Set(v.map((p) => p.seat)).size === v.length;

const SERVER = {
  welcome: { now: time, state: oneOf(STATES) },
  pong: { id: int(0), now: time },
  searching: { since: time, savedAt: orNull(time) }, // null: kho chưa có nửa nào
  matched: { count: int(2, 4), startsAt: time },
  lobby: { code: isRoomCode, count: int(1, 4), isHost: bool, expiresAt: time },
  round: {
    round: isRoundId, layout: isLayout, seat, prompt: shape(texts),
    startsAt: time, endsAt: time, partner: oneOf(PARTNERS), ops: opt(array),
  },
  peers: { seats: peers },
  reveal: {
    round: isRoundId, layout: isLayout, prompt: shape(texts),
    seat: orNull(seat), half: oneOf(HALF_STATES), pieces: array,
  },
  rematch: { votes: int(0, 4), of: int(1, 4), deadline: time },
  idle: { reason: oneOf(IDLE_REASONS) },
  error: { code: oneOf(ERROR_CODES) },
};

// Các ràng buộc giữa nhiều trường
const EXTRA = {
  round: (m) =>
    m.seat < m.layout && m.startsAt < m.endsAt && (m.partner === 'live' || m.layout === 2) &&
    (m.ops === undefined || isOps(m.ops, m.layout)),
  reveal: (m) =>
    (m.seat === null ? m.half === 'none' : m.seat < m.layout) &&
    m.pieces.length === m.layout &&
    m.pieces.every((p, i) =>
      isShape(p, { seat: (v) => v === i, kind: oneOf(PIECE_KINDS), ops: (v) => isOps(v, m.layout) }) &&
      (p.kind !== 'removed' || p.ops.length === 0)),
};

function isMessage(m, table) {
  if (m === null || typeof m !== 'object' || typeof m.t !== 'string' || !Object.hasOwn(table, m.t)) return false;
  const { t, ...rest } = m;
  return isShape(rest, table[t]);
}

// Trả message đã kiểm tra, hoặc null. Đầu vào là chuỗi thô từ socket, không tin cậy.
export function parseClient(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) return null;
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  return isMessage(m, CLIENT) ? m : null;
}

// GET /api/pictures/:id trả đúng một message `reveal`.
export const isServerMessage = (m) => isMessage(m, SERVER) && (!Object.hasOwn(EXTRA, m.t) || EXTRA[m.t](m));

// Body của POST /api/pictures/:id/report và /block (đã JSON.parse)
export const isReportBody = shape({ seat, reason: oneOf(REPORT_REASONS) });
export const isBlockBody = shape({ seat });

// data/prompts.json: [{ id, layouts: [2, 3, 4], vi, en }]. Trả danh sách lỗi, rỗng là hợp lệ.
export function promptErrors(data) {
  if (!array(data)) return ['prompts: phải là mảng'];
  const errors = [];
  const ids = new Set();
  const layouts = (v) => array(v) && v.length > 0 && v.every(isLayout) && new Set(v).size === v.length;
  data.forEach((p, i) => {
    if (!isShape(p, { id: promptId, layouts, ...texts })) errors.push(`prompts[${i}]: sai định dạng`);
    else if (ids.has(p.id)) errors.push(`prompts[${i}]: trùng id ${p.id}`);
    else ids.add(p.id);
  });
  return errors;
}

// data/seed-halves.json: [{ prompt, side, ops }], side là seat của layout 2. `prompts` phải hợp lệ sẵn.
export function seedHalfErrors(data, prompts) {
  if (!array(data)) return ['seed-halves: phải là mảng'];
  const errors = [];
  const usable = new Set(prompts.filter((p) => p.layouts.includes(2)).map((p) => p.id));
  const seen = new Set();
  data.forEach((h, i) => {
    if (!isShape(h, { prompt: promptId, side: int(0, 1), ops: (v) => isOps(v, 2) })) errors.push(`seed-halves[${i}]: sai định dạng`);
    else if (!usable.has(h.prompt)) errors.push(`seed-halves[${i}]: đề ${h.prompt} không có hoặc không hợp layout 2`);
    else if (seen.has(`${h.prompt}/${h.side}`)) errors.push(`seed-halves[${i}]: trùng đề và bên`);
    else seen.add(`${h.prompt}/${h.side}`);
  });
  return errors;
}
