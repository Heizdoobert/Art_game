// Luật thuần của trò "Lát Sân": sân 9x9, tay 3 mảng gạch, không xoay, đầy hàng hoặc cột thì dọn.
// Trạng thái là JSON thuần (rng là số nguyên nằm trong trạng thái), nên cùng seed và cùng nước đi cho cùng kết quả.
export const SIZE = 9;
export const HAND = 3;
export const TILES = 4; // số loại gạch (chỉ khác hình vẽ, không đổi luật)
export const LINE_POINTS = 10;
export const STREAK_POINTS = 5;
export const SWEEP_POINTS = 50; // dọn sạch cả sân

// Mỗi mảng: tên dạng, độ hiếm (càng lớn càng hay gặp) và hình vẽ ('#' là một viên gạch).
// Không xoay được, nên mỗi hướng là một mảng riêng.
const SHAPES = [
  ['dot', 4, '#'],
  ['bar', 3, '##'], ['bar', 3, '#/#'],
  ['bar', 3, '###'], ['bar', 3, '#/#/#'],
  ['bar', 2, '####'], ['bar', 2, '#/#/#/#'],
  ['corner', 2, '##/#.'], ['corner', 2, '##/.#'], ['corner', 2, '#./##'], ['corner', 2, '.#/##'],
  ['square', 3, '##/##'],
  ['step', 2, '#./.#'], ['step', 2, '.#/#.'],
  ['tee', 1, '###/.#.'], ['tee', 1, '.#./###'], ['tee', 1, '#./##/#.'], ['tee', 1, '.#/##/.#'],
  ['ell', 1, '#./#./##'], ['ell', 1, '.#/.#/##'], ['ell', 1, '##/#./#.'], ['ell', 1, '##/.#/.#'],
  ['plus', 1, '.#./###/.#.'],
  ['arch', 1, '###/#.#'], ['arch', 1, '#.#/###'],
];

export const PIECES = Object.freeze(SHAPES.map(([shape, weight, art], id) => {
  const rows = art.split('/');
  const cells = rows.flatMap((row, r) => [...row].flatMap((ch, c) => (ch === '#' ? [Object.freeze([r, c])] : [])));
  return Object.freeze({ id, shape, weight, rows: rows.length, cols: rows[0].length, cells: Object.freeze(cells) });
}));
const TOTAL_WEIGHT = PIECES.reduce((n, p) => n + p.weight, 0);

// Một bước mulberry32: [số trong [0,1), trạng thái rng mới].
function step(rng) {
  const a = (rng + 0x6d2b79f5) | 0;
  let v = Math.imul(a ^ (a >>> 15), 1 | a);
  v ^= v + Math.imul(v ^ (v >>> 7), 61 | v);
  return [((v ^ (v >>> 14)) >>> 0) / 4294967296, a];
}

// Bốc đủ tay mới: { hand, rng }. Mỗi ô tay là { piece, tile } (tile 1..TILES).
function deal(rng) {
  const hand = [];
  for (let i = 0; i < HAND; i++) {
    let x;
    [x, rng] = step(rng);
    let left = x * TOTAL_WEIGHT;
    const piece = PIECES.findIndex((p) => (left -= p.weight) < 0);
    [x, rng] = step(rng);
    hand.push({ piece, tile: 1 + Math.floor(x * TILES) });
  }
  return { hand, rng };
}

export function newGame(seed) {
  return { cells: Array(SIZE * SIZE).fill(0), score: 0, streak: 0, lines: 0, moves: 0, over: false, ...deal(seed | 0) };
}

// Đặt được mảng số `piece` với góc trên trái ở (row, col) không.
export function canPlace(cells, piece, row, col) {
  const p = PIECES[piece];
  if (!p || !Number.isInteger(row) || !Number.isInteger(col)) return false;
  if (row < 0 || col < 0 || row + p.rows > SIZE || col + p.cols > SIZE) return false;
  return p.cells.every(([r, c]) => !cells[(row + r) * SIZE + col + c]);
}

// Mảng còn chỗ nào trên sân không.
export function fits(cells, piece) {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) if (canPlace(cells, piece, r, c)) return true;
  }
  return false;
}

// Hàng và cột đang đầy.
export function fullLines(cells) {
  const all = Array.from({ length: SIZE }, (_, i) => i);
  return {
    rows: all.filter((r) => all.every((c) => cells[r * SIZE + c])),
    cols: all.filter((c) => all.every((r) => cells[r * SIZE + c])),
  };
}

// Đặt mảng ở ô tay `slot`. Không hợp lệ: null. Hợp lệ: { state, rows, cols, cleared, gained, swept },
// trong đó `cleared` là chỉ số các ô vừa dọn. Trạng thái cũ không bị sửa.
export function place(state, slot, row, col) {
  const item = state.hand[slot];
  if (state.over || !item || !canPlace(state.cells, item.piece, row, col)) return null;
  const piece = PIECES[item.piece];
  const cells = state.cells.slice();
  for (const [r, c] of piece.cells) cells[(row + r) * SIZE + col + c] = item.tile;

  const { rows, cols } = fullLines(cells);
  const cleared = cells.flatMap((_, i) => (rows.includes(Math.floor(i / SIZE)) || cols.includes(i % SIZE) ? [i] : []));
  for (const i of cleared) cells[i] = 0;

  const count = rows.length + cols.length;
  const streak = count ? state.streak + 1 : 0; // số nước liên tiếp có dọn
  const swept = count > 0 && cells.every((v) => !v);
  // 1 điểm mỗi viên; dọn n đường cùng lúc được 10*n*n; dọn liên tiếp thưởng thêm; sạch sân thưởng nữa.
  const gained = piece.cells.length + LINE_POINTS * count * count
    + (count ? STREAK_POINTS * (streak - 1) : 0) + (swept ? SWEEP_POINTS : 0);

  let hand = state.hand.map((h, i) => (i === slot ? null : h));
  let rng = state.rng;
  if (hand.every((h) => !h)) ({ hand, rng } = deal(rng));
  const over = !hand.some((h) => h && fits(cells, h.piece));
  return {
    state: { cells, hand, rng, score: state.score + gained, streak, lines: state.lines + count, moves: state.moves + 1, over },
    rows, cols, cleared, gained, swept,
  };
}
