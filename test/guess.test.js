// Luật phòng Vẽ & đoán với đồng hồ giả. isServerMessage đã cấm `word`, `choices` ở message của người đoán;
// ngoài ra mỗi message gửi đi còn bị quét chuỗi thô để tìm từ và lựa chọn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGuess } from '../server/guess.js';
import { openStore } from '../server/store.js';
import { maskOf } from '../shared/answer.js';
import { isServerMessage } from '../shared/protocol.js';
import {
  COUNTDOWN_MS, GUESS_DRAW_MS, GUESS_PICK_MS, GUESS_RESULT_MS, LOBBY_TTL_MS, OFFLINE_DONE_WAIT_MS, REMATCH_MS, REVEAL_KEEP_MS,
} from '../shared/config.js';

const T0 = 1_000_000;
const CODE = 'ABCDEFGH';
const makeWords = (n) => Array.from({ length: n }, (_, i) => {
  const c = String.fromCharCode(97 + i).repeat(9);
  return { id: `w-${c}`, vi: `từ ${c}`, en: `word ${c}`, also: [`also ${c}`] };
});
const core = (w) => w.vi.slice(3);
const stroke = (x) => ({ c: 1, w: 1, p: [x, x, x + 1, x + 1] });

function world(n, { code, words = makeWords(12), seed = 7 } = {}) {
  let time = T0;
  let timerId = 0;
  const timers = new Map();
  const store = openStore(':memory:');
  const w = {
    store, timers, words, log: [], exits: [], errors: [], closed: 0,
    ids: Array.from({ length: n }, () => store.createPlayer(T0).playerId),
    get time() { return time; },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        timers.delete(next[0]);
        time = next[1].at;
        next[1].fn();
      }
      time = end;
    },
    lag(ms) { time += ms; },
    got: (id, t) => w.log.filter((e) => e.id === id && (!t || e.msg.t === t)).map((e) => e.msg),
    last: (id, t = 'guess.state') => w.got(id, t).at(-1),
    say: (id, t, rest = {}) => w.room.message(id, { t, ...rest }),
    act: (id, t, rest = {}) => w.say(id, t, { round: w.last(id).round, ...rest }),
    guess: (id, text) => w.act(id, 'guess.say', { text }),
    set: (id, i, op) => w.act(id, 'draw.set', { i, op }),
    get here() { return w.ids.filter((id) => !w.exits.some(([x]) => x === id)); },
    get state() { return w.last(w.here[0]); },
    get phase() { return w.state.phase; },
    get drawer() { return w.here.find((id) => w.last(id).seat === w.state.drawer); },
    get guessers() { return w.here.filter((id) => id !== w.drawer); },
    get word() { return w.last(w.drawer).word; },
    pick: (i = 0) => w.act(w.drawer, 'guess.pick', { i }),
    solve: (id) => w.guess(id, w.word.vi),
    playerOf: (id, who = w.here[0]) => w.log.findLast((e) => e.id === who && e.msg.players).msg.players[w.last(id).seat],
    // Chơi hết trận, không ai đoán.
    toOver() { while (w.phase !== 'over') w.advance(1000); },
    // Quét mọi message đã gửi cho từng người: trước `result` của lượt, chỉ người vẽ được thấy từ và lựa chọn.
    secrecy() {
      let secret = []; // từ đang giấu
      const own = new Map();
      for (const { id, msg } of w.log) {
        if (msg.t === 'guess.state') {
          own.set(id, msg.seat);
          if (msg.phase === 'pick' && msg.choices) secret = msg.choices.map(core);
          if (msg.phase === 'result' || msg.phase === 'over') secret = [];
        }
        const drawing = msg.t === 'guess.state' && msg.seat === msg.drawer;
        const mine = msg.t === 'guess.said' && msg.seat === own.get(id);
        if (drawing || mine) continue;
        for (const s of secret) assert.ok(!JSON.stringify(msg).includes(s), `lộ ${s} cho ${id}: ${JSON.stringify(msg)}`);
      }
    },
    gone() { assert.deepEqual([w.closed, w.room.state, timers.size, w.errors], [1, 'closed', 0, []]); },
  };
  w.room = createGuess({
    store, words,
    now: () => time,
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: time + ms }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    send(id, msg) {
      assert.ok(isServerMessage(msg), `message sai hợp đồng: ${JSON.stringify(msg)}`);
      w.log.push({ id, msg: structuredClone(msg) });
    },
    onExit: (id, since) => w.exits.push([id, since]),
    onClose: () => w.closed++,
    onError: (e) => w.errors.push(e.message),
    randomBytes: (k) => crypto.getRandomValues(Buffer.alloc(k)),
  }, code
    ? { players: [{ id: w.ids[0] }], code }
    : { players: w.ids.map((id) => ({ id, since: T0 - 1000 })) });
  if (code) w.ids.slice(1).forEach((id) => assert.equal(w.room.join(id), true));
  return w;
}
const picking = (n, opts) => {
  const w = world(n, opts);
  if (opts?.code && n < 8) w.say(w.ids[0], 'room.start');
  w.advance(COUNTDOWN_MS);
  return w;
};
const drawing = (n, opts) => { const w = picking(n, opts); w.pick(); return w; };

// --- Trận ---

for (const n of [2, 3, 4, 8]) {
  test(`${n} người: mỗi người vẽ đúng một lượt, đúng mốc giờ, rồi xếp hạng và hết hạn`, () => {
    const w = picking(n, { code: CODE });
    assert.equal(w.room.state, 'guessing');
    const drawers = new Set();
    const rounds = new Set();
    const seats = w.ids.map((id) => w.last(id).seat);
    assert.deepEqual([...seats].sort(), [...Array(n).keys()]);
    for (let turn = 1; turn <= n; turn++) {
      const s = w.state;
      assert.deepEqual([s.phase, s.turn, s.turns, s.startsAt, s.endsAt], ['pick', turn, n, w.time, w.time + GUESS_PICK_MS]);
      drawers.add(w.drawer);
      rounds.add(s.round);
      w.advance(GUESS_PICK_MS - 1);
      assert.equal(w.phase, 'pick');
      w.advance(1); // hết giờ chọn: server chọn trong 3 từ đã đưa
      assert.deepEqual([w.phase, w.state.endsAt], ['draw', w.time + GUESS_DRAW_MS]);
      const { choices } = w.got(w.drawer, 'guess.state').at(-2);
      assert.ok(choices.some((c) => c.vi === w.word.vi));
      for (const id of w.guessers) assert.deepEqual(w.last(id).mask, maskOf(w.word));
      const { word } = w;
      w.advance(GUESS_DRAW_MS - 1);
      assert.equal(w.phase, 'draw');
      w.advance(1);
      for (const id of w.ids) assert.deepEqual([w.last(id).phase, w.last(id).word], ['result', word]);
      w.advance(GUESS_RESULT_MS);
      assert.deepEqual(w.ids.map((id) => w.last(id).seat), seats);
    }
    assert.deepEqual([drawers.size, rounds.size, w.phase, w.state.drawer], [n, n, 'over', null]);
    assert.ok(w.room.finished);
    w.secrecy();
    w.advance(REVEAL_KEEP_MS);
    assert.ok(w.ids.every((id) => w.last(id, 'idle').reason === 'expired'));
    w.gone();
  });
}

test('điểm: 100 khi đúng ngay, 50 ở sát giờ, người vẽ theo tỉ lệ; đủ người đúng thì hết lượt sớm', () => {
  const w = drawing(3);
  const [a, b] = w.guessers;
  const d = w.drawer;
  w.solve(a);
  assert.deepEqual(w.playerOf(a), { seat: w.last(a).seat, score: 100, gained: 100, status: 'solved' });
  w.advance(GUESS_DRAW_MS / 2);
  assert.equal(w.phase, 'draw');
  w.solve(b);
  assert.deepEqual([w.playerOf(b).gained, w.playerOf(d).gained, w.phase], [75, 100, 'result']);

  w.advance(GUESS_RESULT_MS);
  w.pick();
  assert.ok(w.state.players.every((p) => p.gained === 0));
  const [c] = w.guessers;
  const e = w.drawer;
  w.advance(GUESS_DRAW_MS - 1);
  w.solve(c);
  assert.equal(w.playerOf(c).gained, 50);
  w.advance(1);
  assert.deepEqual([w.phase, w.playerOf(e).gained], ['result', 50]);
  w.toOver();
  for (const p of w.state.players) assert.ok(p.score >= 0 && p.score <= 3 * 100);
  w.secrecy();
});

test('không ai đúng: người vẽ 0 điểm', () => {
  const w = drawing(2);
  w.advance(GUESS_DRAW_MS);
  assert.ok(w.state.players.every((p) => p.score === 0 && p.gained === 0));
});

// --- Câu đoán ---

for (const code of [undefined, CODE]) {
  test(`câu đoán, phòng ${code ? 'riêng' : 'người lạ'}: chữ đúng hoặc gần đúng không đến người khác`, () => {
    const w = drawing(4, { code });
    const [a, b] = w.guessers;
    const others = w.ids.filter((id) => id !== a);
    const { word } = w;
    const near = `${core(word).slice(0, -1)}z`;
    const cases = [
      ['  sai rồi  ', 'wrong', 'sai rồi'], [`word ${near}`, 'close'], [`là ${word.en} hả`, 'close'],
      [`also ${core(word)}`.toUpperCase(), 'right'],
    ];
    for (const [text, result, clean = text] of cases) {
      w.guess(a, text);
      const msg = { t: 'guess.said', round: w.state.round, seat: w.last(a).seat, result };
      assert.deepEqual(w.last(a, 'guess.said'), { ...msg, text: clean });
      for (const id of others) {
        assert.deepEqual(w.last(id, 'guess.said'), result === 'wrong' && code ? { ...msg, text: clean } : msg);
      }
    }
    const count = w.log.length;
    w.guess(a, word.vi); // đã đúng
    w.guess(a, 'cho người khác biết');
    w.guess(w.drawer, word.vi); // người vẽ
    assert.equal(w.log.length, count);
    assert.equal(w.playerOf(a).score, 100);
    assert.equal(w.playerOf(b).status, 'guessing');
    w.secrecy();
  });
}

test('câu đoán và nét đến muộn, sai pha, sai người đều bị bỏ', () => {
  const w = picking(3);
  const [a] = w.guessers;
  const first = w.drawer;
  w.act(a, 'guess.pick', { i: 0 }); // không phải người vẽ
  assert.equal(w.phase, 'pick');
  w.guess(a, 'gì đó');
  w.set(first, 0, stroke(1));
  w.pick(2);
  const { word } = w;
  assert.equal(word.vi, w.got(first, 'guess.state').at(-2).choices[2].vi);
  w.pick(0); // chọn lại
  assert.equal(w.word.vi, word.vi);
  w.set(a, 0, stroke(5));
  const old = w.state.round;
  const quiet = (fn) => { const n = w.log.length; fn(); assert.deepEqual(w.log.slice(n), []); };
  w.lag(GUESS_DRAW_MS); // timer trễ, giờ đã hết
  quiet(() => { w.solve(a); w.set(first, 0, stroke(1)); });
  w.advance(0);
  assert.deepEqual([w.phase, w.state.ops], ['result', []]);
  quiet(() => { w.guess(a, word.vi); w.set(first, 0, stroke(1)); });
  w.advance(GUESS_RESULT_MS);
  w.pick();
  quiet(() => {
    w.say(a, 'guess.say', { round: old, text: 'muộn' });
    for (const id of w.ids) w.say(id, 'draw.set', { round: old, i: 0, op: stroke(1) });
    for (const id of w.ids) w.say(id, 'guess.pick', { round: old, i: 0 });
  });
  w.act(a, 'done', { value: true });
  assert.equal(w.last(a, 'error').code, 'wrong_state');
  w.secrecy();
});

// --- Nét ---

test('nét chuyển ngay cho người khác người vẽ; nét sai bị từ chối; result giữ tranh', () => {
  const w = drawing(3);
  const d = w.drawer;
  const { round } = w.state;
  const relayed = (id) => w.got(id).filter((m) => ['guess.set', 'guess.trim', 'guess.sync'].includes(m.t));
  w.set(d, 0, stroke(1));
  w.set(d, 1, stroke(2));
  w.act(d, 'draw.trim', { n: 1 });
  w.act(d, 'draw.sync', { ops: [stroke(3), { c: 99 }, stroke(4)] });
  const good = [
    { t: 'guess.set', round, i: 0, op: stroke(1) }, { t: 'guess.set', round, i: 1, op: stroke(2) },
    { t: 'guess.trim', round, n: 1 }, { t: 'guess.sync', round, ops: [stroke(3), stroke(4)] },
  ];
  w.set(d, 9, stroke(1));
  w.set(d, 0, { c: 1, w: 1, p: [1401, 0] }); // ngoài khung 1200
  w.act(d, 'draw.trim', { n: 5 });
  assert.equal(w.got(d, 'error').filter((m) => m.code === 'bad_op').length, 3);
  for (const id of w.guessers) assert.deepEqual(relayed(id), good);
  assert.deepEqual(relayed(d), []);
  w.advance(GUESS_DRAW_MS);
  for (const id of w.ids) assert.deepEqual(w.last(id).ops, [stroke(3), stroke(4)]);
  w.advance(GUESS_RESULT_MS);
  w.pick();
  assert.deepEqual(w.state.ops, []);
});

// --- Rời, rớt mạng ---

for (const phase of ['pick', 'draw', 'result', 'over']) {
  for (const how of ['rời', 'rớt mạng']) {
    test(`người vẽ ${how} ở ${phase}`, () => {
      const w = picking(3);
      if (phase !== 'pick') { w.advance(4_000); w.pick(); }
      if (phase === 'result' || phase === 'over') w.guessers.forEach((id) => w.solve(id));
      if (phase === 'over') w.toOver();
      const d = w.drawer ?? w.ids[0];
      const seat = w.last(d).seat;
      const [a] = w.ids.filter((id) => id !== d);
      const before = w.last(a);
      const { word } = w.last(d);
      if (how === 'rời') w.say(d, 'room.leave');
      else w.room.detach(d);
      const now = w.last(a);
      assert.equal(w.log.findLast((e) => e.id === a && e.msg.players).msg.players[seat].status, how === 'rời' ? 'left' : 'offline');
      const running = phase === 'pick' || phase === 'draw';
      if (running && how === 'rời') {
        assert.deepEqual([now.phase, now.word], ['result', word ?? null]);
      } else if (running) {
        assert.equal(now.phase, phase);
        w.advance(OFFLINE_DONE_WAIT_MS - 1);
        assert.notEqual(w.last(a).phase, 'result');
        w.advance(1);
        assert.equal(w.last(a).phase, 'result');
      } else assert.deepEqual(now, before);
      if (phase !== 'over') {
        w.advance(GUESS_RESULT_MS);
        assert.deepEqual([w.last(a).phase, w.last(a).turn, w.last(a).turns], ['pick', 2, 3]);
      }
      for (let i = 0; i < 300 && w.last(a).phase !== 'over'; i++) w.advance(1_000);
      assert.equal(w.last(a).phase, 'over');
      w.secrecy();
      w.advance(REVEAL_KEEP_MS);
      w.gone();
    });
  }
}

test('người vẽ quay lại trong 10 giây: vẽ tiếp, nhận lại từ và nét; ở pick nhận lại đúng 3 lựa chọn', () => {
  const w = picking(3);
  const d = w.drawer;
  const { choices } = w.last(d);
  w.room.detach(d);
  w.advance(5_000);
  w.room.attach(d);
  assert.deepEqual(w.last(d).choices, choices);
  w.pick();
  w.set(d, 0, stroke(1));
  w.room.detach(d);
  w.advance(OFFLINE_DONE_WAIT_MS - 1);
  w.room.attach(d);
  assert.deepEqual([w.last(d).phase, w.last(d).word.vi, w.last(d).ops], ['draw', choices[0].vi, [stroke(1)]]);
  w.advance(OFFLINE_DONE_WAIT_MS);
  assert.equal(w.phase, 'draw');
  w.secrecy();
});

test('người đoán nối lại giữa lượt: có nét và mask, không có từ; đã đúng thì vẫn là solved', () => {
  const w = drawing(4);
  const [a, b, c] = w.guessers;
  w.set(w.drawer, 0, stroke(1));
  w.solve(a);
  w.room.detach(a);
  assert.equal(w.playerOf(a, b).status, 'offline');
  w.room.detach(b);
  assert.equal(w.phase, 'draw');
  w.room.attach(b);
  assert.deepEqual([w.last(b).ops, w.last(b).mask, 'word' in w.last(b)], [[stroke(1)], maskOf(w.word), false]);
  w.room.attach(a);
  assert.equal(w.playerOf(a, b).status, 'solved');
  w.solve(b);
  assert.equal(w.phase, 'draw');
  w.room.detach(c); // người đoán còn lại rớt mạng: những người đang kết nối đều đúng rồi
  assert.equal(w.last(a).phase, 'result');
  assert.equal(w.playerOf(w.drawer, a).gained, 100);
  w.secrecy();
});

test('mọi người đoán cùng rớt mạng mà chưa ai đúng: lượt chưa kết thúc', () => {
  const w = drawing(3);
  w.guessers.forEach((id) => w.room.detach(id));
  assert.equal(w.last(w.drawer).phase, 'draw');
});

test('đến lượt người đang mất kết nối: nhường người sau; mất hẳn thì bỏ lượt', () => {
  const w = drawing(4);
  const bySeat = [...w.ids].sort((x, y) => w.last(x).seat - w.last(y).seat);
  w.room.detach(bySeat[1]);
  w.advance(GUESS_DRAW_MS + GUESS_RESULT_MS);
  assert.equal(w.last(bySeat[0]).drawer, 2);
  w.room.attach(bySeat[1]);
  w.advance(GUESS_PICK_MS + GUESS_DRAW_MS + GUESS_RESULT_MS);
  assert.equal(w.last(bySeat[0]).drawer, 1);
  w.room.detach(bySeat[3]);
  w.advance(GUESS_PICK_MS + GUESS_DRAW_MS + GUESS_RESULT_MS);
  const over = w.last(bySeat[0]);
  assert.deepEqual([over.phase, over.turn, over.turns], ['over', 3, 3]);
});

test('còn dưới hai người thì hết trận; người đoán rời làm số còn lại đều đúng thì hết lượt', () => {
  const w = drawing(4);
  const [a, b, c] = w.guessers;
  w.solve(a);
  w.say(b, 'room.leave');
  assert.equal(w.phase, 'draw');
  w.say(c, 'room.leave');
  assert.equal(w.last(a).phase, 'result');
  assert.equal(w.last(a).turns, 2);
  w.say(a, 'room.leave');
  const d = w.here[0];
  assert.deepEqual([w.last(d).phase, w.last(d).drawer], ['over', null]);
  w.act(d, 'rematch');
  assert.equal(w.last(d, 'idle').reason, 'rematch_failed');
  w.gone();
});

test('mọi người mất kết nối: phòng tự kết thúc, không còn timer', () => {
  const w = drawing(4);
  w.ids.forEach((id) => w.room.detach(id));
  w.advance(OFFLINE_DONE_WAIT_MS + GUESS_RESULT_MS + REVEAL_KEEP_MS);
  w.gone();
});

for (const phase of ['pick', 'draw', 'result', 'over']) {
  test(`cả phòng rời ở ${phase}: không còn timer`, () => {
    const w = picking(3);
    while (w.phase !== phase) w.advance(1_000);
    w.room.detach(w.drawer ?? w.ids[0]); // có cả timer đợi người vẽ
    w.ids.forEach((id) => w.say(id, 'room.leave'));
    w.gone();
  });
}

// --- Sảnh, chơi lại, từ, chặn ---

test('sảnh: chỉ chủ phòng bắt đầu, đủ 8 thì tự đếm ngược, người thứ 9 bị từ chối', () => {
  const w = world(7, { code: CODE });
  const [host, guest] = w.ids;
  assert.deepEqual(w.last(host, 'lobby'), { t: 'lobby', mode: 'guess', code: CODE, count: 7, isHost: true, expiresAt: T0 + LOBBY_TTL_MS });
  w.say(guest, 'room.start');
  assert.deepEqual([w.last(guest, 'error').code, w.room.state], ['wrong_state', 'lobby']);
  const [eighth, ninth] = [1, 2].map(() => w.store.createPlayer(T0).playerId);
  assert.equal(w.room.join(eighth), true);
  assert.deepEqual(w.last(eighth, 'matched'), { t: 'matched', mode: 'guess', count: 8, startsAt: T0 + COUNTDOWN_MS });
  assert.equal(w.room.join(ninth), false);
  w.advance(COUNTDOWN_MS);
  assert.equal(w.room.join(ninth), false);
  assert.equal(w.state.players.length, 8);
});

test('chơi lại với 2 đến 8 người: seat, điểm và lượt làm lại từ đầu', () => {
  for (let n = 2; n <= 8; n++) {
    const w = picking(8, { code: CODE });
    w.toOver();
    const [first, ...rest] = w.ids.slice(0, n);
    w.act(first, 'rematch');
    assert.deepEqual(w.last(first, 'rematch'), { t: 'rematch', votes: 1, of: 8, deadline: w.time + REMATCH_MS });
    rest.forEach((id) => w.act(id, 'rematch'));
    if (n < 8) w.advance(REMATCH_MS);
    assert.equal(w.last(first, 'matched').count, n);
    assert.equal(w.room.state, 'starting');
    for (const id of w.ids.slice(n)) assert.equal(w.last(id, 'idle').reason, 'rematch_missed');
    w.advance(COUNTDOWN_MS);
    assert.deepEqual([w.phase, w.state.turn, w.state.turns, w.state.players.length], ['pick', 1, n, n]);
    assert.ok(w.state.players.every((p) => p.score === 0));
    w.toOver();
    w.secrecy();
  }
});

test('không lặp từ trong một phòng, kể cả qua các lần chơi lại, khi còn từ chưa dùng', () => {
  const w = picking(4, { words: makeWords(12) });
  const used = [];
  for (let match = 0; match < 4; match++) {
    while (w.phase !== 'over') {
      if (w.phase === 'pick') {
        const { choices } = w.last(w.drawer);
        assert.equal(new Set(choices.map((c) => c.vi)).size, 3);
        w.advance(GUESS_PICK_MS);
        used.push(w.word.vi);
      }
      w.advance(1_000);
    }
    w.ids.forEach((id) => w.act(id, 'rematch'));
    w.advance(COUNTDOWN_MS);
  }
  assert.equal(new Set(used.slice(0, 12)).size, 12);
  assert.equal(used.length, 16); // hết từ mới vẫn chơi tiếp được
});

test('chặn: chỉ người cùng trận, kể cả khi lượt đã đổi hoặc người kia đã rời; chơi lại thì tách ra', () => {
  const w = drawing(4);
  const [a, b, c, d] = w.ids;
  const seat = (id) => w.last(id).seat;
  const { round } = w.state;
  w.act(a, 'guess.block', { seat: seat(a) });
  w.act(a, 'guess.block', { seat: 7 });
  assert.equal(w.got(a, 'error').filter((m) => m.code === 'wrong_state').length, 2);
  w.say(a, 'guess.block', { round: 'x'.repeat(22), seat: seat(b) });
  assert.ok(!w.store.isBlocked(a, b));
  const count = w.log.length;
  w.say(d, 'room.leave');
  w.advance(GUESS_PICK_MS + GUESS_DRAW_MS + GUESS_RESULT_MS);
  assert.notEqual(w.last(a).round, round);
  w.say(a, 'guess.block', { round, seat: seat(b) });
  w.say(a, 'guess.block', { round, seat: seat(b) });
  w.say(a, 'guess.block', { round, seat: seat(d) });
  assert.ok(w.store.isBlocked(a, b) && w.store.isBlocked(b, a) && w.store.isBlocked(a, d) && !w.store.isBlocked(a, c));
  assert.ok(w.log.slice(count).every((e) => e.msg.t !== 'error')); // người bị chặn không được báo
  while (w.last(a).phase !== 'over') w.advance(1_000);
  for (const id of [a, b, c]) w.act(id, 'rematch');
  assert.equal(w.last(b, 'idle').reason, 'rematch_failed');
  assert.equal(w.last(a, 'matched').count, 2);
});

test('sảnh từ chối người bị chặn; DB hỏng lúc chặn thì phòng vẫn chạy', () => {
  const w = world(3, { code: CODE });
  const stranger = w.store.createPlayer(T0).playerId;
  w.store.blockPlayer(w.ids[1], stranger);
  assert.equal(w.room.join(stranger), false);
  w.say(w.ids[0], 'room.start');
  w.advance(COUNTDOWN_MS);
  w.store.blockPlayer = () => { throw new Error('hỏng'); };
  w.act(w.ids[0], 'guess.block', { seat: w.last(w.ids[1]).seat });
  assert.deepEqual([w.errors, w.last(w.ids[0], 'error').code, w.phase], [['hỏng'], 'wrong_state', 'pick']);
});

test('data/words.json thật: mọi từ tạo được message hợp lệ và đoán được bằng cả hai tiếng', () => {
  const words = JSON.parse(readFileSync(new URL('../data/words.json', import.meta.url)));
  for (const word of words) {
    const w = drawing(3, { words: [word, { ...word, id: 'x-1' }, { ...word, id: 'x-2' }] });
    const [a, b] = w.guessers;
    w.guess(a, word.vi);
    w.guess(b, word.en);
    assert.equal(w.phase, 'result', word.id);
  }
});
