// Phòng Vẽ & đoán: các lượt pick, draw, result rồi bảng xếp hạng. Sảnh, đếm ngược, chơi lại nằm ở party.js.
// Tranh, chữ trong khung chat và điểm chỉ nằm trong RAM, không đưa vào store hay lỗi.
//
// deps: như party.js, thêm { words, random, randomBytes }.
// Tạo phòng:  ghép ngẫu nhiên { players: [{id, since}] }, phòng riêng { players: [{id, name}], code }.
import {
  FEED_KEEP, GUESS_DRAW_MS, GUESS_HINTS, GUESS_HINT_MS, GUESS_LAYOUT, GUESS_MAX_PLAYERS, GUESS_PICK_MS, GUESS_RESULT_MS,
  GUESS_TWICE_MAX, OFFLINE_DONE_WAIT_MS,
} from '../shared/config.js';
import { judge, maskOf } from '../shared/answer.js';
import { cleanOps, setOp } from '../shared/ops.js';
import { GUESS_PHASES } from '../shared/protocol.js';
import { hasAnswer, isForbidden } from './chat.js';
import { hintsOf } from './hint.js';
import { createParty, shuffle } from './party.js';

export function createGuess(deps, { players, code }) {
  const { store, words, now, random, randomBytes } = deps;
  const usedWords = new Set();
  const rounds = new Map(); // mã lượt của trận này và trận trước -> seats của trận đó, để chặn được cả khi lượt vừa đổi
  let dropTimer; // đợi người vẽ, hoặc người đoán cuối cùng, nối lại
  let hintTimer;
  // seat -> người chơi, thêm { seat, due, solved, score, gained, feed, later }; giữ cả người đã rời.
  // due: số lượt còn được vẽ. feed: những gì người đó được thấy. later: câu của người biết, đưa khi hết lượt.
  let seats = [];
  let roundId = null;
  let turn, drawer, choices, word, hints, step, ops, startsAt, endsAt;

  const party = createParty(deps, { players, code }, {
    mode: 'guess', max: GUESS_MAX_PLAYERS, last: 'over', names: true, start, changed, act, admit,
    resend(p) {
      tellState(p);
      tell(p, { t: 'guess.feed', round: roundId, items: p.feed });
    },
    closed: stopTimers,
  });
  const { members, all, tell, tellAll, arm } = party;

  function stopTimers() {
    deps.clearTimeout(dropTimer);
    deps.clearTimeout(hintTimer);
  }

  // --- Gửi ---

  const status = (p) =>
    p.left ? 'left' : !p.online ? 'offline' : p === drawer ? 'drawing' : p.solved ? 'solved' : 'guessing';
  const scores = () => seats.map((p) => ({ seat: p.seat, score: p.score, gained: p.gained, status: status(p), ...(p.name && { name: p.name }) }));
  const tellPlayers = () => tellAll({ t: 'guess.players', round: roundId, players: scores() });
  const text = ({ vi, en }) => ({ vi, en });

  // Nơi duy nhất từ và lựa chọn được gửi đi. Gợi ý: ở đây và ở nextHint, luôn là hints[step].
  function tellState(p) {
    const phase = party.state;
    const draws = p === drawer;
    tell(p, {
      t: 'guess.state', round: roundId, turn, turns: turn + (phase === 'over' ? 0 : waiting().reduce((n, q) => n + q.due, 0)),
      seat: p.seat, drawer: drawer?.seat ?? null, phase, startsAt, endsAt, isPrivate: Boolean(code), players: scores(),
      ...(code && { code }),
      ...(phase === 'pick' && draws && { choices: choices.map(text) }),
      ...((phase === 'result' || (phase === 'draw' && draws)) && { word: text(word) }),
      ...(phase === 'draw' && !draws && { mask: maskOf(word) }),
      ...(phase === 'draw' && { hint: hints[step] }),
      ...((phase === 'draw' || phase === 'result') && { ops }),
    });
  }

  function enter(phase, ms, next) {
    party.state = phase;
    startsAt = now();
    endsAt = startsAt + ms;
    arm(next, ms);
    all().forEach(tellState);
  }

  // --- Lượt ---

  function start(here) {
    for (const [id, group] of rounds) if (group !== seats) rounds.delete(id);
    seats = shuffle(here, random);
    seats.forEach((p, seat) => sit(p, seat, seats.length <= GUESS_TWICE_MAX ? 2 : 1));
    turn = 0;
    nextTurn();
  }

  const sit = (p, seat, due) => Object.assign(p, { seat, due, solved: false, score: 0, gained: 0, feed: [], later: [] });

  // Người vào giữa trận: về ghế cũ, hoặc ngồi ghế kế tiếp nếu còn.
  function admit(id) {
    const old = seats.find((p) => p.id === id);
    if (old || seats.length === GUESS_MAX_PLAYERS) return old ?? null;
    const p = sit({ id }, seats.length, 1);
    seats.push(p);
    return p;
  }

  // Ai còn nhiều lượt hơn thì vẽ trước, rồi theo seat (đã xáo): cả vòng một xong mới đến vòng hai và người vào sau.
  const waiting = () => seats.filter((p) => !p.left && p.due).sort((a, b) => b.due - a.due);
  const others = () => seats.filter((p) => p !== drawer);
  // Lúc cả nhóm đã vắng đủ lâu; Infinity khi còn người đang kết nối.
  const lostAt = (list) => (list.some((p) => p.online) ? Infinity : Math.max(...list.map((p) => p.offlineAt)) + OFFLINE_DONE_WAIT_MS);

  // Ai đang mất kết nối thì nhường lượt cho người sau; mất quá lâu mà không còn ai khác thì bỏ.
  // Ngoài người vẽ không còn ai đã lâu thì hết trận.
  function nextTurn() {
    reveal();
    drawer = waiting().find((p) => p.online) ?? waiting().find((p) => now() < lostAt([p]));
    if (!drawer || now() >= lostAt(others())) return finish();
    drawer.due--;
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
    watchDrops();
  }

  function pick(i) {
    word = choices[i];
    usedWords.add(word.id);
    hints = hintsOf(word, random);
    step = 0;
    enter('draw', GUESS_DRAW_MS, endTurn);
    armHint();
  }

  function armHint() {
    if (step < GUESS_HINTS) hintTimer = deps.setTimeout(nextHint, startsAt + (step + 1) * GUESS_HINT_MS - now());
  }

  function nextHint() {
    step++;
    tellAll({ t: 'guess.hint', round: roundId, hint: hints[step] });
    armHint();
  }

  const playing = () => party.state === 'pick' || party.state === 'draw';

  // Vắng người vẽ, hoặc vắng hết người đoán, quá lâu thì hết lượt.
  function watchDrops() {
    deps.clearTimeout(dropTimer);
    if (!playing()) return;
    const at = Math.min(lostAt([drawer]), lostAt(others()));
    if (at < Infinity) dropTimer = deps.setTimeout(endTurn, Math.max(0, at - now()));
  }

  // Người mất kết nối mà chưa đoán đúng thì không tính vào số người đoán.
  function payDrawer() {
    if (party.state !== 'draw') return;
    const guessers = others().filter((p) => p.solved || p.online);
    if (!guessers.length) return;
    drawer.gained = Math.round((100 * guessers.filter((p) => p.solved).length) / guessers.length);
    drawer.score += drawer.gained;
  }

  function endTurn() {
    stopTimers();
    if (!word) {
      choices.forEach((c) => usedWords.add(c.id)); // câu của người vẽ sắp lộ, nên các lựa chọn này không ra lại ngay
      return nextTurn();
    }
    payDrawer();
    enter('result', GUESS_RESULT_MS, nextTurn);
    reveal();
  }

  function finish() {
    stopTimers();
    payDrawer();
    drawer = null;
    startsAt = endsAt = now();
    party.rest();
    all().forEach(tellState);
    reveal();
  }

  // Không còn ai kết nối thì để watchDrops đợi, để cả nhóm cùng rớt mạng một lúc không làm mất lượt.
  function checkSolved() {
    if (party.state !== 'draw') return;
    const guessers = others().filter((p) => !p.left);
    const here = guessers.filter((p) => p.online);
    if ((here.length ? here : guessers).every((p) => p.solved)) endTurn();
  }

  // --- Message ---

  const keep = (list, item) => { if (list.push(item) > FEED_KEEP) list.shift(); };

  // Nơi duy nhất chữ của người chơi được gửi đi. Người đang vắng cũng được ghi vào `feed`, để thấy khi quay lại.
  function give(q, item) {
    keep(q.feed, item);
    tell(q, { t: 'guess.said', ...item });
  }

  // view(q): phần q được thấy.
  const post = (p, view) => seats.forEach((q) => give(q, { round: roundId, seat: p.seat, ...view(q) }));

  // Hết lượt: ai chưa biết từ giờ nhận các câu của người biết trong lượt đó.
  const reveal = () => seats.forEach((q) => q.later.splice(0).forEach((item) => give(q, item)));

  function say(p, said) {
    const drawing = party.state === 'draw';
    if (drawing && now() >= endsAt) return;
    if (isForbidden(said)) return tell(p, { t: 'error', code: 'not_allowed' });
    const knows = (q) => playing() && (q === drawer || q.solved);
    if (knows(p)) {
      const item = { round: roundId, seat: p.seat, result: 'chat', text: said, aside: true };
      return seats.forEach((q) => (knows(q) ? give(q, item) : keep(q.later, item)));
    }
    if (!drawing) return post(p, () => ({ result: 'chat', text: said }));
    let result = judge(said, word);
    if (result === 'wrong' && hasAnswer(said, word)) result = 'close';
    post(p, (q) => (q === p || result === 'wrong' || (result === 'close' && knows(q)) ? { result, text: said } : { result }));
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
    else if (m.t === 'guess.say' || m.t === 'guess.react') {
      if (!GUESS_PHASES.includes(party.state)) return undefined; // đang đếm ngược chơi lại
      if (m.t === 'guess.say') say(p, m.text.trim().normalize('NFC'));
      else post(p, () => ({ result: 'react', i: m.i }));
    } else if (m.t === 'guess.pick') { if (party.state === 'pick' && p === drawer && now() < endsAt) pick(m.i); }
    else if (party.state !== 'draw') return undefined;
    else draw(p, m);
    return undefined;
  }

  // p vào, rời, đổi kết nối hoặc đổi tên.
  function changed(p) {
    if (party.state !== 'over') {
      if (members.size < 2) return finish();
      if (p === drawer && p.left && playing()) return endTurn();
      watchDrops();
    }
    tellPlayers();
    checkSolved();
  }

  party.open();

  const { room } = party;
  return {
    get state() { return GUESS_PHASES.includes(room.state) ? 'guessing' : room.state; },
    get finished() { return room.finished; },
    attach: room.attach, detach: room.detach, join: room.join, message: room.message,
  };
}
