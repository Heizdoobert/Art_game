import test from 'node:test';
import assert from 'node:assert/strict';
import { planRooms } from '../server/matchmaker.js';

// ages: tuổi tính bằng giây, id = 1, 2, ...
const NOW = 1_000_000;
const q = (...ages) => ages.map((age, i) => ({ id: i + 1, since: NOW - age * 1000 }));
const blocks = (...pairs) => (a, b) => pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
const none = () => false;
const plan = (waiting, isBlocked = none) => planRooms(waiting, NOW, isBlocked);
const wait = { rooms: [], saved: [] };
const rooms = (...r) => ({ rooms: r, saved: [] });
const sizes = (r) => r.rooms.map((x) => x.length);

test('bảng ví dụ: 1 người', () => {
  assert.deepEqual(plan(q(11.999)), wait);
  assert.deepEqual(plan(q(12)), { rooms: [], saved: [1] });
  assert.deepEqual(plan(q(11, 0)), rooms([1, 2])); // có người đến trước 12s
});

test('bảng ví dụ: 2, 3, 4, 5, 7 người', () => {
  assert.deepEqual(plan(q(7.999, 4.999)), wait);
  assert.deepEqual(plan(q(8, 5)), rooms([1, 2]));
  assert.deepEqual(plan(q(10, 0)), rooms([1, 2]));
  assert.deepEqual(plan(q(4.999, 1.999, 0.999)), wait);
  assert.deepEqual(plan(q(5, 2, 1)), rooms([1, 2, 3]));
  assert.deepEqual(plan(q(6, 3, 0)), rooms([1, 2, 3]));
  assert.deepEqual(plan(q(0, 0, 0, 0)), rooms([1, 2, 3, 4]));
  assert.deepEqual(plan(q(0, 0, 0, 0, 0)), rooms([1, 2, 3], [4, 5]));
  assert.deepEqual(plan(q(0, 0, 0, 0, 0, 0, 0)), rooms([1, 2, 3, 4], [5, 6, 7]));
});

test('mốc 5, 8, 12 giây: ngay trước, đúng, sau', () => {
  for (const [age, ok] of [[4.999, false], [5, true], [5.001, true]]) {
    assert.equal(plan(q(age, 0, 0)).rooms.length, ok ? 1 : 0, `3 người, ${age}s`);
  }
  for (const [age, ok] of [[7.999, false], [8, true], [8.001, true]]) {
    assert.equal(plan(q(age, 0)).rooms.length, ok ? 1 : 0, `2 người, ${age}s`);
  }
  for (const [age, ok] of [[11.999, false], [12, true], [12.001, true]]) {
    assert.deepEqual(plan(q(age)).saved, ok ? [1] : [], `1 người, ${age}s`);
  }
});

test('ưu tiên người chờ lâu, hòa thì theo id; không phụ thuộc thứ tự đầu vào', () => {
  const w = q(1, 1, 9, 1, 1);
  assert.deepEqual(plan(w), rooms([3, 1, 2], [4, 5]));
  assert.deepEqual(plan([...w].reverse()), plan(w));
});

test('2 đến 40 người: phòng 2..4, ít phòng nhất, chia đều, không ai dư', () => {
  for (let n = 2; n <= 40; n++) {
    const r = plan(q(...Array(n).fill(9)));
    const s = sizes(r);
    assert.equal(s.length, Math.ceil(n / 4), `n=${n}`);
    assert.equal(s.reduce((a, b) => a + b), n);
    assert.ok(Math.min(...s) >= 2 && Math.max(...s) <= 4 && Math.max(...s) - Math.min(...s) <= 1, `n=${n}: ${s}`);
    assert.deepEqual(r.rooms.flat(), Array.from({ length: n }, (_, i) => i + 1));
  }
});

test('2 người chặn nhau: mỗi người một nửa đã lưu khi đủ tuổi của mình', () => {
  const b = blocks([1, 2]);
  assert.deepEqual(plan(q(11.999, 9), b), wait);
  assert.deepEqual(plan(q(12, 9), b), { rooms: [], saved: [1] });
  assert.deepEqual(plan(q(15, 12), b), { rooms: [], saved: [1, 2] });
});

test('ghép người thật được ưu tiên khi trùng nhịp với mốc nửa đã lưu', () => {
  assert.deepEqual(plan(q(12, 0)), rooms([1, 2]));
  assert.deepEqual(plan(q(20, 0, 0), blocks([1, 2])), rooms([1, 3]));
  assert.deepEqual(plan(q(12, 0, 0), blocks([1, 2], [1, 3])), { rooms: [[2, 3]], saved: [1] });
});

test('4 người không chơi chung được hết: chạy ngay với người hợp, còn lại chờ', () => {
  assert.deepEqual(plan(q(0, 0, 0, 0), blocks([1, 4])), rooms([1, 2], [4, 3]));
  assert.deepEqual(plan(q(0, 0, 0, 0), blocks([1, 4], [2, 4], [3, 4])), rooms([1, 2, 3]));
  assert.deepEqual(plan(q(0, 0, 0, 0), blocks([1, 2], [3, 4])), rooms([1, 3], [2, 4]));
  const all = blocks([1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]);
  assert.deepEqual(plan(q(0, 0, 0, 0), all), wait);
});

test('người bị chặn với tất cả không làm lệch cách chia phòng', () => {
  const b = blocks([1, 2], [1, 3], [1, 4], [1, 5]);
  assert.deepEqual(plan(q(3, 2, 2, 2, 2), b), rooms([2, 3, 4, 5]));
});

test('sửa: người dư vào phòng còn chỗ, hết chỗ thì rút để ghép cặp', () => {
  // chia [1, 2, 3], còn 4 và 5 chặn nhau: 4 vào phòng còn chỗ, 5 rút 3 ra
  assert.deepEqual(plan(q(5, 4, 3, 2, 1), blocks([4, 5])), rooms([1, 2, 4], [5, 3]));
  // 4, 5, 6 chặn nhau từng đôi: mỗi người một phòng
  assert.deepEqual(plan(q(9, 8, 7, 6, 5, 4), blocks([4, 5], [4, 6], [5, 6])), rooms([1, 4], [5, 3], [6, 2]));
});

test('sửa: lấy người mới nhất hợp từ phòng >= 3 để ghép cặp', () => {
  // 4 bị chặn với 1, 2: không vào được phòng [1, 2, 3], nên rút 3
  assert.deepEqual(plan(q(9, 8, 7, 6), blocks([4, 1], [4, 2])), rooms([1, 2], [4, 3]));
});

test('sửa: xét lại người dư sau khi phòng thay đổi', () => {
  // 4 chỉ hợp với 1; lúc đầu phòng [1, 2] không rút được, 5 vào phòng đó rồi mới rút 1
  const b = blocks([4, 2], [4, 3], [4, 5], [3, 1], [3, 2], [5, 3]);
  assert.deepEqual(plan(q(9, 8, 7, 6, 5), b), { rooms: [[2, 5], [4, 1]], saved: [] });
});

test('không hỏi isBlocked thừa', () => {
  const never = () => assert.fail('không được hỏi');
  plan(q(12), never);
  plan(q(7, 0), never);
  const asked = [];
  plan(q(...Array(9).fill(9)), (a, b) => asked.push([a, b].sort().join()) && (a + b) % 3 === 0);
  assert.equal(new Set(asked).size, asked.length);
});

test('bất biến trên nhiều hàng đợi và đồ thị chặn giả ngẫu nhiên', () => {
  let seed = 1;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 3000; run++) {
    const n = Math.floor(rand() * 41);
    const density = rand();
    const waiting = Array.from({ length: n }, (_, i) => Object.freeze({ id: i + 1, since: NOW - Math.floor(rand() * 16) * 1000 }));
    Object.freeze(waiting);
    const graph = new Set();
    for (let a = 1; a <= n; a++) for (let b = a + 1; b <= n; b++) if (rand() < density) graph.add(`${a},${b}`);
    const isBlocked = (a, b) => graph.has(a < b ? `${a},${b}` : `${b},${a}`);
    const before = JSON.stringify(waiting);

    const r = planRooms(waiting, NOW, isBlocked);
    const msg = `run ${run}`;
    const matched = r.rooms.flat();
    const used = [...matched, ...r.saved];
    assert.equal(new Set(used).size, used.length, msg);
    assert.equal(JSON.stringify(waiting), before, msg);
    for (const room of r.rooms) {
      assert.ok(room.length >= 2 && room.length <= 4, msg);
      for (const a of room) for (const b of room) assert.ok(a === b || !isBlocked(a, b), msg);
    }
    const age = (id) => NOW - waiting[id - 1].since;
    for (const id of r.saved) assert.ok(age(id) >= 12_000, msg);
    // Không bỏ sót: khi đã tới mốc, người dư không ghép được với nhau cũng không vào được phòng còn chỗ.
    const oldest = Math.max(...waiting.map((p) => NOW - p.since));
    if (n >= 2 && oldest >= [0, 0, 8000, 5000, 0][Math.min(n, 4)]) {
      const left = waiting.map((p) => p.id).filter((id) => !matched.includes(id));
      for (const a of left) {
        for (const b of left) assert.ok(a === b || isBlocked(a, b), msg);
        for (const room of r.rooms) assert.ok(room.length === 4 || room.some((b) => isBlocked(a, b)), msg);
        assert.equal(r.saved.includes(a), age(a) >= 12_000, msg);
      }
    }
  }
});
