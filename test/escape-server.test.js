// Phòng Thoát nạn theo docs/escape-mode.md: phần lớn dùng đồng hồ giả, vài bài cuối qua server và WebSocket thật.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createEscape } from '../server/escape.js';
import { startServer } from '../server/index.js';
import { openStore } from '../server/store.js';
import { OPEN_LIMITS, connect, makeRoot } from '../scripts/load.js';
import { CHALLENGES, limitAt, random, turnAt } from '../shared/escape.js';
import { isServerMessage } from '../shared/protocol.js';
import {
  COUNTDOWN_MS, ESCAPE_MAX_TURNS, ESCAPE_READY_MS, ESCAPE_RESULT_MS, FEED_KEEP, LATE_MS, LOBBY_TTL_MS, REMATCH_MS, REVEAL_KEEP_MS,
} from '../shared/config.js';

const T0 = 1_000_000;
const CODE = 'ABCDEFGH';
const OLD_ROUND = 'x'.repeat(22);

// Người chơi gọi theo số thứ tự i trong `ids`, không phải theo ghế.
function world(n, { code, names = [], seed = 1 } = {}) {
  let time = T0;
  let timerId = 0;
  const timers = new Map();
  const store = openStore(':memory:');
  const rand = random(seed);
  const drawn = []; // mọi số 32 bit phòng đã xin
  const w = {
    store, timers, rand, log: [], exits: [], errors: [], closed: 0,
    ids: Array.from({ length: n }, () => store.createPlayer(T0).playerId),
    get time() { return time; },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        timers.delete(next[0]);
        time = Math.max(time, next[1].at);
        next[1].fn();
      }
      time = end;
    },
    lag(ms) { time += ms; }, // giờ trôi mà timer chưa kịp chạy
    got: (i, t) => w.log.filter((e) => e.id === w.ids[i] && (!t || e.msg.t === t)).map((e) => e.msg),
    last: (i, t = 'escape.state') => w.got(i, t).at(-1),
    // Các message gửi ra trong lúc chạy fn: [[i, msg]]
    during(fn) {
      const from = w.log.length;
      fn();
      return w.log.slice(from).map((e) => [w.ids.indexOf(e.id), e.msg]);
    },
    say: (i, t, rest = {}) => w.room.message(w.ids[i], { t, ...rest }),
    act: (i, t, rest = {}) => w.say(i, t, { round: w.state.round, ...rest }),
    leave: (i) => w.say(i, 'room.leave'),
    detach: (i) => w.room.detach(w.ids[i]),
    attach: (i) => w.room.attach(w.ids[i]),
    get state() { return w.log.findLast((e) => e.msg.t === 'escape.state').msg; },
    get phase() { return w.state.phase; },
    get limit() { return limitAt(w.state.turn); },
    get min() { return CHALLENGES[w.state.challenge].minMs(w.limit); },
    to: (t) => w.advance(w.state.startsAt + t - time), // đến mốc t của lượt
    result: (i, win, ms = w.limit, rest = {}) => w.act(i, 'escape.result', { turn: w.state.turn, win, ms, ...rest }),
    p: (i) => w.log.findLast((e) => e.msg.players).msg.players[w.last(i).seat],
    all: (key) => w.ids.map((_, i) => w.p(i)[key]),
    // Một lượt đến pha result. Mỗi ký tự một người: W thắng, L thua, '.' không gửi gì.
    turn(plan) {
      assert.equal(w.phase, 'play');
      w.to(w.limit);
      [...plan].forEach((c, i) => { if (c !== '.') w.result(i, c === 'W'); });
      if (w.phase === 'play') w.to(w.limit + LATE_MS + 1);
      assert.equal(w.phase, 'result');
    },
    turns(...plans) { for (const plan of plans) { w.turn(plan); w.advance(ESCAPE_RESULT_MS); } },
    // Cả phòng cùng đề, cùng giờ; số của trận và của lượt sau chưa từng lọt ra trong chuỗi thô.
    audit() {
      const plays = new Map();
      const first = new Map(); // seed -> vị trí message đầu tiên có quyền chứa nó
      w.log.forEach(({ msg: m }, k) => {
        if (m.t !== 'escape.state' || m.phase !== 'play') return;
        const { round, turn, challenge, seed: s, startsAt, endsAt } = m;
        const key = `${round}/${turn}`;
        if (!plays.has(key)) { plays.set(key, { round, turn, challenge, s, startsAt, endsAt }); first.set(s, k); }
        assert.deepEqual({ round, turn, challenge, s, startsAt, endsAt }, plays.get(key));
      });
      assert.equal(first.size, plays.size, 'seed lặp');
      w.log.forEach(({ msg }, k) => {
        for (const v of JSON.stringify(msg).match(/\d{5,}/g) ?? []) {
          if (drawn.includes(+v) || first.has(+v)) assert.ok(first.get(+v) <= k, `lộ ${v}: ${JSON.stringify(msg)}`);
        }
      });
      for (const list of Object.values(Object.groupBy(plays.values(), (p) => p.round))) {
        // Số của trận là số sinh ra đúng thứ tự thử thách này; nó không được là seed của lượt nào.
        const keys = drawn.filter((v) => list.every((p) => turnAt(v, p.turn).challenge === p.challenge));
        assert.ok(keys.length, 'sai thứ tự túi');
        assert.ok(keys.some((v) => !first.has(v)), 'gửi seed của trận');
        assert.ok(list.every((p) => drawn.every((v) => Math.floor(turnAt(v, p.turn).seed) !== Math.floor(p.s))), 'gửi seed của turnAt');
      }
    },
    gone() {
      assert.deepEqual([w.closed, w.room.state, timers.size, w.errors], [1, 'closed', 0, []]);
      w.audit();
    },
  };
  w.room = createEscape({
    store,
    now: () => time,
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: time + ms }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    random: rand,
    randomBytes(k) {
      const bytes = Buffer.from(Array.from({ length: k }, () => Math.floor(rand() * 256)));
      if (k === 4) drawn.push(bytes.readUInt32LE());
      return bytes;
    },
    send(id, msg) {
      assert.ok(isServerMessage(msg), `message sai hợp đồng: ${JSON.stringify(msg)}`);
      w.log.push({ id, msg: structuredClone(msg), at: time });
    },
    onExit: (id, since) => w.exits.push([w.ids.indexOf(id), since]),
    onClose: () => w.closed++,
    onError: (e) => w.errors.push(e.message),
  }, code ? { players: [{ id: w.ids[0], name: names[0] }], code } : { players: w.ids.map((id) => ({ id, since: T0 - 1000 })) });
  if (code) w.ids.slice(1).forEach((id, i) => assert.equal(w.room.join(id, names[i + 1]), true));
  return w;
}
const playing = (n, opts) => {
  const w = world(n, opts);
  if (opts?.code && n < 4) w.say(0, 'room.start');
  w.advance(COUNTDOWN_MS);
  assert.equal(w.phase, 'play');
  return w;
};
const over = (n, opts) => { // người 0 thắng ở lượt 3
  const w = playing(n, opts);
  w.turns(...Array(3).fill('W'.padEnd(n, 'L')));
  assert.equal(w.phase, 'over');
  return w;
};

// --- Trọn trận, so với một bản tính riêng từ mục "Luật" ---

for (const n of [2, 3, 4]) {
  for (const code of [undefined, CODE]) {
    test(`${n} người, ${code ? 'phòng riêng' : 'người lạ'}: trọn trận rồi chơi lại, đúng điểm, mạng, mốc giờ`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const w = playing(n, { code, seed });
        const pickInt = (a, b) => a + Math.floor(w.rand() * (b - a + 1));
        const rounds = new Set();
        for (let match = 0; match < 2; match++) {
          rounds.add(w.state.round);
          assert.equal(w.room.state, 'escaping');
          assert.deepEqual(w.ids.map((_, i) => w.last(i).seat).sort(), [...Array(n).keys()]);
          const model = w.ids.map(() => ({ score: 0, gained: 0, lives: 3, out: null, streak: 0 }));
          for (let turn = 1; ; turn++) {
            const { startsAt, endsAt, isPrivate, code: sent } = w.state;
            const [L, min] = [w.limit, w.min];
            assert.deepEqual([w.state.turn, startsAt - w.time, endsAt - startsAt, isPrivate, sent], [turn, ESCAPE_READY_MS, limitAt(turn), Boolean(code), code ?? undefined]);
            model.forEach((p, i) => {
              p.gained = 0;
              assert.equal(w.p(i).status, p.out === null ? 'playing' : 'out');
            });
            const moves = model.flatMap((p, i) => {
              if (w.rand() < 0.1) return [];
              const win = w.rand() < 0.7;
              return [{ i, win, t: pickInt(win ? min : 0, L + LATE_MS), ms: pickInt(0, L) }];
            }).sort((a, b) => a.t - b.t);
            const lose = (p) => { p.lives--; p.streak = 0; if (!p.lives) p.out = turn; };
            const waiting = new Set(model.filter((p) => p.out === null));
            for (const { i, win, t, ms } of moves) {
              const p = model[i];
              if (!waiting.size) break;
              w.to(t);
              const sent = w.during(() => w.result(i, win, ms));
              if (!waiting.delete(p)) { assert.deepEqual(sent, []); continue; }
              if (win) {
                p.gained = 100 + Math.round((50 * (L - Math.max(ms, t - LATE_MS, min))) / L);
                p.score += p.gained;
                if (++p.streak % 10 === 0) p.lives = Math.min(3, p.lives + 1);
              } else lose(p);
              assert.equal(sent.filter(([, m]) => m.t === 'escape.players').length, n);
              assert.equal(w.phase, waiting.size ? 'play' : 'result');
            }
            if (waiting.size) {
              w.to(L + LATE_MS);
              assert.equal(w.phase, 'play');
              w.advance(1);
              waiting.forEach(lose);
            }
            const same = () => model.forEach(({ streak, ...p }, i) => {
              const { score, gained, lives, out } = w.p(i);
              assert.deepEqual({ score, gained, lives, out }, p);
            });
            same();
            assert.deepEqual([w.phase, w.state.startsAt, w.state.endsAt], ['result', w.time, w.time + ESCAPE_RESULT_MS]);
            w.advance(ESCAPE_RESULT_MS - 1);
            assert.equal(w.phase, 'result');
            w.advance(1);
            const ends = model.filter((p) => p.out === null).length < 2 || turn === ESCAPE_MAX_TURNS;
            assert.equal(w.phase, ends ? 'over' : 'play');
            if (ends) { same(); break; }
          }
          assert.deepEqual([w.state.startsAt, w.state.endsAt, w.room.state, w.room.finished], [w.time, w.time, 'escaping', true]);
          if (match) break;
          w.act(0, 'guess.say', { text: 'trận cũ' });
          w.ids.forEach((_, i) => w.act(i, 'rematch'));
          w.advance(COUNTDOWN_MS);
          assert.equal(w.phase, 'play');
          assert.deepEqual(w.during(() => w.attach(0)).find(([, m]) => m.t === 'guess.feed')[1].items, []);
        }
        assert.equal(rounds.size, 2);
        w.advance(REVEAL_KEEP_MS);
        assert.ok(w.ids.every((_, i) => w.last(i, 'idle').reason === 'expired'));
        w.gone();
      }
    });
  }
}

test('chơi lại thiếu người: ai không bỏ phiếu hoặc đã rời thì không còn ghế ở trận mới', () => {
  const w = over(4);
  w.leave(3);
  w.act(0, 'rematch');
  w.act(1, 'rematch');
  assert.deepEqual([w.last(0, 'rematch').votes, w.last(0, 'rematch').of], [2, 3]);
  w.advance(REMATCH_MS);
  assert.equal(w.last(2, 'idle').reason, 'rematch_missed');
  w.advance(COUNTDOWN_MS);
  assert.deepEqual(w.state.players.map(({ seat, score, lives, out }) => [seat, score, lives, out]), [[0, 0, 3, null], [1, 0, 3, null]]);
  w.leave(0);
  w.leave(1);
  w.gone();
});

// --- Kết quả ---

test('cả 16 thử thách: minMs sai một ms thì bỏ, ms khai nhỏ không được lợi, đúng mốc cuối vẫn nhận', () => {
  const w = playing(4);
  const seen = new Set();
  for (let turn = 1; turn <= 16; turn++) {
    const [L, min] = [w.limit, w.min];
    seen.add(w.state.challenge);
    const points = (used) => 100 + Math.round((50 * (L - used)) / L);
    for (const t of [-1, 0, min - 1]) {
      w.to(t);
      assert.deepEqual(w.during(() => w.result(0, true, min)), [], `thắng ở ${t}`);
    }
    w.to(min);
    w.result(0, true, 0);
    assert.equal(w.p(0).gained, points(min));
    w.to(L);
    w.result(1, true, 0);
    assert.equal(w.p(1).gained, points(Math.max(L - LATE_MS, min)));
    w.result(2, true, L);
    assert.equal(w.p(2).gained, 100);
    w.to(L + LATE_MS);
    assert.equal(w.phase, 'play');
    w.result(3, true, 0);
    assert.deepEqual([w.phase, w.p(3).gained, w.p(3).lives], ['result', 100, 3]);
    w.advance(ESCAPE_RESULT_MS);
  }
  assert.equal(seen.size, 16);
  w.audit();
});

test('thua không cần đợi minMs', () => {
  const w = playing(2);
  w.to(1);
  w.result(0, false, 1);
  assert.deepEqual([w.p(0).status, w.p(0).lives, w.p(0).gained], ['hit', 2, 0]);
});

// [tên, sửa message, thắng hay thua]; gửi lúc t = giờ của lượt 5 (5400 ms)
for (const [name, rest, win = true] of [
  ['sai lượt: lượt trước', { turn: 4 }], ['sai lượt: lượt sau', { turn: 6 }], ['sai round', { round: OLD_ROUND }],
  ['ms quá giờ, thắng', { ms: 5401 }], ['ms quá giờ, thua', { ms: 5401 }, false],
]) {
  test(`bỏ im lặng, lượt chạy tiếp: ${name}`, () => {
    const w = playing(3);
    w.turns('WWW', 'WWW', 'WWW', 'WWW');
    w.to(w.limit);
    assert.deepEqual(w.during(() => w.result(0, win, 5400, rest)), []);
    w.turns('WWW');
    assert.deepEqual([w.state.turn, w.all('lives')], [6, [3, 3, 3]]);
  });
}

test('kết quả thứ hai trong lượt bị bỏ, dù giống hay khác kết quả đầu', () => {
  const w = playing(3);
  w.to(w.limit);
  w.result(0, true);
  w.result(1, false);
  const before = w.p(0).score;
  assert.deepEqual(w.during(() => { w.result(0, true); w.result(0, false); w.result(1, true); w.result(1, false); }), []);
  w.result(2, true);
  assert.deepEqual([w.phase, w.p(0).score, w.all('lives'), w.all('status')], ['result', before, [3, 2, 3], ['safe', 'hit', 'safe']]);
});

test('quá muộn: sau mốc cuối một ms là thua, kể cả khi timer hết lượt chạy trễ', () => {
  const w = playing(2);
  w.to(w.limit);
  w.result(0, true);
  w.advance(LATE_MS);
  w.lag(1);
  assert.deepEqual(w.during(() => w.result(1, true)), []);
  w.advance(0);
  assert.deepEqual([w.phase, w.all('status')], ['result', ['safe', 'hit']]);
  w.advance(ESCAPE_RESULT_MS);
  w.to(w.limit + LATE_MS + 1);
  assert.deepEqual([w.phase, w.all('lives')], ['result', [2, 1]]);
});

test('kết quả ở result, ở over và của người bị loại đều bị bỏ', () => {
  const w = playing(3);
  w.turn('WWL');
  assert.deepEqual(w.during(() => { w.result(2, true); w.result(0, false); }), []);
  w.advance(ESCAPE_RESULT_MS);
  w.turns('WWL', 'WWL');
  assert.deepEqual([w.state.turn, w.p(2).out, w.p(2).status, w.p(2).lives], [4, 3, 'out', 0]);
  w.to(w.limit);
  assert.deepEqual(w.during(() => { w.result(2, true); w.result(2, false); }), []);
  w.turns('WL.', 'WL.', 'WL.');
  assert.equal(w.phase, 'over');
  assert.deepEqual(w.during(() => w.ids.forEach((_, i) => w.result(i, true))), []);
  assert.deepEqual(w.all('out'), [null, 6, 3]);
});

// --- Mạng và kết thúc ---

const x = (c, k) => c.repeat(k);
for (const [plays, lives] of [
  [`LL${x('W', 32)}L`, `21${x('1', 9)}${x('2', 10)}${x('3', 13)}2`], // thắng 10, 20 liền thì thêm mạng, 30 thì đã đủ 3
  [`L${x('W', 9)}L${x('W', 10)}`, `${x('2', 10)}${x('1', 10)}2`], // 9 lần thì chưa; thua thì đếm lại
  [`${x('W', 12)}L`, `${x('3', 12)}2`],
]) {
  test(`mạng theo chuỗi ${plays}`, () => {
    const w = playing(2);
    [...plays].forEach((c, k) => {
      w.turn(`W${c}`);
      assert.equal(w.p(1).lives, Number(lives[k]), `lượt ${k + 1}`);
      w.advance(ESCAPE_RESULT_MS);
    });
  });
}

test('dừng sau 60 lượt khi vẫn còn hai người', () => {
  const w = playing(2);
  w.turns(...Array(ESCAPE_MAX_TURNS - 1).fill('WW'));
  assert.deepEqual([w.phase, w.state.turn], ['play', 60]);
  w.turns('WW');
  assert.deepEqual([w.phase, w.state.turn, w.all('out'), w.all('score')], ['over', 60, [null, null], [6000, 6000]]);
  w.audit();
});

test('bị loại cùng lượt; bị loại giữa lượt thì lượt vẫn chạy cho xong', () => {
  const w = playing(3);
  w.turns('LLL', 'LLL');
  w.to(w.limit);
  w.result(0, false);
  w.result(1, false);
  assert.deepEqual([w.phase, w.all('status')], ['play', ['out', 'out', 'playing']]);
  w.result(2, false);
  assert.equal(w.phase, 'result');
  w.advance(ESCAPE_RESULT_MS);
  assert.deepEqual([w.phase, w.all('out')], ['over', [3, 3, 3]]);
});

// --- Mất kết nối ---

test('vắng cả trận: mỗi lượt đợi đến mốc cuối, bị loại sau lượt 3, rồi không ai phải đợi nữa', () => {
  const w = playing(3);
  w.detach(2);
  for (const lives of [2, 1, 0]) {
    w.to(w.limit);
    w.result(0, true);
    w.result(1, true);
    assert.deepEqual([w.phase, w.p(2).status], ['play', 'offline']);
    w.advance(LATE_MS + 1);
    assert.deepEqual([w.phase, w.p(2).lives, w.p(2).status], ['result', lives, lives ? 'offline' : 'out']);
    w.advance(ESCAPE_RESULT_MS);
  }
  w.to(w.limit);
  w.result(0, true);
  w.result(1, true);
  assert.deepEqual([w.phase, w.p(2).out], ['result', 3]);
});

test('nối lại ở mọi pha: escape.state rồi guess.feed; chưa có kết quả thì chơi tiếp, có rồi thì thôi', () => {
  const w = playing(3);
  const back = (i) => {
    w.detach(i);
    assert.equal(w.p(i).status, 'offline');
    const mine = w.during(() => w.attach(i)).filter(([k]) => k === i).map(([, m]) => m);
    assert.deepEqual(mine.slice(0, 2).map((m) => m.t), ['escape.state', 'guess.feed']);
    assert.deepEqual(mine[1].items.map((m) => m.text), ['chào']);
    return mine[0];
  };
  w.act(1, 'guess.say', { text: 'chào' });
  const { seed, challenge, startsAt } = w.state;
  w.to(500);
  const s = back(0);
  assert.deepEqual([s.phase, s.seed, s.challenge, s.startsAt, s.players[s.seat].status], ['play', seed, challenge, startsAt, 'playing']);
  w.to(w.limit);
  w.result(0, true);
  const { score } = w.p(0);
  const s2 = back(0);
  assert.deepEqual([s2.phase, s2.players[s2.seat].status, s2.players[s2.seat].score], ['play', 'safe', score]);
  assert.deepEqual(w.during(() => w.result(0, true)), []);
  w.result(1, false);
  w.result(2, false);
  assert.equal(back(1).phase, 'result');
  w.advance(ESCAPE_RESULT_MS);
  w.turns('WLL', 'WLL');
  w.act(2, 'rematch');
  const from = w.got(0).length;
  assert.equal(back(0).phase, 'over');
  assert.ok(w.got(0).slice(from).some((m) => m.t === 'rematch' && m.votes === 1));
  // Tab mới thay tab cũ: attach mà không có detach.
  assert.deepEqual(w.during(() => w.attach(1)).map(([i, m]) => [i, m.t]), [[1, 'escape.state'], [1, 'guess.feed'], [1, 'rematch']]);
  w.audit();
});

test('mọi người cùng mất kết nối: trận vẫn hết sau 3 lượt, phòng vẫn hết hạn', () => {
  const w = playing(3);
  w.ids.forEach((_, i) => w.detach(i));
  assert.deepEqual(w.during(() => w.advance(3 * (ESCAPE_READY_MS + 6000 + LATE_MS + 1 + ESCAPE_RESULT_MS))), []);
  w.attach(1);
  assert.deepEqual([w.phase, w.state.turn], ['over', 3]);
  assert.ok(w.state.players.every((p) => p.out === 3 && p.lives === 0));
  w.advance(REVEAL_KEEP_MS);
  w.gone();
});

// --- Rời phòng ---

test('rời ở sảnh và lúc đếm ngược', () => {
  const w = world(3, { code: CODE });
  w.leave(0);
  assert.deepEqual([w.last(1, 'lobby').isHost, w.last(2, 'lobby').isHost, w.last(1, 'lobby').count], [true, false, 2]);
  w.say(1, 'room.start');
  w.leave(1);
  assert.equal(w.room.state, 'lobby'); // phòng riêng còn một người thì về sảnh
  assert.ok(w.last(2, 'lobby').isHost);
  w.advance(LOBBY_TTL_MS);
  assert.equal(w.last(2, 'idle').reason, 'expired');
  w.gone();

  const s = world(3);
  s.leave(2);
  assert.equal(s.last(0, 'matched').count, 2);
  s.leave(1);
  assert.deepEqual(s.exits, [[2, undefined], [1, undefined], [0, T0 - 1000]]); // về hàng đợi với mốc chờ cũ
  s.gone();
});

// [lúc rời, chuẩn bị, out mong đợi, pha ngay sau đó]; người rời là 2, phòng 3 người, đang ở lượt 2
for (const [name, before, out, phase] of [
  ['play, chưa có kết quả', () => {}, 1, 'play'],
  ['play, đã thoát', (w) => { w.to(w.limit); w.result(2, true); }, 1, 'play'],
  ['play, là người cuối cùng còn thiếu kết quả', (w) => { w.to(w.limit); w.result(0, true); w.result(1, true); }, 1, 'result'],
  ['result', (w) => w.turn('WWW'), 2, 'result'],
]) {
  test(`rời trong ${name}: out = ${out}`, () => {
    const w = playing(3);
    w.turns('WWW');
    before(w);
    w.leave(2);
    assert.deepEqual([w.last(2, 'idle').reason, w.p(2).status, w.p(2).out, w.phase], ['cancelled', 'left', out, phase]);
    assert.ok(w.during(() => w.result(2, true)).length === 0);
    if (w.phase === 'play') w.turn(w.p(0).status === 'playing' ? 'WW' : '');
    w.advance(ESCAPE_RESULT_MS);
    assert.deepEqual([w.phase, w.state.turn, w.p(2).out, w.state.players.length], ['play', 3, out, 3]);
    w.leave(0);
    assert.deepEqual([w.phase, w.p(0).out, w.p(1).out], ['over', 2, null]); // còn một người: hết ngay
    w.leave(1);
    w.gone();
  });
}

test('rời ở lượt đầu là out = 0; phòng 2 người thì hết ngay cả trong play và result', () => {
  for (const [plan, out] of [[null, 0], ['WL', 1]]) {
    const w = playing(2);
    if (plan) w.turn(plan);
    w.leave(0);
    assert.deepEqual([w.phase, w.p(0).out, w.p(1).out, w.p(0).status], ['over', out, null, 'left']);
    // Trận hết khi người ở lại chưa có kết quả: báo tiếp cũng không đổi gì.
    assert.deepEqual(w.during(() => { w.result(1, true); w.result(1, false); }), []);
    w.advance(REVEAL_KEEP_MS);
    w.gone();
  }
});

test('người đã bị loại rời: out giữ nguyên, trận chạy tiếp', () => {
  const w = playing(3);
  w.turns('WWL', 'WWL');
  w.to(w.limit);
  w.result(2, false);
  w.leave(2); // vừa bị loại, lượt chưa xong
  assert.deepEqual([w.phase, w.p(2).out, w.p(2).status], ['play', 3, 'left']);
  w.turns('WW');
  assert.deepEqual([w.phase, w.state.turn, w.p(2).out], ['play', 4, 3]);
});

for (const phase of ['play', 'result']) {
  test(`hai người còn sống lần lượt rời trong ${phase}, chỉ còn người bị loại ở lại: trận kết thúc`, () => {
    const w = playing(4);
    w.turns('WWLL', 'WWLL', 'WWLL');
    if (phase === 'result') w.turn('WW');
    w.leave(0);
    assert.equal(w.phase, phase);
    w.leave(1);
    assert.equal(w.phase, 'result');
    w.advance(ESCAPE_RESULT_MS);
    const out = phase === 'play' ? 3 : 4;
    assert.deepEqual([w.phase, w.state.turn, w.all('out')], ['over', 4, [out, out, 3, 3]]);
    w.act(2, 'rematch');
    w.act(3, 'rematch');
    w.advance(COUNTDOWN_MS);
    assert.equal(w.phase, 'play');
    w.audit();
  });
}

test('rời ở over: chỉ đổi trạng thái', () => {
  const w = over(3);
  const before = w.all('score');
  w.leave(0);
  assert.deepEqual([w.phase, w.all('out'), w.all('score'), w.p(0).status], ['over', [null, 3, 3], before, 'left']);
  w.leave(1);
  w.leave(2);
  w.gone();
});

// --- Biệt danh ---

test('biệt danh: có ở phòng riêng, đổi tên bằng cách vào lại, giữ qua trận sau; người lạ thì không', () => {
  const w = world(3, { code: CODE, names: ['An', undefined, 'Bình'] });
  assert.deepEqual(w.last(1, 'lobby').names, ['An', null, 'Bình']);
  w.room.join(w.ids[1], 'Chi');
  assert.deepEqual(w.last(0, 'lobby').names, ['An', 'Chi', 'Bình']);
  w.say(0, 'room.start');
  w.advance(COUNTDOWN_MS);
  assert.deepEqual(w.all('name'), ['An', 'Chi', 'Bình']);
  assert.equal(w.room.join(w.ids[2], 'Dũng'), true);
  assert.equal(w.last(0, 'escape.players').players[w.last(2).seat].name, 'Dũng');
  w.turns('WLL', 'WLL', 'WLL');
  assert.deepEqual(w.all('name'), ['An', 'Chi', 'Dũng']);
  w.leave(1);
  assert.deepEqual(w.all('name'), ['An', 'Chi', 'Dũng']);

  const none = playing(2, { code: CODE });
  assert.ok(none.state.players.every((p) => !('name' in p)));
  const s = over(3);
  assert.ok(s.log.every(({ msg }) => !JSON.stringify(msg).includes('"name')));
});

test('phòng riêng đủ 4 người thì tự bắt đầu; đang chơi thì người ngoài không vào được', () => {
  const w = playing(4, { code: CODE });
  assert.equal(w.last(0, 'matched').count, 4);
  assert.equal(w.room.join(w.store.createPlayer(T0).playerId, 'E'), false);
  assert.equal(w.state.players.length, 4);
});

// --- Khung chat ---

test('chat và cảm xúc ở cả ba pha, qua lúc đổi lượt, từ người bị loại; giữ FEED_KEEP mục cuối', () => {
  const w = playing(3);
  const { round } = w.state;
  const expected = [];
  const post = (i, t, rest, item) => {
    const said = { round, seat: w.last(i).seat, ...item };
    expected.push(said);
    assert.deepEqual(w.during(() => w.say(i, t, { round, ...rest })), w.ids.map((_, k) => [k, { t: 'guess.said', ...said }]).sort((a, b) => a[0] - b[0]));
  };
  const text = (i, s) => post(i, 'guess.say', { text: s }, { result: 'chat', text: s.trim().normalize('NFC') });
  const react = (i, k) => post(i, 'guess.react', { i: k }, { result: 'react', i: k });
  text(0, '  chào cả nhà '.normalize('NFD')); // đang đọc lệnh
  w.turn('WLL');
  text(1, 'result');
  react(0, 3);
  w.advance(ESCAPE_RESULT_MS);
  react(2, 0); // cùng round dù đã sang lượt
  w.turns('WLL');
  w.turn('WL.');
  text(2, 'hết mạng rồi');
  w.advance(ESCAPE_RESULT_MS);
  assert.equal(w.phase, 'over');
  text(1, 'over');
  const feed = () => w.during(() => w.attach(0)).find(([, m]) => m.t === 'guess.feed')[1];
  assert.deepEqual(feed(), { t: 'guess.feed', round, items: expected });
  for (let k = 0; k < FEED_KEEP; k++) text(k % 3, `câu ${k}`);
  assert.equal(expected.length, FEED_KEEP + 6);
  assert.deepEqual(feed().items, expected.slice(-FEED_KEEP));
  // Đang đếm ngược chơi lại, hoặc round của trận trước: bỏ, không báo lỗi.
  w.ids.forEach((_, i) => w.act(i, 'rematch'));
  assert.equal(w.room.state, 'starting');
  assert.deepEqual(w.during(() => { w.say(0, 'guess.say', { round, text: 'a' }); w.say(0, 'guess.react', { round, i: 1 }); }), []);
  w.advance(COUNTDOWN_MS);
  assert.notEqual(w.state.round, round);
  assert.deepEqual(w.during(() => w.say(0, 'guess.say', { round, text: 'a' })), []);
  assert.deepEqual(feed().items, []);
});

test('liên kết, email, số điện thoại: chỉ người gửi nhận not_allowed, không vào feed', () => {
  const w = playing(2);
  for (const text of ['xem http://a.b', 'toi@example.org', '0912 345 678']) {
    assert.deepEqual(w.during(() => w.act(0, 'guess.say', { text })), [[0, { t: 'error', code: 'not_allowed' }]]);
  }
  assert.deepEqual(w.during(() => w.attach(1))[1][1].items, []);
});

test('guess.block: người đang ngồi và người đã rời; round cũ thì bỏ; đã chặn thì không chơi lại cùng nhau', () => {
  const w = playing(4);
  const seats = w.ids.map((_, i) => w.last(i).seat);
  const blocked = (a, b) => Boolean(w.store.isBlocked(w.ids[a], w.ids[b]));
  w.leave(3);
  w.say(0, 'guess.block', { round: OLD_ROUND, seat: seats[1] });
  assert.equal(blocked(0, 1), false);
  w.act(0, 'guess.block', { seat: seats[3] });
  assert.deepEqual([blocked(0, 3), blocked(0, 1), blocked(1, 3)], [true, false, false]);
  w.turns('WLL', 'WLL', 'WLL');
  w.act(1, 'guess.block', { seat: seats[2] });
  assert.equal(blocked(1, 2), true);
  w.ids.slice(0, 3).forEach((_, i) => w.act(i, 'rematch'));
  assert.equal(w.last(2, 'idle').reason, 'rematch_failed');
  w.advance(COUNTDOWN_MS);
  assert.equal(w.state.players.length, 2);
  assert.deepEqual(w.errors, []);
});

// --- Qua hub, socket thật ---

// Đồng hồ của server do bài test vặn tay, nên máy chậm đến đâu cũng không làm ai trễ giờ.
async function boot(t) {
  let time = Date.now();
  let timerId = 0;
  let pingId = 1000;
  const live = new Map();
  const clock = {
    now: () => time,
    setTimeout: (fn, ms) => { live.set(++timerId, { fn, at: time + ms }); return timerId; },
    clearTimeout: (id) => live.delete(id),
  };
  const advance = (ms) => {
    const end = time + ms;
    for (;;) {
      const next = [...live].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      live.delete(next[0]);
      time = next[1].at;
      next[1].fn();
    }
    time = end;
  };
  const files = makeRoot();
  const errors = [];
  const app = await startServer({
    port: 0, root: files.root, clock, log: (e) => errors.push(e),
    limits: { ...OPEN_LIMITS, guesses: { burst: 1e6, every: 1 } },
  });
  t.after(async () => { await app.close(); files.remove(); });
  const idleTimers = live.size;
  const all = [];
  const enter = async (opts) => { const c = await connect(app.port, opts); all.push(c); return c; };
  // Mọi thứ đã gửi đều đã đến nơi, cả hai chiều. Không dùng c.wait để khỏi nhảy qua message khác.
  const settled = () => Promise.all(all.filter((c) => c.ws.readyState === c.ws.OPEN).map(async (c) => {
    const id = ++pingId;
    c.send('ping', { id });
    while (c.ws.readyState === c.ws.OPEN && !c.log.some((m) => m.t === 'pong' && m.id === id)) await sleep(1);
  }));
  return {
    app, enter, clock, advance, settled,
    // Vặn đồng hồ từng nấc cho đến khi chờ được `promise`.
    async until(promise) {
      let done = false;
      const end = () => { done = true; };
      promise.then(end, end);
      for (;;) {
        await settled();
        await sleep(0);
        if (done) return promise;
        advance(500); // bằng nhịp ghép phòng, và ngắn hơn mọi mốc giờ khác
      }
    },
    many: (n) => Promise.all(Array.from({ length: n }, () => enter())),
    check() {
      assert.deepEqual(all.flatMap((c) => c.problems), []);
      assert.deepEqual(errors, []);
    },
    // Mọi người rời hết: hub về không, chỉ còn các timer có từ lúc khởi động.
    async empty(list) {
      list.forEach((c) => c.send('room.leave'));
      await Promise.all(list.map((c) => c.wait('idle')));
      assert.deepEqual(app.hub.stats(), { sockets: list.length, queue: 0, rooms: 0, members: 0, codes: 0 });
      assert.equal(live.size, idleTimers);
      this.check();
    },
  };
}
const state = (c) => c.last('escape.state');
const phase = (list, name) => Promise.all(list.map((c) => c.wait('escape.state', (m) => m.phase === name)));
const send = (c, t, rest = {}) => c.send(t, { round: state(c).round, ...rest });
const report = (c, win, ms) => send(c, 'escape.result', { turn: state(c).turn, win, ms });
// Người đầu thắng đúng lúc hết giờ, những người sau thua ngay, cho đến over.
async function playOut(w, [first, ...others]) {
  for (let turn = 1; turn <= 3; turn++) {
    const { startsAt, endsAt } = state(first);
    others.forEach((c) => report(c, false, 0));
    await w.settled();
    w.advance(endsAt - w.clock.now());
    report(first, true, endsAt - startsAt);
    await phase([first, ...others], 'result');
    await w.until(phase([first, ...others], turn < 3 ? 'play' : 'over'));
  }
  const { players, seat } = state(first);
  assert.deepEqual([players[seat].score, players[seat].out], [300, null]);
  assert.ok(players.every((p) => p.seat === seat || p.out === 3));
}

test('hub: ba hàng đợi không lẫn nhau; message của chế độ khác không làm hỏng phòng; hết người thì sạch', async (t) => {
  const w = await boot(t);
  const [e, g, p] = await Promise.all([2, 2, 2].map((n) => w.many(n)));
  // Xen kẽ để hàng đợi chung (nếu có) sẽ ghép lẫn.
  for (const k of [0, 1]) {
    e[k].send('queue.join', { mode: 'escape' });
    g[k].send('queue.join', { mode: 'guess' });
    p[k].send('queue.join');
  }
  const [{ mode, savedAt }] = await Promise.all(e.map((c) => c.wait('searching')));
  assert.deepEqual([mode, savedAt], ['escape', null]);
  await w.until(Promise.all([phase(e, 'play'), ...g.map((c) => c.wait('guess.state')), ...p.map((c) => c.wait('round'))]));
  for (const [list, name] of [[e, 'escape'], [g, 'guess'], [p, 'puzzle']]) {
    assert.ok(list.every((c) => c.last('matched').mode === name && c.last('matched').count === 2));
  }
  assert.equal(new Set(e.map((c) => state(c).round)).size, 1);
  assert.ok(!state(e[0]).isPrivate && state(e[0]).players.every((q) => !('name' in q)));

  const op = { c: 1, w: 1, p: [1, 1, 2, 2] };
  for (const [type, rest] of [
    ['draw.set', { i: 0, op }], ['draw.trim', { n: 0 }], ['draw.sync', { ops: [] }], ['draw.final', {}], ['done', { value: true }], ['guess.pick', { i: 0 }],
  ]) send(e[0], type, rest);
  e[0].send('room.start');
  const bad = { turn: 1, win: true, ms: 0 };
  g[0].act('escape.result', bad);
  p[0].act('escape.result', bad);
  for (const c of [e[0], g[0], p[0]]) { c.send('ping', { id: 7 }); await c.wait('pong'); }

  // Đang chơi thì không sang chỗ khác được.
  e[1].send('queue.join', { mode: 'guess' });
  assert.equal((await e[1].wait('error')).code, 'wrong_state');

  const drawer = g.find((c) => c.last('guess.state').seat === c.last('guess.state').drawer);
  drawer.act('guess.pick', { i: 0 });
  p.forEach((c) => { c.draw(); c.act('done', { value: true }); });
  await Promise.all([
    playOut(w, e), ...g.map((c) => c.wait('guess.state', (m) => m.phase === 'draw')), ...p.map((c) => c.wait('reveal')),
  ]);
  assert.ok([...g, ...p].every((c) => !state(c)) && e.every((c) => !c.last('round') && !c.last('guess.state')));
  await w.empty([...e, ...g, ...p]);
});

test('hub: phòng riêng 3 người có tên, nối lại thấy escaping, chơi hết trận, chơi lại, rồi rời hết', async (t) => {
  const w = await boot(t);
  const list = await w.many(3);
  list[0].send('room.create', { mode: 'escape', name: ' An ' });
  const { code, mode, names } = await list[0].wait('lobby');
  assert.deepEqual([mode, names], ['escape', ['An']]);
  for (const [i, name] of [[1, 'Bình'], [2, undefined]]) {
    list[i].send('room.join', { code, name });
    await list[i].wait('lobby');
  }
  assert.deepEqual(list[2].last('lobby').names, ['An', 'Bình', null]);
  list[0].send('room.start');
  await w.until(phase(list, 'play'));
  assert.deepEqual(state(list[0]).players.map((p) => p.name).sort(), ['An', 'Bình', undefined]);
  send(list[1], 'guess.say', { text: 'chào' });
  await list[2].wait('guess.said');

  await list[2].drop();
  await list[0].wait('escape.players', (m) => m.players.some((p) => p.status === 'offline'));
  list[2] = await w.enter({ cookie: list[2].cookie });
  assert.equal(list[2].last('welcome').state, 'escaping');
  await phase([list[2]], 'play');
  assert.deepEqual((await list[2].wait('guess.feed')).items.map((m) => m.text), ['chào']);
  assert.equal(state(list[2]).seed, state(list[0]).seed);

  await playOut(w, list);
  const { round } = state(list[0]);
  list.forEach((c) => send(c, 'rematch'));
  await w.until(phase(list, 'play'));
  assert.notEqual(state(list[0]).round, round);
  assert.ok(state(list[0]).players.every((p) => p.score === 0 && p.lives === 3));
  await w.empty(list);
});
