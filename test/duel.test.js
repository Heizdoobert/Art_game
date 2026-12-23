// XO và caro: luật thắng, máy chơi và chữ hai ngôn ngữ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { botMove, createGrid, play, winLine } from '../shared/grid.js';
import { DUEL_TEXT } from '../web/duel-text.js';

const at = (r, c) => r * 15 + c;
const xo = (s) => [...s].map((ch) => '.XO'.indexOf(ch));

// Sân caro dựng sẵn: x, o là danh sách [hàng, cột].
function caro(x = [], o = [], turn = 1) {
  const s = createGrid('caro');
  for (const [r, c] of x) s.cells[at(r, c)] = 1;
  for (const [r, c] of o) s.cells[at(r, c)] = 2;
  s.turn = turn;
  return s;
}
const row = (r, ...cols) => cols.map((c) => [r, c]);
const line = (s, r, c) => winLine(s.cells, 15, 5, at(r, c));

test('thắng theo hàng, cột và hai đường chéo', () => {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const s = caro([0, 1, 2, 3, 4].map((k) => [5 + k * dr, 7 + k * dc]));
    assert.equal(line(s, 5 + 2 * dr, 7 + 2 * dc)?.length, 5, `${dr},${dc}`);
  }
});

test('bốn quân chưa thắng', () => {
  assert.equal(line(caro(row(7, 3, 4, 5, 6)), 7, 4), null);
});

test('năm quân bị chặn hai đầu không thắng, chặn một đầu vẫn thắng', () => {
  const five = row(7, 3, 4, 5, 6, 7);
  assert.equal(line(caro(five, row(7, 2, 8)), 7, 5), null);
  assert.equal(line(caro(five, row(7, 2)), 7, 5).length, 5);
  assert.equal(line(caro(five, row(7, 8)), 7, 5).length, 5);
});

test('sáu quân vẫn thắng; sáu quân bị chặn hai đầu thì không', () => {
  const six = row(7, 3, 4, 5, 6, 7, 8);
  assert.equal(line(caro(six), 7, 5).length, 6);
  assert.equal(line(caro(six, row(7, 2, 9)), 7, 5), null);
});

test('mép sân không tính là chặn', () => {
  assert.equal(line(caro(row(0, 0, 1, 2, 3, 4), row(0, 5)), 0, 2).length, 5);
  assert.equal(line(caro(row(14, 10, 11, 12, 13, 14), row(14, 9)), 14, 14).length, 5);
});

test('một hướng bị chặn không che hướng khác đang thắng', () => {
  const s = caro([...row(7, 3, 4, 5, 6, 7), [3, 5], [4, 5], [5, 5], [6, 5]], row(7, 2, 8));
  assert.deepEqual(line(s, 7, 5), [3, 4, 5, 6, 7].map((r) => at(r, 5)));
});

test('XO: thắng, hòa, không đánh đè và không đánh sau khi xong', () => {
  const s = createGrid('xo');
  for (const i of [0, 3, 1, 4]) assert.ok(play(s, i));
  assert.equal(play(s, 0), false);
  assert.equal(play(s, 9), false);
  assert.ok(play(s, 2));
  assert.equal(s.winner, 1);
  assert.deepEqual(s.line, [0, 1, 2]);
  assert.equal(play(s, 5), false);
  assert.equal(botMove(s), null);

  const d = createGrid('xo');
  for (const i of [0, 1, 2, 4, 3, 5, 7, 6, 8]) assert.ok(play(d, i));
  assert.equal(d.winner, 'draw');
});

test('máy XO ăn ngay khi thắng được, không thì chặn', () => {
  const move = (cells, turn) => botMove({ ...createGrid('xo'), cells: xo(cells), turn }, () => 0);
  assert.equal(move('OO.XX....', 2), 2); // thắng trước khi chặn
  assert.equal(move('XX..O....', 2), 2);
  assert.equal(move('O...O.XX.', 1), 8);
});

test('máy XO không bao giờ thua, dù đi trước hay đi sau', () => {
  const walk = (s, botSide) => {
    if (s.winner) return assert.notEqual(s.winner, 3 - botSide);
    const moves = s.turn === botSide ? [botMove(s, () => 0)] : s.cells.flatMap((v, i) => (v ? [] : [i]));
    for (const i of moves) {
      const next = { ...s, cells: s.cells.slice() };
      play(next, i);
      walk(next, botSide);
    }
    return undefined;
  };
  walk(createGrid('xo'), 1);
  walk(createGrid('xo'), 2);
});

test('máy caro đánh giữa sân khi trống và không sửa state', () => {
  const s = createGrid('caro');
  assert.equal(botMove(s), at(7, 7));
  assert.ok(s.cells.every((v) => v === 0));
});

test('máy caro thắng ngay thay vì chặn', () => {
  const s = caro(row(3, 2, 3, 4, 5), row(9, 2, 3, 4, 5), 2);
  assert.ok([at(9, 1), at(9, 6)].includes(botMove(s)));
});

test('máy caro chặn bốn, kể cả bốn hở giữa', () => {
  assert.equal(botMove(caro(row(3, 2, 3, 4, 5), row(3, 1), 2)), at(3, 6));
  assert.equal(botMove(caro(row(3, 2, 3, 5, 6), [[9, 9]], 2)), at(3, 4));
});

// Số ô mà `who` có thể thắng ngay.
const winCount = (s, who) => s.cells.filter((v, i) => {
  if (v) return false;
  const cells = s.cells.slice();
  cells[i] = who;
  return winLine(cells, 15, 5, i) !== null;
}).length;
// Đối phương có nước nào tạo được hai ô thắng trở lên không.
const canFork = (s, who) => s.cells.some((v, i) => {
  if (v) return false;
  const cells = s.cells.slice();
  cells[i] = who;
  return winCount({ cells }, who) >= 2;
});

test('máy caro chặn ba mở, kể cả ba hở giữa', () => {
  for (const x of [row(7, 5, 6, 7), row(7, 5, 6, 8), row(7, 5, 7, 8), [[5, 5], [6, 6], [7, 7]]]) {
    const s = caro(x, [[0, 0], [0, 14]], 2);
    assert.ok(canFork(s, 1));
    for (const r of [0, 0.5, 0.999]) {
      const after = { ...s, cells: s.cells.slice() };
      play(after, botMove(s, () => r));
      assert.equal(canFork(after, 1), false, JSON.stringify(x));
    }
  }
});

test('máy caro biến ba mở của mình thành bốn mở', () => {
  const s = caro(row(2, 2, 3), row(9, 5, 6, 7), 2);
  s.cells[botMove(s)] = 2;
  assert.ok(winCount(s, 2) >= 2);
});

test('máy caro nghĩ dưới 500 ms kể cả sân đông, và đánh được hết ván', () => {
  let slowest = 0;
  let seed = 1;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let game = 0; game < 4; game++) {
    const s = createGrid('caro');
    while (!s.winner) {
      const start = performance.now();
      const i = botMove(s, rand);
      slowest = Math.max(slowest, performance.now() - start);
      // Chèn nước ngẫu nhiên để ván kéo dài, có nhiều thế khác nhau.
      const empty = s.cells.flatMap((v, k) => (v ? [] : [k]));
      assert.ok(play(s, rand() < 0.35 * game / 3 ? empty[Math.floor(rand() * empty.length)] : i));
    }
  }
  const dense = createGrid('caro');
  dense.cells = dense.cells.map((_, i) => (i % 3 === 0 ? 0 : ((Math.floor(i / 15) % 4 < 2) === (i % 2 === 0) ? 1 : 2)));
  const start = performance.now();
  assert.equal(dense.cells[botMove(dense, rand)], 0);
  slowest = Math.max(slowest, performance.now() - start);
  assert.ok(slowest < 500, `${slowest} ms`);
});

test('chữ vi và en cùng khóa, cùng tham số', () => {
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  assert.deepEqual(Object.keys(DUEL_TEXT.en).sort(), Object.keys(DUEL_TEXT.vi).sort());
  for (const [key, vi] of Object.entries(DUEL_TEXT.vi)) assert.equal(holes(DUEL_TEXT.en[key]), holes(vi), key);
});
