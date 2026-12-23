// Luật thuần của XO (3x3, đủ 3) và caro (15x15, đủ 5), kèm máy chơi. Không DOM.
// cells[i]: 0 trống, 1 X, 2 O; i = hàng * size + cột. winner: 0 chưa, 1, 2 hoặc 'draw'.

export const GAMES = { xo: { size: 3, need: 3 }, caro: { size: 15, need: 5 } };

const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]]; // [hàng, cột]

export function createGrid(game) {
  const { size, need } = GAMES[game];
  return { size, need, cells: new Array(size * size).fill(0), turn: 1, winner: 0, line: null };
}

// Chuỗi thắng đi qua ô i (đã có quân), hoặc null. Từ `need` quân trở lên là thắng,
// trừ khi cả hai đầu chuỗi đều là quân đối phương. Mép sân không tính là chặn.
export function winLine(cells, size, need, i) {
  const who = cells[i];
  if (!who) return null;
  const row = Math.floor(i / size);
  const col = i % size;
  const at = (r, c) => (r >= 0 && r < size && c >= 0 && c < size ? cells[r * size + c] : -1);
  for (const [dr, dc] of DIRS) {
    let a = 0;
    let b = 0;
    while (at(row - (a + 1) * dr, col - (a + 1) * dc) === who) a++;
    while (at(row + (b + 1) * dr, col + (b + 1) * dc) === who) b++;
    if (a + b + 1 < need) continue;
    const head = at(row - (a + 1) * dr, col - (a + 1) * dc);
    const tail = at(row + (b + 1) * dr, col + (b + 1) * dc);
    if (head === 3 - who && tail === 3 - who) continue;
    return Array.from({ length: a + b + 1 }, (_, k) => (row + (k - a) * dr) * size + col + (k - a) * dc);
  }
  return null;
}

// Đánh quân của bên đang đến lượt vào ô i. Trả false nếu nước đi không hợp lệ.
export function play(state, i) {
  if (state.winner || state.cells[i] !== 0) return false;
  state.cells[i] = state.turn;
  state.line = winLine(state.cells, state.size, state.need, i);
  if (state.line) state.winner = state.turn;
  else if (!state.cells.includes(0)) state.winner = 'draw';
  state.turn = 3 - state.turn;
  return true;
}

// --- Máy ---

// Đặt thử quân `who` vào ô trống i có thắng ngay không.
function wins(cells, size, need, i, who) {
  cells[i] = who;
  const line = winLine(cells, size, need, i);
  cells[i] = 0;
  return line !== null;
}

// Sau khi `who` đánh ô i thì có đủ hai ô thắng ngay trở lên không (đối phương không đỡ nổi).
function forks(cells, size, need, i, who) {
  const row = Math.floor(i / size);
  const col = i % size;
  let found = 0;
  cells[i] = who;
  for (const [dr, dc] of DIRS) {
    for (let k = 1 - need; k < need && found < 2; k++) {
      const r = row + k * dr;
      const c = col + k * dc;
      if (r < 0 || r >= size || c < 0 || c >= size || cells[r * size + c]) continue;
      if (wins(cells, size, need, r * size + c, who)) found++;
    }
  }
  cells[i] = 0;
  return found >= 2;
}

// Điểm thế: mỗi cửa sổ `need` ô chứa ô i mà chỉ có quân một bên.
const WEIGHT = [1, 8, 60, 500, 0];
function shape(cells, size, need, i, who) {
  const row = Math.floor(i / size);
  const col = i % size;
  let score = 0;
  for (const [dr, dc] of DIRS) {
    for (let start = 1 - need; start <= 0; start++) {
      let mine = 0;
      let theirs = 0;
      let k = 0;
      for (; k < need; k++) {
        const r = row + (start + k) * dr;
        const c = col + (start + k) * dc;
        if (r < 0 || r >= size || c < 0 || c >= size) break;
        const v = cells[r * size + c];
        if (v === who) mine++;
        else if (v) theirs++;
      }
      if (k < need) continue;
      if (!theirs) score += WEIGHT[mine];
      if (!mine) score += 0.8 * WEIGHT[theirs];
    }
  }
  return score;
}

// Ô trống cách một quân không quá 2 ô; sân trống thì lấy ô giữa.
function candidates(cells, size) {
  const near = new Set();
  cells.forEach((v, i) => {
    if (!v) return;
    const row = Math.floor(i / size);
    const col = i % size;
    for (let r = Math.max(0, row - 2); r <= Math.min(size - 1, row + 2); r++) {
      for (let c = Math.max(0, col - 2); c <= Math.min(size - 1, col + 2); c++) {
        if (!cells[r * size + c]) near.add(r * size + c);
      }
    }
  });
  if (near.size) return [...near];
  const empty = cells.flatMap((v, i) => (v ? [] : [i]));
  return empty.length === cells.length ? [Math.floor(cells.length / 2)] : empty;
}

// XO nhỏ nên tìm hết cây; thắng sớm và thua muộn được điểm cao hơn.
function minimax(cells, size, need, who, depth) {
  let best = -Infinity;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) continue;
    best = Math.max(best, moveValue(cells, size, need, i, who, depth));
  }
  return best === -Infinity ? 0 : best;
}

function moveValue(cells, size, need, i, who, depth) {
  cells[i] = who;
  const value = winLine(cells, size, need, i) ? 100 - depth : -minimax(cells, size, need, 3 - who, depth + 1);
  cells[i] = 0;
  return value;
}

function pickBest(moves, score, rand) {
  let best = -Infinity;
  let top = [];
  for (const i of moves) {
    const s = score(i);
    if (s > best) [best, top] = [s, [i]];
    else if (s === best) top.push(i);
  }
  return top[Math.floor(rand() * top.length)];
}

// Ô máy chọn cho bên đang đến lượt, hoặc null nếu ván đã xong. Không sửa state.
export function botMove(state, rand = Math.random) {
  if (state.winner) return null;
  const { size, need, turn: me } = state;
  const foe = 3 - me;
  const cells = state.cells.slice();
  if (size === 3) {
    const empty = cells.flatMap((v, i) => (v ? [] : [i]));
    return pickBest(empty, (i) => moveValue(cells, size, need, i, me, 0), rand);
  }
  const moves = candidates(cells, size);
  const value = (i) => shape(cells, size, need, i, me);
  for (const who of [me, foe]) { // thắng ngay, không thì chặn chỗ đối phương thắng ngay
    const now = moves.filter((i) => wins(cells, size, need, i, who));
    if (now.length) return pickBest(now, value, rand);
  }
  const mine = moves.filter((i) => forks(cells, size, need, i, me)); // tạo thế hai đầu thắng
  if (mine.length) return pickBest(mine, value, rand);
  const threats = moves.filter((i) => forks(cells, size, need, i, foe)); // ví dụ ba mở của đối phương
  if (!threats.length) return pickBest(moves, value, rand);
  const left = new Map(moves.map((i) => {
    cells[i] = me;
    const n = threats.filter((j) => j !== i && forks(cells, size, need, j, foe)).length;
    cells[i] = 0;
    return [i, n];
  }));
  const fewest = Math.min(...left.values());
  return pickBest(moves.filter((i) => left.get(i) === fewest), value, rand);
}
