import test from 'node:test';
import assert from 'node:assert/strict';
import { HAND, PIECES, SIZE, TILES, canPlace, fits, fullLines, newGame, place } from '../shared/blocks.js';
import { BLOCKS_TEXT } from '../web/blocks-text.js';

const piece = (shape, rows, cols) => PIECES.find((p) => p.shape === shape && p.rows === rows && p.cols === cols).id;
const DOT = piece('dot', 1, 1);
const PAIR = piece('bar', 1, 2);
const PLUS = piece('plus', 3, 3);
const at = (r, c) => r * SIZE + c;
// Trạng thái dựng tay: các ô đã lát và ba mảng trong tay.
const set = (filled, pieces, extra = {}) => {
  const state = { ...newGame(1), ...extra };
  state.cells = Array(SIZE * SIZE).fill(0);
  for (const [r, c] of filled) state.cells[at(r, c)] = 1;
  state.hand = Array.from({ length: HAND }, (_, i) => (pieces[i] == null ? null : { piece: pieces[i], tile: 2 }));
  return state;
};

test('bộ mảng: hình hợp lệ, không trùng, tối đa 4 viên mỗi chiều', () => {
  const seen = new Set();
  for (const p of PIECES) {
    assert.ok(p.rows <= 4 && p.cols <= 4 && p.weight > 0);
    assert.ok(p.cells.some(([r]) => r === 0) && p.cells.some(([, c]) => c === 0));
    seen.add(JSON.stringify(p.cells));
  }
  assert.equal(seen.size, PIECES.length);
});

test('đặt mảng: trong sân, không đè, không sửa trạng thái cũ', () => {
  const state = set([[0, 0]], [PAIR, DOT, DOT]);
  const before = structuredClone(state);
  assert.equal(place(state, 0, 0, 0), null); // đè
  assert.equal(place(state, 0, 0, SIZE - 1), null); // tràn phải
  assert.equal(place(state, 0, -1, 0), null);
  assert.equal(place(state, 0, 0.5, 0), null);
  assert.equal(place(state, 3, 1, 1), null); // ô tay không có
  const moved = place(state, 0, 4, 4);
  assert.deepEqual(state, before);
  assert.deepEqual([moved.state.cells[at(4, 4)], moved.state.cells[at(4, 5)]], [2, 2]);
  assert.equal(moved.state.hand[0], null);
  assert.equal(moved.gained, 2);
  assert.equal(place(moved.state, 0, 6, 6), null); // ô tay đã dùng
});

test('dọn một hàng', () => {
  const row = Array.from({ length: SIZE - 1 }, (_, c) => [3, c]);
  const out = place(set([...row, [0, 0]], [DOT, DOT, DOT]), 0, 3, SIZE - 1);
  assert.deepEqual([out.rows, out.cols, out.cleared.length, out.gained], [[3], [], SIZE, 1 + 10]);
  assert.deepEqual(fullLines(out.state.cells), { rows: [], cols: [] });
  assert.equal(out.state.cells[at(0, 0)], 1); // ô khác còn nguyên
  assert.equal(out.state.lines, 1);
});

test('dọn cùng lúc hàng và cột, chung một ô; thưởng liên tiếp và sạch sân', () => {
  const cross = [];
  for (let i = 0; i < SIZE; i++) {
    if (i !== 4) cross.push([4, i], [i, 4]);
  }
  const out = place(set(cross, [DOT, DOT, DOT], { streak: 2, score: 100 }), 0, 4, 4);
  assert.deepEqual([out.rows, out.cols], [[4], [4]]);
  assert.equal(out.cleared.length, SIZE * 2 - 1);
  assert.equal(out.swept, true);
  assert.equal(out.gained, 1 + 10 * 2 * 2 + 5 * 2 + 50);
  assert.equal(out.state.score, 100 + out.gained);
  assert.equal(out.state.streak, 3);
  // Nước không dọn gì thì mất chuỗi.
  assert.equal(place(out.state, 1, 0, 0).state.streak, 0);
});

test('chỉ bốc tay mới sau khi đặt đủ ba mảng', () => {
  let state = newGame(42);
  const rng = state.rng;
  state = { ...state, hand: [DOT, DOT, DOT].map((p) => ({ piece: p, tile: 1 })) };
  state = place(state, 1, 0, 0).state;
  state = place(state, 0, 0, 1).state;
  assert.deepEqual([state.hand[0], state.hand[1], state.rng], [null, null, rng]);
  state = place(state, 2, 0, 2).state;
  assert.ok(state.hand.length === HAND && state.hand.every((h) => PIECES[h.piece] && h.tile >= 1 && h.tile <= TILES));
  assert.notEqual(state.rng, rng);
});

test('hết ván khi không mảng nào còn chỗ; dọn chỗ thì chưa hết', () => {
  // Sân ô bàn cờ: không đường nào đầy, chỉ viên lẻ đặt được.
  const checker = [];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if ((r + c) % 2 === 0) checker.push([r, c]);
  const out = place(set(checker, [DOT, PLUS, PLUS]), 0, 0, 1);
  assert.equal(out.state.over, true);
  assert.equal(place(out.state, 1, 0, 0), null);
  // Cùng sân nhưng còn viên lẻ trong tay: chưa hết.
  assert.equal(place(set(checker, [DOT, DOT, PLUS]), 0, 0, 1).state.over, false);
  // Sân gần đầy, nước đi dọn một hàng nên mảng đôi có chỗ.
  const full = [];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (r === 0 ? c < SIZE - 1 : (r + c) % 2 === 0) full.push([r, c]);
  const cleared = place(set(full, [DOT, PAIR, null]), 0, 0, SIZE - 1);
  assert.deepEqual(cleared.rows, [0]);
  assert.equal(cleared.state.over, false);
});

test('cùng seed cùng ván, khác seed khác ván', () => {
  assert.deepEqual(newGame(7), newGame(7));
  const hands = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(newGame(i).hand)));
  assert.ok(hands.size > 15);
  assert.deepEqual(JSON.parse(JSON.stringify(newGame(7))), newGame(7));
});

// Người chơi máy đơn giản: mảng đầu tiên còn chỗ, vị trí đầu tiên.
function playOut(seed) {
  let state = newGame(seed);
  const moves = [];
  while (!state.over && moves.length < 2000) {
    let next = null;
    for (let slot = 0; slot < HAND && !next; slot++) {
      for (let i = 0; i < SIZE * SIZE && !next; i++) {
        next = place(state, slot, Math.floor(i / SIZE), i % SIZE);
        if (next) moves.push([slot, i]);
      }
    }
    assert.ok(next, 'chưa hết ván mà không còn nước đi');
    assert.equal(next.state.score, state.score + next.gained);
    assert.deepEqual(fullLines(next.state.cells), { rows: [], cols: [] });
    state = next.state;
  }
  return { state, moves };
}

test('một ván trọn vẹn đến lúc hết chỗ, chơi lại được y hệt', () => {
  const { state, moves } = playOut(2026);
  assert.equal(state.over, true);
  assert.ok(moves.length > 10 && state.lines > 0);
  // Kiểm độc lập: đúng là không mảng nào còn chỗ.
  for (const h of state.hand.filter(Boolean)) {
    assert.equal(fits(state.cells, h.piece), false);
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) assert.equal(canPlace(state.cells, h.piece, r, c), false);
  }
  let replay = newGame(2026);
  for (const [slot, i] of moves) replay = place(replay, slot, Math.floor(i / SIZE), i % SIZE).state;
  assert.deepEqual(replay, state);
});

test('chữ: hai ngôn ngữ cùng khóa, cùng tham số, đủ tên dạng', () => {
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  assert.deepEqual(Object.keys(BLOCKS_TEXT.en).sort(), Object.keys(BLOCKS_TEXT.vi).sort());
  for (const [key, vi] of Object.entries(BLOCKS_TEXT.vi)) {
    assert.ok(key.startsWith('blk') && vi && BLOCKS_TEXT.en[key], key);
    assert.equal(holes(BLOCKS_TEXT.en[key]), holes(vi), key);
  }
  for (const p of PIECES) assert.ok(BLOCKS_TEXT.vi[`blkShape.${p.shape}`], p.shape);
});
