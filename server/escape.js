// Phòng Thoát nạn: cả phòng chơi từng lượt cùng nhau, play rồi result, cuối cùng là bảng xếp hạng.
// Sảnh, đếm ngược, chơi lại nằm ở party.js; luật ở shared/escape.js; hợp đồng ở docs/escape-mode.md.
// Server không xem thao tác, chỉ nhận lời báo thắng thua. Điểm, mạng và chữ chỉ nằm trong RAM, không đưa vào store hay lỗi.
//
// deps: như party.js, thêm { random, randomBytes }.
// Tạo phòng:  ghép ngẫu nhiên { players: [{id, since}] }, phòng riêng { players: [{id, name}], code }.
import { ESCAPE_MAX_PLAYERS, ESCAPE_MAX_TURNS, ESCAPE_READY_MS, ESCAPE_RESULT_MS, LATE_MS } from '../shared/config.js';
import { CHALLENGES, newPlayer, settle, turnAt } from '../shared/escape.js';
import { ESCAPE_PHASES } from '../shared/protocol.js';
import { isForbidden, keep } from './chat.js';
import { createParty, shuffle } from './party.js';

export function createEscape(deps, { players, code }) {
  const { now, random, randomBytes } = deps;
  // seat -> người chơi, thêm { seat, result: null | 'safe' | 'hit', và các trường của newPlayer() }; giữ cả người đã rời.
  let seats = [];
  let feed = []; // khung chat của trận, chung cho cả phòng
  let roundId = null; // mã của cả trận
  let matchSeed, turn, challenge, seed, limit, startsAt, endsAt;

  const party = createParty(deps, { players, code }, {
    mode: 'escape', max: ESCAPE_MAX_PLAYERS, last: 'over', names: true, start, changed, act,
    resend(p) {
      tellState(p);
      tell(p, { t: 'guess.feed', round: roundId, items: feed });
    },
    closed() {},
  });
  const { members, all, tell, tellAll, arm } = party;

  // --- Gửi ---

  const status = (p) => (p.left ? 'left' : p.out !== null ? 'out' : !p.online ? 'offline' : p.result ?? 'playing');
  const scores = () => seats.map((p) => ({
    seat: p.seat, score: p.score, gained: p.gained, lives: p.lives, out: p.out, status: status(p), ...(p.name && { name: p.name }),
  }));
  const tellPlayers = () => tellAll({ t: 'escape.players', round: roundId, turn, players: scores() });

  function tellState(p) {
    const phase = party.state;
    tell(p, {
      t: 'escape.state', round: roundId, turn, seat: p.seat, phase, startsAt, endsAt, isPrivate: Boolean(code), players: scores(),
      ...(code && { code }),
      ...(phase !== 'over' && { challenge }),
      ...(phase === 'play' && { seed }),
    });
  }

  // --- Lượt ---

  const newSeed = () => randomBytes(4).readUInt32LE();
  const alive = () => seats.filter((p) => p.out === null);

  function start(here) {
    roundId = randomBytes(16).toString('base64url');
    matchSeed = newSeed();
    feed = [];
    seats = shuffle(here, random);
    seats.forEach((p, seat) => Object.assign(p, newPlayer(), { seat }));
    turn = 0;
    nextTurn();
  }

  function nextTurn() {
    turn++;
    ({ challenge, limit } = turnAt(matchSeed, turn));
    // Không gửi seed của turnAt: từ một số đó dò ngược ra được seed của trận, tức là mọi lượt sau.
    seed = newSeed();
    seats.forEach((p) => Object.assign(p, { gained: 0, result: null }));
    party.state = 'play';
    startsAt = now() + ESCAPE_READY_MS;
    endsAt = startsAt + limit;
    arm(endTurn, endsAt + LATE_MS + 1 - now()); // +1: kết quả đến đúng mốc vẫn được nhận
    all().forEach(tellState);
  }

  function finishPlayer(p, win, ms) {
    settle(p, turn, win, ms, limit);
    p.result = win ? 'safe' : 'hit';
  }

  function endTurn() {
    alive().filter((p) => !p.result).forEach((p) => finishPlayer(p, false, limit));
    party.state = 'result';
    startsAt = now();
    endsAt = startsAt + ESCAPE_RESULT_MS;
    arm(() => (alive().length >= 2 && turn < ESCAPE_MAX_TURNS ? nextTurn() : finish()), ESCAPE_RESULT_MS);
    all().forEach(tellState);
  }

  function finish() {
    startsAt = endsAt = now();
    party.rest();
    all().forEach(tellState);
  }

  const checkDone = () => { if (party.state === 'play' && alive().every((p) => p.result)) endTurn(); };

  // --- Message ---

  // Sai hoặc không thể có thật thì bỏ im lặng; hết lượt mà vẫn thiếu kết quả thì tính là thua.
  function result(p, m) {
    if (party.state !== 'play' || m.turn !== turn || p.out !== null || p.result) return;
    const t = now() - startsAt;
    const min = CHALLENGES[challenge].minMs(limit);
    if (t > limit + LATE_MS || m.ms > limit || (m.win && t < min)) return;
    finishPlayer(p, m.win, Math.max(m.ms, t - LATE_MS, min));
    tellPlayers();
    checkDone();
  }

  function post(p, said) {
    const item = { round: roundId, seat: p.seat, ...said };
    keep(feed, item);
    tellAll({ t: 'guess.said', ...item });
  }

  function act(p, m) {
    if (m.round !== roundId) return undefined;
    if (m.t === 'guess.block') return party.block(p, seats, m.seat);
    if (m.t === 'rematch') return party.vote(p);
    if (!['escape.result', 'guess.say', 'guess.react'].includes(m.t)) return false;
    if (!ESCAPE_PHASES.includes(party.state)) return undefined; // đang đếm ngược chơi lại
    if (m.t === 'escape.result') result(p, m);
    else if (m.t === 'guess.react') post(p, { result: 'react', i: m.i });
    else if (isForbidden(m.text)) tell(p, { t: 'error', code: 'not_allowed' });
    else post(p, { result: 'chat', text: m.text.trim().normalize('NFC') });
    return undefined;
  }

  // p rời, đổi kết nối hoặc đổi tên.
  function changed(p) {
    if (party.state !== 'over') {
      if (p.left && p.out === null) p.out = party.state === 'play' ? turn - 1 : turn;
      if (members.size < 2) return finish();
    }
    tellPlayers();
    checkDone();
  }

  party.open();

  const { room } = party;
  return {
    get state() { return ESCAPE_PHASES.includes(room.state) ? 'escaping' : room.state; },
    get finished() { return room.finished; },
    attach: room.attach, detach: room.detach, join: room.join, message: room.message,
  };
}
