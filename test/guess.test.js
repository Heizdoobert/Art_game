// Luật phòng Vẽ & đoán với đồng hồ giả. isServerMessage đã cấm `word`, `choices` ở message của người đoán;
// ngoài ra mỗi message gửi đi còn bị quét chuỗi thô để tìm từ và lựa chọn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasAnswer, isForbidden } from '../server/chat.js';
import { createGuess } from '../server/guess.js';
import { hintsOf } from '../server/hint.js';
import { openStore } from '../server/store.js';
import { maskOf, normalize } from '../shared/answer.js';
import { isServerMessage } from '../shared/protocol.js';
import {
  COUNTDOWN_MS, FEED_KEEP, GUESS_DRAW_MS, GUESS_HINT_MS, GUESS_HINTS, GUESS_PICK_MS, GUESS_RESULT_MS, LOBBY_TTL_MS, OFFLINE_DONE_WAIT_MS, REMATCH_MS, REVEAL_KEEP_MS,
} from '../shared/config.js';

const T0 = 1_000_000;
const CODE = 'ABCDEFGH';
const makeWords = (n) => Array.from({ length: n }, (_, i) => {
  const c = String.fromCharCode(97 + i).repeat(9);
  return { id: `w-${c}`, topic: 'animal', vi: `từ ${c}`, en: `word ${c}`, also: [`also ${c}`] };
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
    // Quét mọi message đã gửi cho từng người: khi lượt chưa hết, chỉ người vẽ và người đã đúng được thấy từ và câu aside;
    // gợi ý không đến sớm, không đổi chữ đã hiện, không quá nửa số chữ.
    // guess.feed là những gì người đó đã nhận, chỉ thêm ở cuối những câu gửi lúc họ vắng.
    secrecy() {
      let secret = []; // từ đang giấu
      let since; // lúc bắt đầu draw
      const [own, got, shown] = [new Map(), new Map(), new Map()];
      const solved = new Set();
      const ended = new Set();
      const wordOf = new Map(w.log.filter((e) => e.msg.word).map((e) => [e.msg.round, e.msg.word]));
      for (const { id, msg, at } of w.log) {
        if (msg.t === 'matched') got.set(id, []);
        if (msg.t === 'guess.state') {
          own.set(id, msg.seat);
          if (msg.phase === 'pick' && msg.choices) secret = msg.choices.map(core);
          if (msg.phase === 'pick') solved.delete(id);
          if (msg.phase === 'draw') since = msg.startsAt;
          else shown.delete(id);
          if (msg.phase === 'result' || msg.phase === 'over') { secret = []; ended.add(msg.round); }
        }
        const { hint } = msg;
        if (hint) {
          assert.ok(at >= since + hint.step * GUESS_HINT_MS, 'gợi ý đến sớm');
          for (const lang of ['vi', 'en']) {
            const letters = wordOf.get(msg.round)[lang].match(/\p{L}/gu);
            assert.ok(hint[lang].length <= letters.length / 2, 'quá nửa số chữ');
            assert.equal(new Set(hint[lang].map(([i]) => i)).size, hint[lang].length);
            assert.ok(hint[lang].every(([i, c]) => letters[i] === c));
            assert.deepEqual(hint[lang].slice(0, shown.get(id)?.[lang].length ?? 0), shown.get(id)?.[lang] ?? []);
          }
          shown.set(id, hint);
        }
        const items = msg.t === 'guess.feed' ? msg.items : msg.t === 'guess.said' ? [msg].map(({ t, ...item }) => item) : null;
        if (msg.t === 'guess.said') {
          got.set(id, [...(got.get(id) ?? []), ...items]);
          if (msg.seat === own.get(id) && msg.result === 'right') solved.add(id);
        }
        if (msg.t === 'guess.feed') {
          if (items.length < FEED_KEEP) assert.deepEqual(items.slice(0, got.get(id)?.length ?? 0), got.get(id) ?? []);
          got.set(id, items);
        }
        if (solved.has(id) || w.seatDrew(msg.round) === own.get(id)) continue;
        // Lượt không bao giờ có từ thì không có gì để lộ.
        const live = items?.filter((m) => !ended.has(m.round) && wordOf.has(m.round) && m.seat !== own.get(id));
        assert.ok(!live?.some((m) => m.aside), 'aside cho người chưa biết');
        for (const s of secret) assert.ok(!JSON.stringify(live ?? msg).includes(s), `lộ ${s} cho ${id}: ${JSON.stringify(msg)}`);
      }
    },
    seatDrew: (round) => w.log.find((e) => e.msg.round === round && e.msg.t === 'guess.state')?.msg.drawer,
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
      w.log.push({ id, msg: structuredClone(msg), at: time });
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
  const turns = n <= 3 ? 2 * n : n;
  test(`${n} người: ${turns} lượt, vòng hai giữ thứ tự, đúng mốc giờ, rồi xếp hạng và hết hạn`, () => {
    const w = picking(n, { code: CODE });
    assert.equal(w.room.state, 'guessing');
    const drawers = [];
    const rounds = new Set();
    const seats = w.ids.map((id) => w.last(id).seat);
    assert.deepEqual([...seats].sort(), [...Array(n).keys()]);
    for (let turn = 1; turn <= turns; turn++) {
      const s = w.state;
      assert.deepEqual([s.phase, s.turn, s.turns, s.startsAt, s.endsAt], ['pick', turn, turns, w.time, w.time + GUESS_PICK_MS]);
      drawers.push(w.drawer);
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
    assert.deepEqual([new Set(drawers).size, rounds.size, w.phase, w.state.drawer], [n, turns, 'over', null]);
    drawers.forEach((id, i) => assert.equal(id, drawers[i % n]));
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
  for (const p of w.state.players) assert.ok(p.score >= 0 && p.score <= 6 * 100);
  w.secrecy();
});

test('không ai đúng: người vẽ 0 điểm', () => {
  const w = drawing(2);
  w.advance(GUESS_DRAW_MS);
  assert.ok(w.state.players.every((p) => p.score === 0 && p.gained === 0));
});

// --- Câu đoán ---

for (const code of [undefined, CODE]) {
  test(`khung chat ở draw, phòng ${code ? 'riêng' : 'người lạ'}: ai thấy chữ nào`, () => {
    const w = drawing(5, { code });
    const [a, b, c] = w.guessers;
    const d = w.drawer;
    const { word } = w;
    const { round } = w.state;
    const x = core(word);
    // Trả { id: phần nhận được } sau khi p nói.
    const hear = (p, text) => {
      const n = w.log.length;
      w.guess(p, text);
      const heard = {};
      for (const { id, msg } of w.log.slice(n)) {
        if (msg.t !== 'guess.said') continue;
        const { t, ...rest } = msg;
        assert.deepEqual([rest.round, rest.seat, heard[id]], [round, w.last(p).seat, undefined]);
        delete rest.round;
        delete rest.seat;
        heard[id] = rest;
      }
      return heard;
    };
    const expect = (see, rest, hidden) => Object.fromEntries(w.ids.flatMap((id) => (see.includes(id) ? [[id, rest]] : hidden ? [[id, hidden]] : [])));

    assert.deepEqual(hear(a, '  sai rồi  '), expect(w.ids, { result: 'wrong', text: 'sai rồi' }));
    for (const text of [`word ${x.slice(0, -1)}z`, `chắc ${word.en} hả`, `là ${[...word.en].join(' ')} hả`, `W.O.R.D-${x.split('').join('.')}`, `word${x}s`]) {
      assert.deepEqual(hear(a, text), expect([a, d], { result: 'close', text }, { result: 'close' }), text);
    }
    const right = `also ${x}`.toUpperCase();
    assert.deepEqual(hear(b, right), expect([b], { result: 'right', text: right }, { result: 'right' }));
    assert.equal(w.playerOf(b).score, 100);

    const near = `chắc ${word.vi}`;
    assert.deepEqual(hear(a, near), expect([a, b, d], { result: 'close', text: near }, { result: 'close' }));
    for (const p of [b, d]) assert.deepEqual(hear(p, word.vi), expect([b, d], { result: 'chat', text: word.vi, aside: true }));
    w.solve(c); // đúng sau: không nhận bù câu aside cũ
    w.room.detach(c);
    w.room.attach(c);
    assert.ok(w.last(c, 'guess.feed').items.every((m) => !m.aside && (m.result !== 'close' || !m.text)));
    assert.deepEqual(Object.keys(hear(d, 'hay')).length, 3);
    w.room.detach(a);
    w.room.attach(a);
    assert.deepEqual(w.last(a, 'guess.feed').items.map((m) => m.result), ['wrong', ...Array(5).fill('close'), 'right', 'close', 'right']);
    // Hết lượt: ai chưa thấy câu aside nào thì nhận câu đó, sau `guess.state`, đúng thứ tự; người biết không nhận lại.
    const n = w.log.length;
    w.advance(GUESS_DRAW_MS);
    const late = (id) => w.log.slice(n).filter((e) => e.id === id && (e.msg.phase || e.msg.t === 'guess.said')).map((e) => e.msg.text ?? e.msg.phase);
    const e = w.guessers.find((id) => ![a, b, c].includes(id));
    for (const id of [a, e]) assert.deepEqual(late(id), ['result', word.vi, word.vi, 'hay']);
    assert.deepEqual([late(b), late(c), late(d)], [['result'], ['result', word.vi, word.vi], ['result']]);
    assert.ok(w.got(a, 'guess.said').slice(-3).every((m) => m.aside && m.round === round));
    w.secrecy();
  });
}

test('chat ở pick, result, over: cả phòng thấy; câu của người vẽ ở pick giữ lại đến hết lượt', () => {
  const w = picking(3);
  const [a] = w.guessers;
  const d = w.drawer;
  const everyone = (id, text) => {
    w.guess(id, text);
    for (const q of w.here) {
      const { result, seat, text: seen, aside } = w.last(q, 'guess.said');
      assert.deepEqual([result, seat, seen, aside], ['chat', w.last(id).seat, text, undefined]);
    }
  };
  everyone(a, 'nhanh lên');
  const { choices } = w.last(d);
  const hints = [choices[2].vi, 'nó kêu meo meo'];
  for (const text of hints) {
    const n = w.log.length;
    w.guess(d, text);
    assert.deepEqual(w.log.slice(n).map((e) => [e.id, e.msg.result, e.msg.aside]), [[d, 'chat', true]], text);
  }
  w.pick();
  w.advance(GUESS_DRAW_MS);
  for (const id of w.guessers) assert.deepEqual(w.got(id, 'guess.said').slice(-2).map((m) => [m.text, m.aside]), hints.map((text) => [text, true]));
  const old = w.word.vi;
  everyone(a, `thì ra là ${old}`);
  everyone(d, old);
  w.toOver();
  everyone(a, 'chơi lại không');
  w.room.detach(a);
  w.room.attach(a);
  assert.deepEqual(w.got(a).slice(-3).map((m) => m.t), ['guess.state', 'guess.feed', 'guess.players']);
  w.ids.forEach((id) => w.act(id, 'rematch'));
  const n = w.log.length;
  w.guess(a, 'đang đếm ngược');
  assert.equal(w.log.length, n);
  w.advance(COUNTDOWN_MS);
  w.room.detach(a);
  w.room.attach(a);
  assert.deepEqual(w.last(a, 'guess.feed').items, []); // trận mới
  w.secrecy();
});

test('cảm xúc: mọi pha, mọi người; lịch sử có trần và gồm cả lúc vắng mặt', () => {
  const w = picking(3);
  const [a, b] = w.guessers;
  const react = (id) => {
    w.act(id, 'guess.react', { i: 2 });
    for (const q of w.here) assert.deepEqual(w.last(q, 'guess.said'), { t: 'guess.said', round: w.state.round, seat: w.last(id).seat, result: 'react', i: 2 });
  };
  react(w.drawer);
  w.pick();
  react(a);
  w.solve(a);
  react(a);
  w.room.detach(b);
  w.act(a, 'guess.react', { i: 0 }); // b nhận khi quay lại
  w.room.attach(b);
  assert.deepEqual([w.last(b, 'guess.feed').items.length, w.last(b, 'guess.feed').items[4].i], [5, 0]);
  for (let i = 0; i < 60; i++) w.guess(b, `câu ${i}`);
  w.room.detach(b);
  w.room.attach(b);
  assert.deepEqual([w.last(b, 'guess.feed').items.length, w.last(b, 'guess.feed').items[39].text], [FEED_KEEP, 'câu 59']);
  w.toOver();
  react(b);
  w.secrecy();
});

test('liên kết, email, dãy số dài: báo not_allowed và không ai nhận, ở mọi pha', () => {
  const w = picking(3);
  const [a] = w.guessers;
  const refused = (id) => {
    const n = w.log.length;
    w.guess(id, 'gọi 0912 345 678');
    assert.deepEqual(w.log.slice(n).map((e) => [e.id, e.msg]), [[id, { t: 'error', code: 'not_allowed' }]]);
  };
  refused(w.drawer);
  w.pick();
  refused(a);
  refused(w.drawer);
  w.toOver();
  refused(a);

  for (const s of ['http://a', 'xem HTTPS://x.y/z', 'www.abc', 'vào facebook.com nhé', 'abc.com.vn', 't.me/abc', 'discord.gg/x', 'a.b@gmail.com', 'an@nha',
    '12345678', '0912.345.678', '0912-345-678', '0 9 1 2 3 4 5 6', '(091) 234-5678', '０９１２３４５６７８', '0912\u200b345\u200b678', 'ｗｗｗ.a.b']) assert.ok(isForbidden(s), s);
  for (const s of ['con mèo', 'm.è.o', 'đẹp.vẽ nhanh', 'hay quá...còn nữa', '1234567', '10 điểm, 20 điểm', 'hay@', '3.5', 'có/không', 'vncom', 'awww. xinh']) assert.ok(!isForbidden(s), s);
  const start = performance.now();
  for (const s of ['1'.repeat(7), '1 . ', 'a.', 'a@ ', 'www', '1-', 'a.aa:1']) isForbidden(s.repeat(20_000));
  assert.ok(performance.now() - start < 1_000);
});

test('chứa đáp án: trọn từ, kể cả khi tách hay viết liền; câu thường không bị nhầm', () => {
  const words = JSON.parse(readFileSync(new URL('../data/words.json', import.meta.url)));
  const find = (id) => words.find((x) => x.id === id);
  const cat = find('cat');
  for (const s of ['là con mèo hả', 'm è o', 'M.È.O!', 'mè-o à', 'me o', 'conmeo', 'CON MEO nè', 'mèo'.normalize('NFD'), 'chắc mèooo', 'c_a_t', 'cats?', 'mèo2',
    'm\u200bèo', 'ｃａｔ', 'con mẻo hả']) assert.ok(hasAnswer(s, cat), s);
  for (const s of ['mẹ ơi', 'category', 'ca tối', 'con gì', 'meow', '', '...']) assert.ok(!hasAnswer(s, cat), s);
  assert.ok(hasAnswer('có phải ilovehorses không', find('horse')) && hasAnswer('là hoasen à', find('lotus')));
  const plain = [
    'bạn vẽ gì vậy', 'đẹp quá', 'cái này là cái gì', 'là con gì đó', 'có phải đồ ăn không', 'không biết luôn', 'khó quá đi mất', 'chịu thua rồi',
    'để mình nghĩ đã', 'hay quá bạn ơi', 'còn bao nhiêu giây nữa', 'ai đoán ra chưa', 'sao mà khó thế', 'mình không hiểu lắm', 'đợi tí nhé',
    'nó màu gì thế', 'vẽ thêm chân đi', 'ơ thế à', 'mẹ ơi khó thế', 'nhanh lên hết giờ rồi', 'nice drawing', 'what is this', 'is it an animal',
  ];
  for (const s of plain) for (const x of words) assert.ok(!hasAnswer(s, x), `${s} / ${x.vi}`);
  for (const x of words) {
    for (const s of [x.vi, x.en, ...(x.also ?? [])]) {
      assert.ok(hasAnswer(`là ${s} hả`, x) && hasAnswer(`là ${[...s].join(' ')} hả`, x) && hasAnswer(`là ${s.replaceAll(' ', '')} hả`, x), s);
    }
  }
});

test('câu đoán và nét đến muộn, sai pha, sai người đều bị bỏ', () => {
  const w = picking(3);
  const [a] = w.guessers;
  const first = w.drawer;
  w.act(a, 'guess.pick', { i: 0 }); // không phải người vẽ
  assert.equal(w.phase, 'pick');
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
  quiet(() => w.set(first, 0, stroke(1)));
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
      if (how === 'rời') w.say(d, 'room.leave');
      else w.room.detach(d);
      const now = w.last(a);
      assert.equal(w.log.findLast((e) => e.id === a && e.msg.players).msg.players[seat].status, how === 'rời' ? 'left' : 'offline');
      const running = phase === 'pick' || phase === 'draw';
      if (running && how === 'rời') {
        assert.deepEqual([now.phase, now.turn], phase === 'pick' ? ['pick', 2] : ['result', 1]); // chưa có từ thì bỏ qua result
      } else if (running) {
        assert.equal(now.phase, phase);
        w.advance(OFFLINE_DONE_WAIT_MS - 1);
        assert.notEqual(w.last(a).phase, 'result');
        w.advance(1);
        assert.equal(w.last(a).phase, 'result');
      } else assert.deepEqual(now, before);
      if (phase !== 'over') {
        w.advance(GUESS_RESULT_MS);
        assert.deepEqual([w.last(a).phase, w.last(a).turn, w.last(a).turns], ['pick', 2, how === 'rời' ? 5 : 6]);
      }
      for (let i = 0; i < 600 && w.last(a).phase !== 'over'; i++) w.advance(1_000);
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

for (const phase of ['pick', 'draw']) {
  test(`không còn người đoán nào kết nối ở ${phase}: đợi 10 giây từ lúc người cuối rớt; có người quay lại thì thôi`, () => {
    const w = picking(3);
    if (phase === 'draw') w.pick();
    const d = w.drawer;
    const [a, b] = w.guessers;
    const now = () => w.last(d).phase;
    if (phase === 'draw') w.solve(a); // đã đúng cũng không làm hết lượt khi không còn ai
    w.room.detach(a);
    w.advance(3_000);
    w.room.detach(b);
    w.advance(2_000);
    w.room.attach(b);
    if (phase === 'pick') w.pick();
    w.advance(OFFLINE_DONE_WAIT_MS);
    assert.equal(now(), 'draw');
    w.room.detach(b);
    w.advance(OFFLINE_DONE_WAIT_MS - 1);
    assert.equal(now(), 'draw');
    w.advance(1);
    assert.equal(now(), 'result');
    w.say(d, 'room.leave');
    w.advance(REVEAL_KEEP_MS * 2);
    w.gone();
  });
}

test('người đoán cuối cùng rời, người còn lại đang mất mạng: đợi 10 giây từ lúc rời', () => {
  const w = picking(4);
  const first = w.drawer;
  w.say(first, 'room.leave'); // người vẽ đã rời vẫn nằm trong danh sách người đoán của lượt sau
  w.advance(GUESS_RESULT_MS);
  w.pick();
  const d = w.drawer;
  const [a, b] = w.guessers;
  w.room.detach(a);
  w.advance(15_000);
  w.say(b, 'room.leave');
  w.advance(OFFLINE_DONE_WAIT_MS - 1);
  assert.equal(w.last(d).phase, 'draw');
  w.advance(1);
  assert.equal(w.last(d).phase, 'result');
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
  assert.deepEqual([w.last(d, 'rematch').votes, w.last(d, 'idle'), w.room.state], [0, undefined, 'guessing']);
  w.say(d, 'room.leave');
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
  assert.deepEqual(w.last(host, 'lobby'), { t: 'lobby', mode: 'guess', code: CODE, count: 7, isHost: true, expiresAt: T0 + LOBBY_TTL_MS, names: Array(7).fill(null) });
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

test('chơi lại ở phòng người lạ với 2 đến 8 phiếu: seat, điểm và lượt làm lại từ đầu', () => {
  for (let n = 2; n <= 8; n++) {
    const w = picking(8);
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
    assert.deepEqual([w.phase, w.state.turn, w.state.turns, w.state.players.length], ['pick', 1, n <= 3 ? 2 * n : n, n]);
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

// --- Vào giữa trận ---

const newcomer = (w, name) => {
  const id = w.store.createPlayer(T0).playerId;
  const ok = w.room.join(id, name);
  if (ok) w.ids.push(id);
  return ok && id;
};

test('phòng riêng nhận người mới ở mọi pha; phòng người lạ và phòng đã đóng thì không', () => {
  for (const phase of ['pick', 'draw', 'result', 'over']) {
    const w = picking(4, { code: CODE });
    if (phase !== 'pick') w.pick();
    const { word } = w;
    if (phase === 'draw') { w.guess(w.drawer, word.vi); w.advance(3.5 * GUESS_HINT_MS); }
    while (w.phase !== phase) w.advance(1_000);
    const id = newcomer(w);
    const s = w.last(id);
    assert.deepEqual([s.phase, s.seat, s.players[4], s.code], [phase, 4, { seat: 4, score: 0, gained: 0, status: 'guessing' }, CODE]);
    assert.deepEqual(w.last(id, 'guess.feed').items, []);
    assert.equal(w.last(w.ids[0], 'guess.players').players.length, 5);
    if (phase === 'draw') {
      assert.deepEqual([s.word, s.mask, s.hint.step], [undefined, maskOf(word), 3]);
      w.guess(id, 'chào');
      assert.equal(w.last(w.ids[0], 'guess.said').text, 'chào');
      w.solve(id);
      assert.ok(w.playerOf(id).score >= 50);
    }
    if (phase !== 'over') { // vẽ sau cùng
      while (w.state.turn < 5) w.advance(1_000);
      assert.deepEqual([w.drawer, w.state.turns], [id, 5]);
      w.toOver();
    }
    w.secrecy();
    w.ids.forEach((x) => w.act(x, 'rematch'));
    const late = newcomer(w); // đang đếm ngược
    assert.equal(w.last(late, 'matched').count, 6);
    w.advance(COUNTDOWN_MS);
    assert.equal(w.state.players.length, 6);
    w.secrecy();
    w.ids.forEach((x) => w.say(x, 'room.leave'));
    assert.equal(newcomer(w), false);
  }
  const strangers = drawing(3);
  assert.equal(newcomer(strangers), false);
  strangers.toOver();
  assert.equal(newcomer(strangers), false);
});

test('trận có tối đa 8 ghế, tính cả người đã rời; người bị chặn không vào được', () => {
  const w = drawing(7, { code: CODE });
  const stranger = w.store.createPlayer(T0).playerId;
  w.store.blockPlayer(w.ids[1], stranger);
  assert.equal(w.room.join(stranger), false);
  const [a, b] = w.guessers;
  assert.ok(newcomer(w));
  w.say(a, 'room.leave');
  assert.equal(newcomer(w), false);
  w.store.blockPlayer(b, a);
  assert.equal(w.room.join(a), false);
});

test('người đã rời quay lại: đúng ghế, điểm, vẫn là người biết, có câu gửi lúc vắng; người chưa biết thì không thấy từ', () => {
  const w = drawing(4, { code: CODE });
  const [a, b, c] = w.guessers;
  const d = w.drawer;
  const { seat } = w.last(a);
  w.solve(a);
  for (const id of [a, b]) w.say(id, 'room.leave');
  const before = w.got(a).length;
  w.guess(d, `bí mật ${w.word.vi}`);
  w.guess(c, 'sai gì đó');
  assert.equal(w.got(a).length, before); // đã rời thì không nhận gì
  w.exits.length = 0; // w.here: họ lại ở trong phòng
  assert.ok(w.room.join(a) && w.room.join(b));
  assert.deepEqual([w.last(a).seat, w.playerOf(a).score, w.playerOf(a).status, w.playerOf(b).status], [seat, 100, 'solved', 'guessing']);
  const heard = (id) => w.last(id, 'guess.feed').items.map((m) => m.text).filter(Boolean);
  assert.deepEqual([heard(a), heard(b)], [[w.word.vi, `bí mật ${w.word.vi}`, 'sai gì đó'], ['sai gì đó']]);
  assert.equal(w.last(b).word, undefined);
  w.solve(a); // vẫn là người biết: chỉ là trò chuyện
  assert.equal(w.last(a, 'guess.said').aside, true);
  w.secrecy();
  w.advance(GUESS_DRAW_MS);
  assert.ok(w.got(b, 'guess.said').some((m) => m.aside));
  w.secrecy();
  while (w.phase !== 'over') w.advance(1_000);
  assert.equal(w.state.turns, 4);
});

test('mất kết nối: lịch sử khi quay lại có câu gửi lúc vắng, không có câu của người biết cho đến hết lượt', () => {
  const w = drawing(3);
  const [a, b] = w.guessers;
  w.room.detach(b);
  w.guess(a, 'câu lúc vắng');
  w.guess(a, `chắc ${w.word.vi}`);
  w.guess(w.drawer, `đáp án ${w.word.vi}`);
  w.room.attach(b);
  assert.deepEqual(w.last(b, 'guess.feed').items.map((m) => [m.result, m.text]), [['wrong', 'câu lúc vắng'], ['close', undefined]]);
  w.secrecy();
  w.room.detach(b);
  w.solve(a);
  assert.equal(w.last(a).phase, 'result');
  w.room.attach(b);
  assert.ok(w.last(b, 'guess.feed').items.at(-1).aside);
  w.secrecy();
});

// --- Hết người, chơi lại ---

test('hai người, người vẽ đóng tab: hết lượt rồi sang over, người kia không phải vẽ cho ai', () => {
  const w = drawing(2);
  const [other] = w.guessers;
  w.room.detach(w.drawer);
  w.advance(OFFLINE_DONE_WAIT_MS);
  assert.equal(w.last(other).phase, 'result');
  w.advance(GUESS_RESULT_MS);
  assert.deepEqual([w.last(other).phase, w.last(other).turn], ['over', 1]);
});

test('người vẽ rời ở pick: câu đã nói đến mọi người trước lượt sau, và các lựa chọn đó không ra lại ngay', () => {
  const w = picking(4);
  const d = w.drawer;
  const { choices } = w.last(d);
  w.guess(d, choices[1].vi);
  const [a] = w.guessers;
  const n = w.got(a).length;
  w.say(d, 'room.leave');
  const news = w.got(a).slice(n);
  assert.deepEqual(news.slice(0, 2).map((m) => m.text ?? m.phase), [choices[1].vi, 'pick']);
  assert.ok(news.every((m) => m.phase !== 'result'));
  assert.ok(w.last(w.drawer).choices.every((c) => !choices.some((x) => x.vi === c.vi)));
});

for (const code of [undefined, CODE]) {
  test(`phiếu chơi lại không đủ: chỉ xóa phiếu; đủ thì ${code ? 'mọi người đang kết nối' : 'chỉ người bỏ phiếu'} chơi tiếp`, () => {
    const w = picking(4, { code });
    w.toOver();
    const [a, b, c, d] = w.ids;
    w.act(a, 'rematch');
    w.advance(REMATCH_MS);
    assert.deepEqual([w.exits, w.last(a, 'rematch').votes, w.last(a, 'idle')], [[], 0, undefined]);
    w.room.detach(d);
    w.act(b, 'rematch');
    w.act(a, 'rematch');
    w.advance(REMATCH_MS);
    assert.equal(w.last(a, 'matched').count, code ? 3 : 2);
    assert.equal(w.last(c, 'idle')?.reason, code ? undefined : 'rematch_missed');
    w.advance(COUNTDOWN_MS);
    assert.equal(w.last(a).players.length, code ? 3 : 2);
  });
}

test('chặn được ở mọi pha, kể cả khi đang đếm ngược chơi lại', () => {
  for (const phase of ['pick', 'draw', 'result', 'over', 'starting']) {
    const w = picking(2);
    const [a, b] = w.ids;
    while (w.phase !== phase && phase !== 'starting') w.advance(1_000);
    if (phase === 'starting') {
      w.toOver();
      w.ids.forEach((id) => w.act(id, 'rematch'));
      assert.equal(w.room.state, 'starting');
    }
    w.act(a, 'guess.block', { seat: w.last(b).seat });
    assert.ok(w.store.isBlocked(a, b), phase);
  }
});

// --- Gợi ý, hai lượt, biệt danh ---

test('gợi ý: đúng mốc 10 giây, cho cả người vẽ; nối lại chỉ thấy các bước đã qua', () => {
  const w = drawing(3);
  const [a, b] = w.guessers;
  assert.deepEqual(w.last(a).hint, { step: 0, topic: null, vi: [], en: [] });
  for (let step = 1; step <= GUESS_HINTS; step++) {
    w.advance(GUESS_HINT_MS - 1);
    assert.equal(w.got(a, 'guess.hint').length, step - 1);
    w.room.detach(b);
    w.room.attach(b);
    assert.equal(w.last(b).hint.step, step - 1);
    w.advance(1);
    for (const id of w.ids) assert.equal(w.last(id, 'guess.hint').hint.step, step);
    const { hint } = w.last(a, 'guess.hint');
    // "từ aaaaaaaaa" 11 chữ, "word aaaaaaaaa" 13 chữ
    assert.deepEqual([hint.topic, hint.vi.length, hint.en.length], ['animal', ...[[0, 0], [1, 2], [3, 3], [4, 5], [5, 6]][step - 1]]);
  }
  w.advance(GUESS_HINT_MS);
  assert.equal(w.phase, 'result');
  assert.ok(!('hint' in w.state));
  w.advance(GUESS_RESULT_MS);
  w.pick();
  w.guessers.forEach((id) => w.solve(id)); // hết lượt sớm thì không còn gợi ý nào đến
  const n = w.got(a, 'guess.hint').length;
  w.advance(GUESS_RESULT_MS + GUESS_PICK_MS - 1);
  assert.equal(w.got(a, 'guess.hint').length, n);
  w.secrecy();
});

test('gợi ý trên words.json thật: không quá nửa đáp án nào, từ chỉ loại dùng sau cùng, chỉ thêm chứ không đổi', () => {
  const words = JSON.parse(readFileSync(new URL('../data/words.json', import.meta.url)));
  const flat = (s) => normalize(s).replaceAll(' ', '');
  for (const word of words) {
    for (let k = 0; k < 5; k++) {
      const steps = hintsOf(word, Math.random);
      for (const lang of ['vi', 'en']) {
        const letters = word[lang].match(/[\p{L}\p{N}]/gu);
        steps.forEach((h, step) => {
          assert.ok(h[lang].length <= Math.round((Math.max(0, step - 1) / 4) * Math.floor(letters.length / 2)));
          assert.ok(h[lang].every(([i, c]) => letters[i] === c));
          if (step) assert.deepEqual(h[lang].slice(0, steps[step - 1][lang].length), steps[step - 1][lang]);
        });
        const shown = new Set(steps.at(-1)[lang].map(([i]) => i));
        for (const a of [word.vi, word.en, ...(word.also ?? [])].map(flat)) {
          const at = flat(word[lang]).indexOf(a);
          if (at < 0) continue;
          const count = [...a].filter((_, i) => shown.has(at + i)).length;
          assert.ok(count <= a.length / 2, `${word[lang]}: ${count} chữ của ${a}`);
        }
      }
    }
  }
  const cat = words.find((x) => x.id === 'cat');
  for (let k = 0; k < 20; k++) assert.ok(hintsOf(cat, Math.random)[2].vi[0][0] >= 3); // chữ đầu tiên nằm trong "mèo"
});

test('hai lượt: người vào sau vẽ sau mọi lượt đã xếp', () => {
  const w = picking(3, { code: CODE });
  const order = [];
  const id = newcomer(w);
  assert.equal(w.last(id).turns, 7);
  for (let turn = 1; turn <= 7; turn++) {
    order.push(w.state.drawer);
    while (w.phase !== 'over' && w.state.turn === turn) w.advance(1_000);
  }
  assert.deepEqual([order, w.phase], [[0, 1, 2, 0, 1, 2, 3], 'over']);
});

test('biệt danh: có ở sảnh và danh sách người chơi, giữ qua lần quay lại, đổi được; phòng người lạ không có', () => {
  const w = world(2, { code: CODE });
  const [a, b] = w.ids;
  w.room.join(b, 'Bình');
  assert.deepEqual([a, b].map((id) => w.last(id, 'lobby').names), [[null, 'Bình'], [null, 'Bình']]);
  w.room.join(a, 'An');
  assert.deepEqual(w.last(b, 'lobby').names, ['An', 'Bình']);
  w.say(a, 'room.start');
  w.advance(COUNTDOWN_MS);
  const c = newcomer(w, 'Bình'); // trùng tên thì được
  const nameOf = (id) => w.playerOf(id, a).name;
  assert.deepEqual([a, b, c].map(nameOf), ['An', 'Bình', 'Bình']);
  w.say(b, 'room.leave');
  w.exits.length = 0;
  w.room.join(b);
  assert.equal(nameOf(b), 'Bình');
  w.room.join(b, 'Bi');
  assert.equal(nameOf(b), 'Bi');
  assert.ok(picking(2).state.players.every((p) => !('name' in p)));
});
