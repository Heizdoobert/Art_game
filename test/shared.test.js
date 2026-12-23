import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../shared/config.js';
import { LAYOUTS, isLayout } from '../shared/layouts.js';
import { COLORS, BRUSHES } from '../shared/palette.js';
import { isOp, setOp, cleanOps, isOps, isSavableHalf } from '../shared/ops.js';
import {
  parseClient, isServerMessage, isRoundId, isRoomCode, isReportBody, isBlockBody, promptErrors, seedHalfErrors,
} from '../shared/protocol.js';

const R = 'A1b2C3d4E5f6G7h8I9j0_-';
const prompt = { vi: 'Con mèo lái xe buýt', en: 'A cat driving a bus' };
const stroke = (n = 1, c = 1) => ({ c, w: 1, p: Array(n * 2).fill(5) });
const json = JSON.stringify;

test('ws khóa đúng phiên bản và là dependency duy nhất', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url)));
  assert.deepEqual(read('package.json').dependencies, { ws: '8.23.4' });
  assert.equal(read('package-lock.json').packages['node_modules/ws'].version, '8.23.4');
});

test('các mảnh phủ kín bảng, không chồng nhau, cùng cỡ', () => {
  for (const [n, { w, h, pieces }] of Object.entries(LAYOUTS)) {
    assert.equal(pieces.length, Number(n));
    let area = 0;
    pieces.forEach((a, i) => {
      area += a.w * a.h;
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= h);
      assert.deepEqual([a.w, a.h], [pieces[0].w, pieces[0].h]);
      for (const b of pieces.slice(i + 1)) {
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      }
    });
    assert.equal(area, w * h);
  }
  assert.ok([2, 3, 4].every(isLayout) && ![1, 5, '2', null].some(isLayout));
});

test('bảng màu: giấy và 8 mực khác nhau, 4 cỡ cọ', () => {
  assert.equal(new Set(COLORS).size, 9);
  assert.ok(COLORS.every((c) => /^#[0-9A-F]{6}$/.test(c)));
  assert.equal(BRUSHES.length, 4);
});

test('op: nhận ở biên, từ chối ngoài biên', () => {
  for (const [layout, { pieces: [{ w, h }] }] of Object.entries(LAYOUTS)) {
    assert.ok(isOp({ c: 0, w: 0, p: [-200, -200, w + 200, h + 200] }, layout));
    for (const p of [[-201, 0], [0, -201], [w + 201, 0], [0, h + 201]]) assert.ok(!isOp({ c: 0, w: 0, p }, layout));
  }
  assert.ok(isOp({ c: 8, w: 3, p: [1, 1] }, 2));
  assert.ok(isOp(stroke(1000), 2));
  assert.ok(!isOp(stroke(1001), 2));
  assert.ok(isOp({ clear: 1 }, 2));
});

test('op: từ chối dữ liệu thù địch', () => {
  const bad = [
    null, undefined, 1, 'x', [], {}, { clear: 0 }, { clear: true }, { clear: 1, x: 1 },
    { c: 9, w: 1, p: [1, 1] }, { c: -1, w: 1, p: [1, 1] }, { c: 1.5, w: 1, p: [1, 1] }, { c: '1', w: 1, p: [1, 1] },
    { c: 1, w: 4, p: [1, 1] }, { c: 1, w: 1 }, { c: 1, w: 1, p: [] }, { c: 1, w: 1, p: [1] }, { c: 1, w: 1, p: [1, 2, 3] },
    { c: 1, w: 1, p: 'ab' }, { c: 1, w: 1, p: { length: 2, 0: 1, 1: 1 } }, { c: 1, w: 1, p: [1, null] },
    { c: 1, w: 1, p: [1, 1.5] }, { c: 1, w: 1, p: [NaN, 1] }, { c: 1, w: 1, p: [Infinity, 1] },
    { c: 1, w: 1, p: [1, 1], x: 1 }, JSON.parse('{"c":1,"w":1,"p":[1,1],"__proto__":{}}'),
    JSON.parse('{"__proto__":{"clear":1}}'),
  ];
  for (const op of bad) assert.ok(!isOp(op, 2), json(op));
});

test('setOp: ghi đè, nối, không để lỗ, giữ giới hạn tổng', () => {
  const ops = [];
  assert.ok(!setOp(ops, 1, stroke(), 2));
  for (let i = 0; i < 6; i++) assert.ok(setOp(ops, i, stroke(1000), 2));
  assert.ok(!setOp(ops, 6, stroke(), 2), 'điểm thứ 6001');
  assert.ok(setOp(ops, 6, { clear: 1 }, 2));
  assert.ok(setOp(ops, 5, stroke(999), 2), 'ghi đè trừ điểm của op cũ');
  assert.ok(setOp(ops, 7, stroke(1), 2));
  const before = structuredClone(ops);
  for (const i of [-1, 0.5, '0', 9, NaN]) assert.ok(!setOp(ops, i, stroke(), 2));
  assert.ok(!setOp(ops, 0, { c: 99 }, 2));
  assert.deepEqual(ops, before);

  const many = Array.from({ length: 300 }, () => stroke());
  assert.ok(isOps(many, 2));
  assert.ok(!setOp(many, 300, stroke(), 2));
  assert.ok(!isOps([...many, stroke()], 2));
});

test('cleanOps: chỉ bỏ op sai, không hủy cả mảnh', () => {
  assert.deepEqual(cleanOps([stroke(), null, { c: 99 }, { clear: 1 }], 2), [stroke(), { clear: 1 }]);
  assert.deepEqual(cleanOps('x', 2), []);
  assert.ok(!isOps({ length: 0 }, 2));
});

test('nửa đủ nội dung để lưu', () => {
  assert.ok(isSavableHalf([stroke(20), stroke(20), stroke(20)]));
  assert.ok(!isSavableHalf([stroke(20), stroke(20), stroke(19)]));
  assert.ok(!isSavableHalf([stroke(30), stroke(30)]));
  assert.ok(!isSavableHalf([stroke(30), stroke(30), stroke(30, 0)]), 'nét tẩy không tính');
  assert.ok(!isSavableHalf([stroke(20), stroke(20), stroke(20), { clear: 1 }]), 'đã xóa hết');
  assert.ok(isSavableHalf([{ clear: 1 }, stroke(20), stroke(20), stroke(20)]));
});

const CLIENT = [
  { t: 'hello', v: 1 }, { t: 'ping', id: 0 },
  { t: 'queue.join' }, { t: 'queue.leave' },
  { t: 'room.create' }, { t: 'room.create', name: ' Bình 🐱 ' }, { t: 'room.join', code: 'ABCD2345', name: 'a' }, { t: 'room.join', code: 'ABCD2345' }, { t: 'room.start' }, { t: 'room.leave' },
  { t: 'draw.set', round: R, i: 299, op: stroke() }, { t: 'draw.trim', round: R, n: 0 },
  { t: 'draw.sync', round: R, ops: [stroke()] }, { t: 'draw.final', round: R },
  { t: 'done', round: R, value: false }, { t: 'rematch', round: R },
  { t: 'guess.pick', round: R, i: 2 }, { t: 'guess.say', round: R, text: 'con mèo' }, { t: 'guess.react', round: R, i: 3 },
  { t: 'guess.block', round: R, seat: 7 },
  { t: 'escape.result', round: R, turn: 60, win: false, ms: 6000 },
];

const pieces = [{ seat: 0, kind: 'live', ops: [stroke()] }, { seat: 1, kind: 'removed', ops: [] }];
const round = { t: 'round', round: R, layout: 2, seat: 1, prompt, startsAt: 1, endsAt: 2, partner: 'seed' };
const reveal = { t: 'reveal', round: R, layout: 2, prompt, seat: 0, half: 'can_save', pieces };
const players = [0, 1].map((seat) => ({ seat, score: 50, gained: 0, status: 'guessing' }));
const pick = {
  t: 'guess.state', round: R, turn: 1, turns: 2, seat: 0, drawer: 0, phase: 'pick', startsAt: 1, endsAt: 2, isPrivate: false,
  players, choices: [prompt, prompt, prompt],
};
const { choices, ...hidden } = pick;
const hint = { step: 2, topic: 'animal', vi: [[1, 'è']], en: [] };
const drawer = { ...hidden, phase: 'draw', hint, word: prompt, ops: [stroke()] };
const guesser = { ...hidden, seat: 1, phase: 'draw', hint, mask: { vi: [3, 4], en: [5] }, ops: [] };
const escaper = (seat) => ({ seat, score: 0, gained: 0, lives: 3, out: null, status: 'playing' });
const escapers = [escaper(0), { ...escaper(1), name: 'An' }];
const escaping = {
  t: 'escape.state', round: R, turn: 1, seat: 0, phase: 'play', startsAt: 1000, endsAt: 7000, isPrivate: false,
  players: escapers, challenge: 'bee', seed: 7,
};
const { seed, ...escaped } = { ...escaping, phase: 'result' };
const { challenge, ...escapeOver } = { ...escaped, phase: 'over', endsAt: 1000 };
const SERVER = [
  escaping, escaped, escapeOver, { t: 'escape.players', round: R, turn: 1, players: escapers },
  { t: 'lobby', mode: 'escape', code: 'ABCD2345', count: 2, isHost: false, expiresAt: 1, names: ['An', null] },
  pick, drawer, guesser, { ...hidden, phase: 'result', word: prompt, ops: [] },
  { t: 'guess.hint', round: R, hint }, { t: 'guess.players', round: R, players: [{ ...players[0], name: 'An' }, players[1]] }, { t: 'guess.set', round: R, i: 0, op: stroke() },
  { t: 'guess.trim', round: R, n: 0 }, { t: 'guess.sync', round: R, ops: [stroke()] },
  { t: 'guess.said', round: R, seat: 7, result: 'close' }, { t: 'guess.said', round: R, seat: 7, result: 'react', i: 3 },
  { t: 'guess.feed', round: R, items: [{ round: R, seat: 0, result: 'wrong', text: 'x' }, { round: R, seat: 1, result: 'right' }] },
  { t: 'welcome', now: 1, state: 'idle' }, { t: 'pong', id: 0, now: 1 },
  { t: 'searching', mode: 'puzzle', since: 1, savedAt: 2 }, { t: 'searching', mode: 'guess', since: 1, savedAt: null },
  { t: 'matched', mode: 'puzzle', count: 2, startsAt: 1 },
  { t: 'lobby', mode: 'puzzle', code: 'ABCD2345', count: 1, isHost: true, expiresAt: 1 },
  round, { ...round, ops: [stroke()] }, { ...round, layout: 4, seat: 3, partner: 'live' },
  { t: 'peers', seats: [{ seat: 0, status: 'drawing' }, { seat: 1, status: 'left' }] },
  reveal, { ...reveal, seat: null, half: 'none' },
  { t: 'rematch', votes: 1, of: 2, deadline: 1 }, { t: 'idle', reason: 'replaced' }, { t: 'error', code: 'bad_op' },
];

test('mọi message đúng được nhận; thiếu, thừa hay sai kiểu trường nào cũng bị từ chối', () => {
  const check = (good, accept) => {
    for (const m of good) {
      assert.ok(accept(m), json(m));
      assert.ok(!accept({ ...m, extra: 1 }), `thừa trường: ${m.t}`);
      for (const k of Object.keys(m)) {
        const { [k]: _, ...missing } = m;
        if (!(m.t === 'round' && k === 'ops') && k !== 'name') assert.ok(!accept(missing), `thiếu ${m.t}.${k}`);
        for (const v of ['?', -1, 1e300, {}]) {
          if ((k === 'text' || k === 'name') && v === '?') continue; // chữ hợp lệ
          if (m.t === 'draw.set' && k === 'op' && typeof v === 'object') continue; // setOp kiểm tra
          assert.ok(!accept({ ...m, [k]: v }), `${m.t}.${k} = ${json(v)}`);
        }
      }
    }
  };
  check(CLIENT, (m) => parseClient(json(m)) !== null);
  check(SERVER, isServerMessage);
});

test('parseClient: trả đúng message, không ném lỗi với đầu vào thù địch', () => {
  assert.deepEqual(parseClient(json(CLIENT[10])), CLIENT[10]);
  const bad = [
    undefined, null, 1, Buffer.from('{"t":"queue.join"}'), '', '{', 'null', '1', '[]', '"queue.join"', '{}',
    '{"t":"constructor"}', '{"t":"__proto__"}', '{"t":["queue.join"]}', '{"t":"queue.join","__proto__":{}}', '{"t":"welcome"}',
    '['.repeat(90_000), `{"t":"queue.join"}${' '.repeat(C.MAX_MESSAGE_BYTES)}`,
    json({ t: 'draw.set', round: R, i: 300, op: stroke() }), json({ t: 'draw.trim', round: R, n: 301 }),
    json({ t: 'draw.sync', round: R, ops: Array(301).fill(stroke()) }),
    json({ t: 'rematch', round: `${R}\n` }), json({ t: 'room.join', code: 'abcd2345' }),
  ];
  for (const raw of bad) assert.equal(parseClient(raw), null, String(raw).slice(0, 60));
});

test('mảnh lớn nhất hợp lệ vẫn vừa một message', () => {
  const ops = Array.from({ length: 300 }, () => ({ c: 1, w: 1, p: Array(40).fill(-200) }));
  assert.ok(isOps(ops, 2));
  assert.ok(parseClient(json({ t: 'draw.sync', round: R, ops })));
});

test('ràng buộc giữa các trường của round, reveal và peers', () => {
  const bad = [
    { ...round, seat: 2 }, { ...round, endsAt: 1 }, { ...round, layout: 3 }, { ...round, ops: [{ c: 99 }] },
    { ...round, prompt: { vi: 'x' } }, { ...round, prompt: { ...prompt, id: 'x' } },
    { ...reveal, seat: 2 }, { ...reveal, seat: null }, { ...reveal, pieces: [pieces[0]] },
    { ...reveal, pieces: [pieces[1], pieces[0]] }, { ...reveal, pieces: [pieces[0], { ...pieces[1], player: 7 }] },
    { ...reveal, pieces: [pieces[0], { seat: 1, kind: 'removed', ops: [stroke()] }] },
    { t: 'peers', seats: [{ seat: 0, status: 'done' }, { seat: 0, status: 'done' }] },
  ];
  for (const m of bad) assert.ok(!isServerMessage(m), json(m));
  for (const m of [null, undefined, 1, 'x', []]) assert.ok(!isServerMessage(m));
});

test('guess.state: từ, lựa chọn, mask và nét chỉ có mặt đúng pha, đúng vai', () => {
  const over = { ...hidden, phase: 'over', drawer: null, endsAt: 1 };
  for (const m of [over, { ...hidden, seat: 1 }, { ...hidden, phase: 'result', word: prompt, ops: [] }, { ...pick, isPrivate: true, code: 'ABCD2345' }, { ...pick, turn: 11, turns: 11 }]) assert.ok(isServerMessage(m), json(m));
  const bad = [
    { ...hidden, phase: 'result', word: null, ops: [] }, { ...pick, isPrivate: true }, { ...pick, code: 'ABCD2345' }, { ...pick, turn: 12, turns: 12 },
    { ...pick, hint }, { ...guesser, hint: undefined }, { ...guesser, hint: { ...hint, step: 0 } }, { ...guesser, hint: { ...hint, topic: null } }, { ...guesser, hint: { ...hint, step: 6 } },
    { ...guesser, hint: { ...hint, vi: [[1, 'mè']] } }, { ...guesser, hint: { ...hint, word: 'x' } },
    { ...pick, seat: 1 }, { ...guesser, word: prompt }, { ...drawer, seat: 1 }, { ...drawer, word: null }, { ...hidden, seat: 1, word: null },
    { ...drawer, choices }, { ...over, word: prompt }, { ...over, drawer: 0 }, { ...over, endsAt: 2 }, { ...pick, turn: 3 }, { ...pick, choices: [prompt] },
    { ...guesser, seat: 2 }, { ...pick, players: [players[0]] }, { ...pick, players: [players[1], players[0]] },
    { t: 'matched', mode: 'puzzle', count: 5, startsAt: 1 }, { t: 'searching', mode: 'guess', since: 1, savedAt: 2 },
  ];
  for (const m of bad) assert.ok(!isServerMessage(m), json(m));
  assert.ok(isServerMessage({ t: 'matched', mode: 'guess', count: 8, startsAt: 1 }));
});

test('escape.state và escape.players: thử thách, seed, giờ và người chơi phải khớp pha', () => {
  const two = (p) => [{ ...escaper(0), ...p }, escaper(1)];
  const out = { status: 'out', out: 1, lives: 0 };
  const good = [
    { ...escaping, turn: 5, endsAt: 6400 }, { ...escaping, players: [0, 1, 2, 3].map(escaper), seat: 3 }, { ...escaping, seed: 2 ** 32 - 1 },
    { ...escapeOver, isPrivate: true, code: 'ABCD2345' },
    ...[{ status: 'safe', gained: 150 }, { status: 'hit', lives: 1 }, out, { status: 'left', out: 0 }, { status: 'offline' }]
      .map((p) => ({ ...escaped, players: two(p) })),
  ];
  for (const m of good) assert.ok(isServerMessage(m), json(m));
  const badPlayers = [
    { ...out, out: null }, { ...out, lives: 1 }, { out: 1 }, { lives: 0 }, { status: 'safe' }, { status: 'hit', gained: 100 },
    { gained: 100 }, { ...out, gained: 100 }, { status: 'safe', gained: 99 }, { status: 'safe', gained: 151 }, { ...out, out: 2 }, { name: '' },
  ];
  const bad = [
    { ...escapeOver, isPrivate: true }, { ...escapeOver, code: 'ABCD2345' },
    { ...escaping, seed: undefined }, { ...escaping, challenge: undefined }, { ...escaped, seed: 7 }, { ...escaped, challenge: undefined },
    { ...escapeOver, challenge: 'bee' }, { ...escapeOver, seed: 7 }, { ...escaping, endsAt: 6999 }, { ...escaping, turn: 5 },
    { ...escaped, endsAt: 1000 }, { ...escapeOver, endsAt: 1001 }, { ...escaping, challenge: 'constructor' },
    { ...escaping, seed: -1 }, { ...escaping, seed: 2 ** 32 }, { ...escaping, turn: 0 }, { ...escaped, turn: 61 },
    { ...escaping, seat: 2 }, { ...escaping, players: [escaper(0)] }, { ...escaping, players: [escaper(1), escaper(0)] },
    { ...escaping, players: [0, 1, 2, 3, 4].map(escaper) },
    ...badPlayers.flatMap((p) => [
      { ...escaped, players: two(p) }, { t: 'escape.players', round: R, turn: 1, players: two(p) },
    ]),
    { t: 'lobby', mode: 'escape', code: 'ABCD2345', count: 2, isHost: true, expiresAt: 1 },
  ];
  for (const m of bad) assert.ok(!isServerMessage(m), json(m));
  const result = { t: 'escape.result', round: R, turn: 1, win: true, ms: 0 };
  assert.ok(parseClient(json(result)));
  for (const m of [{ ms: -1 }, { ms: 6001 }, { ms: 1.5 }, { turn: 0 }, { turn: 61 }, { win: 1 }]) assert.equal(parseClient(json({ ...result, ...m })), null, json(m));
  for (const t of ['queue.join', 'room.create']) assert.ok(parseClient(json({ t, mode: 'escape' })), t);
});

test('guess.said và guess.feed: trường nào đi với kết quả nào', () => {
  const base = { round: R, seat: 0 };
  const text = 'a';
  const good = [
    { result: 'wrong', text }, { result: 'chat', text }, { result: 'chat', text, aside: true }, { result: 'close' }, { result: 'close', text },
    { result: 'right' }, { result: 'right', text }, { result: 'react', i: 0 },
  ];
  const bad = [
    { result: 'wrong' }, { result: 'chat' }, { result: 'chat', aside: true }, { result: 'chat', text, aside: false }, { result: 'react' },
    { result: 'react', i: 4 }, { result: 'react', i: 0, text }, { result: 'chat', text, i: 0 },
    ...['wrong', 'close', 'right'].map((result) => ({ result, text, aside: true })), { result: 'close', i: 0 }, { result: 'chat', text: 'x'.repeat(81) },
  ];
  const feed = (items) => isServerMessage({ t: 'guess.feed', round: R, items });
  for (const [list, ok] of [[good, true], [bad, false]]) {
    for (const m of list) {
      assert.equal(isServerMessage({ t: 'guess.said', ...base, ...m }), ok, json(m));
      assert.equal(feed([{ ...base, ...m }]), ok, json(m));
    }
  }
  const item = { ...base, ...good[0] };
  assert.ok(feed([]) && feed(Array(40).fill(item)) && !feed(Array(41).fill(item)) && !feed([{ t: 'guess.said', ...item }]));
});

test('mode và chữ đoán từ client', () => {
  const say = (text) => parseClient(json({ t: 'guess.say', round: R, text }));
  for (const text of ['a', ' x ', 'x'.repeat(80), 'ế'.repeat(80).normalize('NFD'), '<b>']) assert.ok(say(text), text);
  for (const text of ['', '  ', 'x'.repeat(81), 'a\nb', 'a\u0000', '\u202Eab', '\u2028a', 1, null]) assert.equal(say(text), null, json(text));
  for (const t of ['queue.join', 'room.create']) {
    assert.ok(parseClient(json({ t, mode: 'guess' })) && parseClient(json({ t, mode: 'puzzle' })));
    for (const mode of ['x', null, 1]) assert.equal(parseClient(json({ t, mode })), null);
  }
});

test('id, mã phòng và body HTTP', () => {
  assert.ok(isRoundId(crypto.getRandomValues(Buffer.alloc(16)).toString('base64url')));
  assert.ok(isRoomCode(C.ROOM_CODE_CHARS.slice(-8)) && !isRoomCode('ABCD234O') && !isRoomCode('ABCD23456'));
  assert.ok(isReportBody({ seat: 3, reason: 'other' }) && isBlockBody({ seat: 0 }));
  for (const b of [null, [], {}, { seat: 4 }, { seat: '0' }, { seat: 0, reason: 'x' }]) {
    assert.ok(!isReportBody(b) && !isBlockBody(b), json(b));
  }
});

test('data/prompts.json: đủ hai ngôn ngữ, id không trùng', () => {
  const p = { id: 'cat-bus', layouts: [2, 3], ...prompt };
  assert.deepEqual(promptErrors([p]), []);
  assert.equal(promptErrors([p, p]).length, 1);
  assert.equal(promptErrors({}).length, 1);
  const bad = [
    null, { ...p, id: 'Cat Bus' }, { ...p, layouts: [] }, { ...p, layouts: [2, 2] }, { ...p, layouts: [5] }, { ...p, layouts: 2 },
    { ...p, vi: undefined }, { ...p, en: '' }, { ...p, en: ' x' }, { ...p, en: 'a\nb' }, { ...p, vi: 'x'.repeat(81) },
    { ...p, vi: prompt.vi.normalize('NFD') }, { ...p, fr: 'x' },
  ];
  for (const b of bad) assert.equal(promptErrors([b]).length, 1, json(b));
});

test('data/seed-halves.json: op hợp lệ, đề có layout 2, không trùng bên', () => {
  const prompts = [{ id: 'cat-bus', layouts: [2], ...prompt }, { id: 'tall', layouts: [3], ...prompt }];
  const h = { prompt: 'cat-bus', side: 0, ops: [stroke()] };
  assert.deepEqual(seedHalfErrors([h, { ...h, side: 1 }], prompts), []);
  assert.equal(seedHalfErrors([h, h], prompts).length, 1);
  assert.equal(seedHalfErrors(null, prompts).length, 1);
  for (const b of [null, { ...h, side: 2 }, { ...h, ops: [{ c: 99 }] }, { ...h, prompt: 'none' }, { ...h, prompt: 'tall' }]) {
    assert.equal(seedHalfErrors([b], prompts).length, 1, json(b));
  }
});

test('biệt danh từ client và trong lobby', () => {
  const ok = (name) => parseClient(json({ t: 'room.join', code: 'ABCD2345', name })) !== null;
  for (const name of ['a', 'Bình', ' An ', 'x'.repeat(16), 'ế'.repeat(16).normalize('NFD'), '❤️ An', '<b>']) assert.ok(ok(name), name);
  for (const name of ['', '  ', 'x'.repeat(17), 'a\nb', 'a\u0000', 'a\u200bb', '\u202Eab', '\u3164', '\u2800', '\u0301', '\uFE0F', 1, null]) assert.ok(!ok(name), json(name));
  assert.equal(parseClient(json({ t: 'queue.join', name: 'An' })), null);
  const lobby = { t: 'lobby', mode: 'guess', code: 'ABCD2345', count: 2, isHost: true, expiresAt: 1, names: ['An', null] };
  assert.ok(isServerMessage(lobby));
  for (const m of [{ names: ['An'] }, { names: undefined }, { names: ['', null] }, { mode: 'puzzle' }]) assert.ok(!isServerMessage({ ...lobby, ...m }), json(m));
});
