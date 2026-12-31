import {
  ESCAPE_LIVES, ESCAPE_MAX_PLAYERS, ESCAPE_MAX_TURNS, ESCAPE_TIME_MS, FARM_CROPS, FARM_GRID_TILES, FARM_MAX_PLAYERS,
  FARM_MIN_PLAYERS, FARM_SEASON_DAYS, FARM_YEAR_SEASONS,
  FEED_KEEP, GUESS_HINTS, GUESS_LAYOUT, GUESS_MAX_PLAYERS, GUESS_TWICE_MAX, LANGS, MAX_GUESS_LENGTH, MAX_MESSAGE_BYTES, MAX_NAME_LENGTH, MAX_OPS, MODES,
  REACTIONS, RELAY_MAX_PLAYERS, RELAY_MIN_PLAYERS, RELAY_ROUNDS, RELAY_TURN_MS, ROOM_CODE_CHARS, ROOM_CODE_LENGTH, TOPICS,
} from './config.js';
import { CHALLENGES, limitAt } from './escape.js';
import { isLayout } from './layouts.js';
import { isOp, isOps } from './ops.js';

export const STATES = ['idle', 'queued', 'lobby', 'starting', 'drawing', 'closing', 'reveal', 'guessing', 'escaping', 'relaying'];
export const PEER_STATUSES = ['drawing', 'done', 'offline', 'left'];
export const GUESS_PHASES = ['pick', 'draw', 'result', 'over'];
export const GUESS_STATUSES = ['drawing', 'guessing', 'solved', 'offline', 'left'];
export const GUESS_RESULTS = ['wrong', 'close', 'right', 'chat', 'react'];
export const ESCAPE_PHASES = ['play', 'result', 'over'];
export const RELAY_PHASES = ['draw', 'result', 'over'];
export const RELAY_STATUSES = ['drawing', 'waiting', 'offline', 'left'];

// Farm Mode (Stardew Valley inspired)
export const FARM_PHASES = ['morning', 'growing', 'harvest', 'festival', 'over'];
export const FARM_STATUSES = ['planting', 'waiting', 'offline', 'left'];
export const ESCAPE_STATUSES = ['left', 'out', 'offline', 'safe', 'hit', 'playing'];
export const PARTNERS = ['live', 'saved', 'seed'];
export const PIECE_KINDS = ['live', 'left', 'saved', 'seed', 'removed'];
export const HALF_STATES = ['none', 'can_save', 'saved'];
// cancelled: tự rời; replaced: tab mới thay tab này; rematch_failed: không đủ phiếu;
// rematch_missed: người khác chơi tiếp mà mình không bỏ phiếu; expired: phòng riêng hoặc reveal hết hạn.
export const IDLE_REASONS = ['cancelled', 'replaced', 'rematch_failed', 'rematch_missed', 'expired'];
export const ERROR_CODES = [
  'version', 'bad_message', 'bad_op', 'wrong_state', 'rate_limited', 'room_unavailable', 'not_allowed', // WebSocket
  'bad_request', 'forbidden', 'not_found', // chỉ HTTP, cùng 'rate_limited'
  // Farm-specific error codes
  'wrong_phase', 'not_your_tile', 'bad_tile', 'tile_occupied', 'bad_crop', 'wrong_season', 'already_harvested', 'not_ready', 'cooldown',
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
const guessSeat = int(0, GUESS_MAX_PLAYERS - 1);
const mode = oneOf(MODES);
const escapeTurn = int(1, ESCAPE_MAX_TURNS);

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
// Không có ký tự điều khiển, ngắt dòng hay đảo chiều chữ. Đếm sau khi bỏ khoảng trắng hai đầu.
const guessText = (v) => {
  if (typeof v !== 'string' || /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(v)) return false;
  const { length } = v.trim().normalize('NFC');
  return length >= 1 && length <= MAX_GUESS_LENGTH;
};
// Biệt danh: phải nhìn thấy được. \uFE0F chỉ chọn kiểu vẽ của emoji nên được phép.
const nameText = (v) => {
  if (typeof v !== 'string') return false;
  const name = v.trim().normalize('NFC');
  return [...name].length <= MAX_NAME_LENGTH && /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) &&
    !/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u.test(name.replaceAll('\uFE0F', ''));
};
const promptId = match(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const CLIENT = {
  hello: { v: int(1) },
  ping: { id: int(0) },
  'queue.join': { mode: opt(mode) },
  'queue.leave': {},
  'room.create': { mode: opt(mode), name: opt(nameText) },
  'room.join': { code: isRoomCode, name: opt(nameText) },
  'room.start': {},
  'room.leave': {},
  // Nội dung op cần layout, nên phòng chơi kiểm tra bằng setOp / cleanOps.
  'draw.set': { round: isRoundId, i: int(0, MAX_OPS - 1), op: (v) => v !== null && typeof v === 'object' },
  'draw.trim': { round: isRoundId, n: int(0, MAX_OPS) },
  'draw.sync': { round: isRoundId, ops: (v) => array(v) && v.length <= MAX_OPS },
  'draw.final': { round: isRoundId },
  done: { round: isRoundId, value: bool },
  'relay.start': {}, // client requests relay start (sent after lobby, only host)
  rematch: { round: isRoundId },
  'guess.pick': { round: isRoundId, i: int(0, 2) },
  'guess.say': { round: isRoundId, text: guessText },
  'guess.react': { round: isRoundId, i: int(0, REACTIONS - 1) },
  'guess.block': { round: isRoundId, seat: guessSeat },
  // `round` là mã của cả trận; `ms` tính từ startsAt.
  'escape.result': { round: isRoundId, turn: escapeTurn, win: bool, ms: int(0, ESCAPE_TIME_MS) },
  // Farm actions
  'farm.plant': { round: isRoundId, tile: int(0, 399), crop: oneOf(Object.keys(FARM_CROPS)) },
  'farm.water': { round: isRoundId, tile: int(0, 399) },
  'farm.harvest': { round: isRoundId, tile: int(0, 399) },
  'farm.harvestAll': { round: isRoundId },
};

const peers = (v) =>
  array(v) && v.length >= 1 && v.length <= 4 &&
  v.every(shape({ seat, status: oneOf(PEER_STATUSES) })) &&
  new Set(v.map((p) => p.seat)).size === v.length;

const guessPlayers = (v) =>
  array(v) && v.length >= 2 && v.length <= GUESS_MAX_PLAYERS &&
  v.every((p, i) => isShape(p, {
    seat: (n) => n === i, score: int(0), gained: int(0, 100), status: oneOf(GUESS_STATUSES), name: opt(nameText),
  }));
const letters = (v) => array(v) && v.length > 0 && v.every(int(1, 80));
const turnNumber = int(1, GUESS_MAX_PLAYERS + GUESS_TWICE_MAX); // những người đầu trận có thể vẽ hai lượt
const shownLetters = (v) =>
  array(v) && v.every((x) => array(x) && x.length === 2 && int(0, 80)(x[0]) && typeof x[1] === 'string' && /^[\p{L}\p{N}]$/u.test(x[1]));
const hintShape = {
  step: int(0, GUESS_HINTS), topic: orNull(oneOf(TOPICS)), ...Object.fromEntries(LANGS.map((lang) => [lang, shownLetters])),
};
const isHint = (v) => isShape(v, hintShape) && (v.topic === null) === (v.step === 0);

const escapePlayers = (v) =>
  array(v) && v.length >= 2 && v.length <= ESCAPE_MAX_PLAYERS &&
  v.every((p, i) => isShape(p, {
    seat: (n) => n === i, score: int(0), gained: int(0, 150), lives: int(0, ESCAPE_LIVES),
    out: orNull(int(0, ESCAPE_MAX_TURNS)), status: oneOf(ESCAPE_STATUSES), name: opt(nameText),
  }) && escapePlayerFits(p));
const escapePlayerFits = ({ gained, lives, out, status }) =>
  (status === 'left' || (status === 'out' ? out !== null && lives === 0 : out === null && lives > 0)) &&
  (gained === 0 || gained >= 100) &&
  (status === 'safe' ? gained > 0 : !['hit', 'playing', 'out'].includes(status) || gained === 0);
const outFits = (m) => m.players.every((p) => p.out === null || p.out <= m.turn);

// Farm validators
export const farmTile = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) &&
  (v.crop === null || Object.hasOwn(FARM_CROPS, v.crop)) &&
  int(0, 5)(v.stage) && bool(v.watered) && int(0)(v.wateredTicks) && int(0)(v.totalGrowthTicks) &&
  int(0)(v.plantedDay) && int(0)(v.readyAt);

export const farmGrid = (v) =>
  array(v) && v.length === FARM_MAX_PLAYERS * FARM_GRID_TILES && v.every(farmTile);

const deltaTile = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Number.isInteger(v.index) && 0 <= v.index && v.index < 400 &&
  int(0, 5)(v.stage) && bool(v.watered) && int(0)(v.wateredTicks) && int(0)(v.totalGrowthTicks) &&
  int(0)(v.readyAt) && opt(time)(v.lastWateredAt);

export const farmPlayers = (v) =>
  array(v) && v.length >= FARM_MIN_PLAYERS && v.length <= FARM_MAX_PLAYERS &&
  v.every((p, i) => isShape(p, {
    seat: (n) => n === i, score: int(0), cropsPlanted: int(0), cropsHarvested: int(0),
    status: oneOf(FARM_STATUSES), name: opt(nameText),
  }));

const saidShape = {
  round: isRoundId, seat: guessSeat, result: oneOf(GUESS_RESULTS),
  text: opt(guessText), i: opt(int(0, REACTIONS - 1)), aside: opt((v) => v === true),
};
// wrong và chat luôn có chữ; close và right chỉ có chữ khi người nhận được thấy; react chỉ có i.
const saidFits = ({ result, text, i, aside }) =>
  (i !== undefined) === (result === 'react') &&
  (text !== undefined ? result !== 'react' : ['close', 'right', 'react'].includes(result)) &&
  (aside === undefined || result === 'chat');

const SERVER = {
  welcome: { now: time, state: oneOf(STATES) },
  pong: { id: int(0), now: time },
  searching: { mode, since: time, savedAt: orNull(time) }, // null: kho chưa có nửa nào
  matched: { mode, count: int(2, GUESS_MAX_PLAYERS), startsAt: time },
  lobby: { mode, code: isRoomCode, count: int(1, GUESS_MAX_PLAYERS), isHost: bool, expiresAt: time, names: opt(array) },
  round: {
    round: isRoundId, layout: isLayout, seat, prompt: shape(texts),
    startsAt: time, endsAt: time, partner: oneOf(PARTNERS), ops: opt(array),
  },
  peers: { seats: peers },
  reveal: {
    round: isRoundId, layout: isLayout, prompt: shape(texts),
    seat: orNull(seat), half: oneOf(HALF_STATES), pieces: array,
  },
  rematch: { votes: int(0, GUESS_MAX_PLAYERS), of: int(1, GUESS_MAX_PLAYERS), deadline: time },
  idle: { reason: oneOf(IDLE_REASONS) },
  error: { code: oneOf(ERROR_CODES) },
  'guess.state': {
    round: isRoundId, turn: turnNumber, turns: turnNumber, seat: guessSeat, drawer: orNull(guessSeat),
    phase: oneOf(GUESS_PHASES), startsAt: time, endsAt: time, isPrivate: bool, code: opt(isRoomCode), players: guessPlayers,
    choices: opt((v) => array(v) && v.length === 3 && v.every(shape(texts))), word: opt(shape(texts)),
    mask: opt(shape(Object.fromEntries(LANGS.map((lang) => [lang, letters])))), hint: opt(isHint),
    ops: opt((v) => isOps(v, GUESS_LAYOUT)),
  },
  'guess.hint': { round: isRoundId, hint: isHint },
  'guess.players': { round: isRoundId, players: guessPlayers },
  'guess.set': { round: isRoundId, i: int(0, MAX_OPS - 1), op: (v) => isOp(v, GUESS_LAYOUT) },
  'guess.trim': { round: isRoundId, n: int(0, MAX_OPS) },
  'guess.sync': { round: isRoundId, ops: (v) => isOps(v, GUESS_LAYOUT) },
  'escape.state': {
    round: isRoundId, turn: escapeTurn, seat, phase: oneOf(ESCAPE_PHASES), startsAt: time, endsAt: time, isPrivate: bool, code: opt(isRoomCode),
    players: escapePlayers, challenge: opt((v) => typeof v === 'string' && Object.hasOwn(CHALLENGES, v)), seed: opt(int(0, 2 ** 32 - 1)),
  },
  'escape.players': { round: isRoundId, turn: escapeTurn, players: escapePlayers },
  'relay.state': {
    round: isRoundId, turn: int(1), turns: int(1), seat: seat, phase: oneOf(RELAY_PHASES), startsAt: time, endsAt: time,
    current: seat, status: oneOf(RELAY_STATUSES), ops: opt(array), players: opt(array), code: opt(isRoomCode),
  },
  'relay.players': { round: isRoundId, players: opt(array) },
  'relay.set': { round: isRoundId, i: int(0, MAX_OPS - 1), op: (v) => v !== null && typeof v === 'object' },
  'relay.trim': { round: isRoundId, n: int(0, MAX_OPS) },
  'relay.sync': { round: isRoundId, ops: (v) => array(v) && v.length <= MAX_OPS },
  'guess.said': saidShape,
  'guess.feed': {
    round: isRoundId, items: (v) => array(v) && v.length <= FEED_KEEP && v.every((m) => isShape(m, saidShape) && saidFits(m)),
  },
  // Farm server → client messages
  'farm.state': {
    round: isRoundId, day: int(1, FARM_SEASON_DAYS), season: oneOf(['spring', 'summer', 'fall', 'winter']),
    year: int(1), phase: oneOf(FARM_PHASES), startsAt: time, endsAt: time, phaseStartsAt: time, phaseEndsAt: time,
    seat: seat, grid: array, players: array, code: opt(isRoomCode),
  },
  'farm.delta': {
    round: isRoundId, tiles: (v) => array(v) && v.every(deltaTile), phase: opt(oneOf(FARM_PHASES)), day: opt(int(1, FARM_SEASON_DAYS)),
    season: opt(oneOf(['spring', 'summer', 'fall', 'winter'])), year: opt(int(1)), players: opt(array),
  },
  'farm.players': { round: isRoundId, players: array },
};

// Các ràng buộc giữa nhiều trường
const roomFits = (m) => m.mode === 'guess' || m.count <= 4;
const EXTRA = {
  searching: (m) => m.mode === 'puzzle' || m.savedAt === null,
  matched: roomFits,
  lobby: (m) => roomFits(m) && (m.names !== undefined) === (m.mode !== 'puzzle') &&
    (m.names === undefined || (m.names.length === m.count && m.names.every(orNull(nameText)))),
  'guess.said': saidFits,
  // Trường nào có mặt là do pha và vai quyết định: từ và lựa chọn không thể lọt vào message của người đoán.
  'guess.state': (m) => {
    const { phase } = m;
    const draws = m.seat === m.drawer;
    const has = (k, when) => (m[k] !== undefined) === when;
    return m.turn <= m.turns && has('code', m.isPrivate) && m.seat < m.players.length &&
      (phase === 'over' ? m.drawer === null && m.startsAt === m.endsAt
        : m.drawer !== null && m.drawer < m.players.length && m.startsAt < m.endsAt) &&
      has('choices', phase === 'pick' && draws) &&
      has('word', phase === 'result' || (phase === 'draw' && draws)) &&
      has('mask', phase === 'draw' && !draws) && has('hint', phase === 'draw') &&
      has('ops', phase === 'draw' || phase === 'result');
  },
  // `seed` chỉ có khi đang chơi, và chỉ của lượt này.
  'escape.state': (m) =>
    outFits(m) && m.seat < m.players.length && (m.code !== undefined) === m.isPrivate &&
    (m.challenge !== undefined) === (m.phase !== 'over') && (m.seed !== undefined) === (m.phase === 'play') &&
    (m.phase === 'play' ? m.endsAt - m.startsAt === limitAt(m.turn)
      : m.phase === 'result' ? m.startsAt < m.endsAt : m.startsAt === m.endsAt),
  'escape.players': outFits,
  round: (m) =>
    m.seat < m.layout && m.startsAt < m.endsAt && (m.partner === 'live' || m.layout === 2) &&
    (m.ops === undefined || isOps(m.ops, m.layout)),
  reveal: (m) =>
    (m.seat === null ? m.half === 'none' : m.seat < m.layout) &&
    m.pieces.length === m.layout &&
    m.pieces.every((p, i) =>
      isShape(p, { seat: (v) => v === i, kind: oneOf(PIECE_KINDS), ops: (v) => isOps(v, m.layout) }) &&
      (p.kind !== 'removed' || p.ops.length === 0)),
  // Farm validators
  'farm.state': (m) =>
    m.seat < m.players.length && m.grid.length === FARM_MAX_PLAYERS * FARM_GRID_TILES &&
    m.day >= 1 && m.day <= FARM_SEASON_DAYS && m.year >= 1 &&
    m.startsAt < m.endsAt &&
    (m.phase !== 'festival' || m.day === FARM_SEASON_DAYS),
  'farm.delta': (m) =>
    m.tiles && m.tiles.every(t => t.index >= 0 && t.index < FARM_MAX_PLAYERS * FARM_GRID_TILES) &&
    m.tiles.every(t => t.stage >= 0 && t.stage <= 5 && Number.isFinite(t.stage)),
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
