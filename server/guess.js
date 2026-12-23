// Phòng Vẽ & đoán: các lượt pick, draw, result rồi bảng xếp hạng. Sảnh, đếm ngược, chơi lại nằm ở party.js.
// Tranh, câu đoán và điểm chỉ nằm trong RAM, không đưa vào store hay lỗi.
//
// deps: như party.js, thêm { words, random, randomBytes }.
// Tạo phòng:  ghép ngẫu nhiên { players: [{id, since}] }, phòng riêng { players: [{id}], code }.
import {
  GUESS_DRAW_MS, GUESS_LAYOUT, GUESS_MAX_PLAYERS, GUESS_PICK_MS, GUESS_RESULT_MS, OFFLINE_DONE_WAIT_MS,
} from '../shared/config.js';
import { judge, maskOf, normalize } from '../shared/answer.js';
import { cleanOps, setOp } from '../shared/ops.js';
import { createParty, shuffle } from './party.js';

export function createGuess(deps, { players, code }) {
  const { store, words, now, random, randomBytes } = deps;
  const usedWords = new Set();
  const rounds = new Map(); // mọi mã lượt của phòng -> seats của trận đó, để chặn được cả khi lượt vừa đổi
  let dropTimer; // đợi người vẽ mất kết nối
  let seats = []; // seat -> người chơi, thêm { seat, drawn, solved, score, gained }; giữ cả người đã rời
  let roundId = null;
  let turn, drawer, choices, word, ops, startsAt, endsAt;

  const party = createParty(deps, { players, code }, {
    mode: 'guess', max: GUESS_MAX_PLAYERS, last: 'over', start, resend, changed, act,
    closed: () => deps.clearTimeout(dropTimer),
  });
  const { members, all, tell, tellAll, arm } = party;

  // --- Gửi ---

  const status = (p) =>
    p.left ? 'left' : !p.online ? 'offline' : p === drawer ? 'drawing' : p.solved ? 'solved' : 'guessing';
  const scores = () => seats.map((p) => ({ seat: p.seat, score: p.score, gained: p.gained, status: status(p) }));
  const tellPlayers = () => tellAll({ t: 'guess.players', round: roundId, players: scores() });
  const text = ({ vi, en }) => ({ vi, en });

  // Nơi duy nhất từ và lựa chọn được gửi đi.
  function resend(p) {
    const phase = party.state;
    const draws = p === drawer;
    tell(p, {
      t: 'guess.state', round: roundId, turn, turns: turn + (phase === 'over' ? 0 : waiting().length),
      seat: p.seat, drawer: drawer?.seat ?? null, phase, startsAt, endsAt, isPrivate: Boolean(code), players: scores(),
      ...(phase === 'pick' && draws && { choices: choices.map(text) }),
      ...((phase === 'result' || (phase === 'draw' && draws)) && { word: word && text(word) }),
      ...(phase === 'draw' && !draws && { mask: maskOf(word) }),
      ...((phase === 'draw' || phase === 'result') && { ops }),
    });
  }

  function enter(phase, ms, next) {
    party.state = phase;
    startsAt = now();
    endsAt = startsAt + ms;
    arm(next, ms);
    all().forEach(resend);
  }

  // --- Lượt ---

  function start(here) {
    seats = shuffle(here, random);
    seats.forEach((p, seat) => Object.assign(p, { seat, drawn: false, score: 0 }));
    turn = 0;
    nextTurn();
  }

  const waiting = () => seats.filter((p) => !p.left && !p.drawn);

  // Theo thứ tự seat (đã xáo). Ai đang mất kết nối thì nhường lượt cho người sau; mất quá lâu mà không còn ai khác thì bỏ.
  function nextTurn() {
    drawer = waiting().find((p) => p.online) ?? waiting().find((p) => now() < p.offlineAt + OFFLINE_DONE_WAIT_MS);
    if (!drawer) return finish();
    drawer.drawn = true;
    turn++;
    roundId = randomBytes(16).toString('base64url');
    rounds.set(roundId, seats);
    seats.forEach((p) => Object.assign(p, { solved: false, gained: 0 }));
    word = null;
    ops = [];
    const fresh = shuffle(words.filter((w) => !usedWords.has(w.id)), random);
    // Sắp hết từ mới thì bù bằng từ cũ cho đủ 3.
    choices = [...fresh, ...shuffle(words.filter((w) => usedWords.has(w.id)), random)].slice(0, 3);
    enter('pick', GUESS_PICK_MS, () => pick(Math.floor(random() * Math.min(3, fresh.length || 3))));
    watchDrawer();
  }

  function pick(i) {
    word = choices[i];
    usedWords.add(word.id);
    enter('draw', GUESS_DRAW_MS, endTurn);
  }

  const playing = () => party.state === 'pick' || party.state === 'draw';

  function watchDrawer() {
    deps.clearTimeout(dropTimer);
    if (playing() && !drawer.online) {
      dropTimer = deps.setTimeout(endTurn, Math.max(0, drawer.offlineAt + OFFLINE_DONE_WAIT_MS - now()));
    }
  }

  // Người mất kết nối mà chưa đoán đúng thì không tính vào số người đoán.
  function payDrawer() {
    if (party.state !== 'draw') return;
    const guessers = seats.filter((p) => p !== drawer && (p.solved || (p.online && !p.left)));
    if (!guessers.length) return;
    drawer.gained = Math.round((100 * guessers.filter((p) => p.solved).length) / guessers.length);
    drawer.score += drawer.gained;
  }

  function endTurn() {
    deps.clearTimeout(dropTimer);
    payDrawer();
    enter('result', GUESS_RESULT_MS, nextTurn);
  }

  function finish() {
    deps.clearTimeout(dropTimer);
    payDrawer();
    drawer = null;
    startsAt = endsAt = now();
    party.rest();
    all().forEach(resend);
  }

  // Cần ít nhất một người đúng, để cả nhóm cùng rớt mạng một lúc không làm mất lượt.
  function checkSolved() {
    if (party.state !== 'draw') return;
    const guessers = seats.filter((p) => p !== drawer && !p.left);
    if (guessers.some((p) => p.solved) && guessers.every((p) => p.solved || !p.online)) endTurn();
  }

  // --- Message ---

  function say(p, said) {
    if (p === drawer || p.solved || now() >= endsAt) return;
    let result = judge(said, word);
    // "là con mèo hả" cũng lộ đáp án, nên không được phát chữ ra như câu sai.
    const has = (a) => ` ${normalize(said)} `.includes(` ${normalize(a)} `);
    if (result === 'wrong' && [word.vi, word.en, ...(word.also ?? [])].some(has)) result = 'close';
    const msg = { t: 'guess.said', round: roundId, seat: p.seat, result };
    const open = result === 'wrong' && Boolean(code);
    all().forEach((q) => tell(q, q === p || open ? { ...msg, text: said } : msg));
    if (result !== 'right') return;
    p.solved = true;
    p.gained = 50 + Math.round((50 * (endsAt - now())) / GUESS_DRAW_MS);
    p.score += p.gained;
    tellPlayers();
    checkSolved();
  }

  function draw(p, m) {
    if (p !== drawer || now() >= endsAt) return;
    let out;
    if (m.t === 'draw.sync') {
      ops = cleanOps(m.ops, GUESS_LAYOUT);
      out = { t: 'guess.sync', round: roundId, ops };
    } else if (m.t === 'draw.trim' && m.n <= ops.length) {
      ops.length = m.n;
      out = { t: 'guess.trim', round: roundId, n: m.n };
    } else if (m.t === 'draw.set' && setOp(ops, m.i, m.op, GUESS_LAYOUT)) {
      out = { t: 'guess.set', round: roundId, i: m.i, op: m.op };
    } else return tell(p, { t: 'error', code: 'bad_op' });
    all().forEach((q) => { if (q !== p) tell(q, out); });
  }

  // Cả hai phải ngồi cùng trận có lượt đó; người kia có thể đã rời.
  function block(p, m) {
    const group = rounds.get(m.round);
    if (!group) return undefined;
    const other = group[m.seat];
    if (!other || other.id === p.id || !group.some((q) => q.id === p.id)) return false;
    return party.tryStore(() => { store.blockPlayer(p.id, other.id); return true; }, false);
  }

  function act(p, m) {
    if (m.t === 'guess.block') return block(p, m);
    if (m.round !== roundId) return undefined;
    if (m.t === 'done' || m.t === 'draw.final') return false;
    if (m.t === 'rematch') party.vote(p);
    else if (m.t === 'guess.pick') { if (party.state === 'pick' && p === drawer && now() < endsAt) pick(m.i); }
    else if (party.state !== 'draw') return undefined;
    else if (m.t === 'guess.say') say(p, m.text.trim());
    else draw(p, m);
    return undefined;
  }

  // p rời hoặc đổi kết nối.
  function changed(p) {
    if (party.state !== 'over') {
      if (members.size < 2) return finish();
      if (p === drawer && playing()) {
        if (p.left) return endTurn();
        watchDrawer();
      }
    }
    tellPlayers();
    checkSolved();
  }

  party.open();

  const { room } = party;
  return {
    get state() { return ['pick', 'draw', 'result', 'over'].includes(room.state) ? 'guessing' : room.state; },
    get finished() { return room.finished; },
    attach: room.attach, detach: room.detach, join: room.join, message: room.message,
  };
}
