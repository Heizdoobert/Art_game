import test from 'node:test';
import assert from 'node:assert/strict';
import { drawPiece } from '../shared/render.js';
import { COLORS, BRUSHES } from '../shared/palette.js';
import { MAX_STROKE_POINTS, MAX_POINTS, MAX_OPS, OVERFLOW } from '../shared/config.js';
import { isOps } from '../shared/ops.js';
import { createPad } from '../web/draw.js';

// Context giả: ghi lại lệnh và thuộc tính theo thứ tự.
function fakeContext() {
  const log = [];
  const ctx = new Proxy({}, {
    get: (_, name) => (...args) => log.push([name, ...args]),
    set: (_, name, value) => (log.push([`=${name}`, value]), true),
  });
  return { ctx, log };
}

test('drawPiece: cắt theo mảnh, tô giấy, vẽ từ góc mảnh, trả lại trạng thái', () => {
  const { ctx, log } = fakeContext();
  drawPiece(ctx, [{ c: 2, w: 1, p: [0, 0, 10, 20, 30, 20] }], { x: 100, y: 50, w: 200, h: 300 });
  assert.deepEqual(log, [
    ['save'], ['beginPath'], ['rect', 100, 50, 200, 300], ['clip'],
    ['=fillStyle', COLORS[0]], ['fillRect', 100, 50, 200, 300], ['translate', 100, 50],
    ['=lineCap', 'round'], ['=lineJoin', 'round'],
    ['beginPath'], ['=strokeStyle', COLORS[2]], ['=lineWidth', BRUSHES[1]],
    ['moveTo', 0, 0], ['quadraticCurveTo', 10, 20, 20, 20], ['lineTo', 30, 20], ['stroke'],
    ['restore'],
  ]);
});

test('drawPiece: một điểm là chấm tròn; bỏ mọi nét trước lần xóa cuối; tẩy là màu giấy', () => {
  const { ctx, log } = fakeContext();
  const ops = [{ c: 1, w: 0, p: [1, 1, 2, 2] }, { clear: 1 }, { c: 3, w: 3, p: [5, 6] }, { c: 0, w: 2, p: [0, 0, 9, 9] }];
  drawPiece(ctx, ops, { x: 0, y: 0, w: 10, h: 10 });
  const names = log.map(([n]) => n);
  assert.equal(names.filter((n) => n === 'stroke').length, 1);
  assert.deepEqual(log.find(([n]) => n === 'arc').slice(1, 4), [5, 6, BRUSHES[3] / 2]);
  assert.deepEqual(log.findLast(([n]) => n === '=strokeStyle'), ['=strokeStyle', COLORS[0]]);
});

// Canvas giả: hộp CSS 720x1080 cho mảnh 1440x2160, tức 1 px = 2 đơn vị.
function setup(box = { left: 10, top: 20, width: 720, height: 1080 }) {
  const canvas = new EventTarget();
  Object.assign(canvas, {
    style: {}, width: 0, height: 0,
    // không ghi log: các test dài vẽ lại hàng nghìn lần
    getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }),
    getBoundingClientRect: () => box,
  });
  const sent = [];
  const pad = createPad(canvas, { layout: 2, onSend: (m) => sent.push(m) });
  let now = 0;
  // x, y là đơn vị mảnh
  const fire = (type, x, y, { id = 1, gap = 10 } = {}) => {
    const e = new Event(type, { cancelable: true });
    const scale = Math.min(box.width / 1440, box.height / 2160);
    const at = (now += gap);
    Object.defineProperties(e, {
      pointerId: { value: id }, button: { value: 0 }, timeStamp: { value: at },
      clientX: { value: box.left + (box.width - 1440 * scale) / 2 + x * scale },
      clientY: { value: box.top + (box.height - 2160 * scale) / 2 + y * scale },
    });
    canvas.dispatchEvent(e);
  };
  const line = (points) => {
    fire('pointerdown', ...points[0]);
    for (const p of points.slice(1)) fire('pointermove', ...p);
    fire('pointerup', ...points.at(-1));
  };
  return { canvas, pad, sent, fire, line, box };
}

test('pad: tọa độ đúng khi đổi cỡ, khung giữ tỉ lệ, tràn bị kẹp', (t) => {
  const { pad, line, fire, box } = setup();
  t.after(() => pad.destroy());
  line([[100, 200], [300, 400]]);
  Object.assign(box, { width: 1000, height: 540 }); // hộp bè ngang: khung nằm giữa
  line([[100, 200], [300, 400]]);
  fire('pointerdown', -100, 5); // phần thừa ngoài khung
  line([[5, 5], [9000, -9000]]);
  assert.deepEqual(pad.getOps().map((op) => op.p), [
    [100, 200, 300, 400], [100, 200, 300, 400], [5, 5, 1440 + OVERFLOW, -OVERFLOW],
  ]);
});

test('pad: ngón thứ hai bị bỏ qua, pointercancel giữ nét và nhả bút', (t) => {
  const { pad, fire, sent } = setup();
  t.after(() => pad.destroy());
  fire('pointerdown', 10, 10);
  fire('pointerdown', 500, 500, { id: 2 });
  fire('pointermove', 600, 600, { id: 2 });
  fire('pointerup', 600, 600, { id: 2 });
  fire('pointermove', 20, 20);
  fire('pointercancel', 999, 999);
  fire('pointermove', 30, 30);
  assert.deepEqual(pad.getOps(), [{ c: 1, w: 1, p: [10, 10, 20, 20] }]);
  assert.deepEqual(sent, [{ t: 'draw.set', i: 0, op: pad.getOps()[0] }]);
  fire('pointerdown', 40, 40, { id: 3 });
  assert.equal(pad.getOps().length, 2);
});

test('pad: tối đa 125 điểm/giây, điểm nhấc bút vẫn được giữ', (t) => {
  const { pad, fire } = setup();
  t.after(() => pad.destroy());
  fire('pointerdown', 0, 0);
  for (let i = 1; i <= 100; i++) fire('pointermove', i, 0, { gap: 2 }); // 500 điểm/giây
  fire('pointerup', 200, 0, { gap: 1 });
  const { p } = pad.getOps()[0];
  assert.ok(p.length / 2 <= 27, `${p.length / 2}`);
  assert.equal(p.at(-2), 200);
});

test('pad: nét dài tự tách không hở, undo cả cụm; giới hạn tổng điểm', (t) => {
  const { pad, fire, sent } = setup();
  t.after(() => pad.destroy());
  const drag = (n) => {
    fire('pointerdown', 0, 0);
    for (let i = 1; i < n; i++) fire('pointermove', i % 1000, Math.floor(i / 1000) * 10 + 2);
    fire('pointerup', (n - 1) % 1000, Math.floor((n - 1) / 1000) * 10 + 2);
  };
  drag(2500);
  let ops = pad.getOps();
  assert.equal(ops.length, 3);
  assert.equal(ops[0].p.length, MAX_STROKE_POINTS * 2);
  for (const i of [1, 2]) assert.deepEqual(ops[i].p.slice(0, 2), ops[i - 1].p.slice(-2));
  assert.ok(isOps(ops, 2));
  assert.deepEqual(sent.at(-1), { t: 'draw.set', i: 2, op: ops[2] });
  pad.undo();
  assert.deepEqual(pad.getOps(), []);
  assert.deepEqual(sent.at(-1), { t: 'draw.trim', n: 0 });

  drag(MAX_POINTS + 500);
  ops = pad.getOps();
  assert.equal(ops.reduce((n, op) => n + op.p.length / 2, 0), MAX_POINTS);
  assert.ok(isOps(ops, 2));
  fire('pointerdown', 5, 5); // đã đầy
  assert.equal(pad.getOps().length, ops.length);
});

test('pad: tối đa số op', (t) => {
  const { pad, line } = setup();
  t.after(() => pad.destroy());
  for (let i = 0; i < MAX_OPS + 5; i++) line([[i, i]]);
  assert.equal(pad.getOps().length, MAX_OPS);
});

test('pad: xóa hết undo được; nạp lại, gửi đồng bộ, khóa', (t) => {
  const { pad, line, fire, sent } = setup();
  t.after(() => pad.destroy());
  pad.clear(); // khung trống: không làm gì
  assert.equal(sent.length, 0);
  pad.setColor(4);
  pad.setBrush(3);
  line([[1, 1], [2, 2]]);
  pad.clear();
  pad.clear();
  assert.deepEqual(sent.at(-1), { t: 'draw.set', i: 1, op: { clear: 1 } });
  pad.undo();
  assert.deepEqual(sent.at(-1), { t: 'draw.trim', n: 1 });

  const saved = pad.getOps();
  const count = sent.length;
  pad.load([]);
  pad.load(saved);
  assert.equal(sent.length, count);
  assert.deepEqual(pad.getOps(), [{ c: 4, w: 3, p: [1, 1, 2, 2] }]);
  pad.sync();
  assert.deepEqual(sent.at(-1), { t: 'draw.sync', ops: saved });

  fire('pointerdown', 7, 7);
  pad.lock(); // chốt nét đang vẽ
  assert.deepEqual(sent.at(-1), { t: 'draw.set', i: 1, op: { c: 4, w: 3, p: [7, 7] } });
  const locked = sent.length;
  line([[9, 9]]);
  pad.undo();
  pad.clear();
  assert.equal(sent.length, locked);
  assert.equal(pad.getOps().length, 2);
  pad.unlock();
  line([[9, 9]]);
  assert.equal(pad.getOps().length, 3);
});

test('pad: nét đang vẽ được gửi mỗi 250 ms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { pad, fire, sent } = setup();
  t.after(() => pad.destroy());
  fire('pointerdown', 1, 1);
  fire('pointermove', 2, 2);
  t.mock.timers.tick(249);
  assert.equal(sent.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(sent, [{ t: 'draw.set', i: 0, op: { c: 1, w: 1, p: [1, 1, 2, 2] } }]);
  t.mock.timers.tick(1000);
  assert.equal(sent.length, 1);
  fire('pointermove', 3, 3);
  t.mock.timers.tick(250);
  assert.equal(sent[1].op.p.length, 6);
});
