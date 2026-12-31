import { MAX_OPS, MAX_STROKE_POINTS, MAX_POINTS, OVERFLOW, HALF_MIN_STROKES, HALF_MIN_POINTS } from './config.js';
import { LAYOUTS } from './layouts.js';
import { COLORS, BRUSHES } from './palette.js';

const intIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Mọi mảnh trong một layout cùng cỡ, nên chỉ cần layout. Trường lạ bị từ chối.
export function isOp(op, layout) {
  if (op === null || typeof op !== 'object' || Array.isArray(op)) return false;
  const keys = Object.keys(op);
  if (keys.length === 1) return keys[0] === 'clear' && op.clear === 1;
  if (keys.length !== 3 || !['c', 'w', 'p'].every((k) => Object.hasOwn(op, k))) return false;
  const { c, w, p } = op;
  if (!intIn(c, 0, COLORS.length - 1) || !intIn(w, 0, BRUSHES.length - 1)) return false;
  if (!Array.isArray(p) || p.length < 2 || p.length % 2 || p.length > MAX_STROKE_POINTS * 2) return false;
  const size = LAYOUTS[layout].pieces[0];
  return p.every((v, i) => intIn(v, -OVERFLOW, (i % 2 ? size.h : size.w) + OVERFLOW));
}

const points = (ops) => ops.reduce((n, op) => n + (op.p ? op.p.length / 2 : 0), 0);

// draw.set: ghi đè op thứ i hoặc nối vào cuối. Trả false và giữ nguyên `ops` nếu không hợp lệ.
// Tham số thứ 5 là total hiện tại của `ops`, dùng bởi cleanOps; bỏ đó thì tính points(ops) lần.
export function setOp(ops, i, op, layout, _total) {
  if (!intIn(i, 0, Math.min(ops.length, MAX_OPS - 1)) || !isOp(op, layout)) return false;
  const replaced = i < ops.length ? points([ops[i]]) : 0;
  const total = _total !== undefined ? _total : points(ops);
  if (total - replaced + points([op]) > MAX_POINTS) return false;
  ops[i] = op;
  return true;
}

// draw.sync: giữ các op hợp lệ, bỏ op sai hoặc vượt giới hạn.
export function cleanOps(raw, layout) {
  const ops = [];
  let total = 0;
  if (Array.isArray(raw)) for (const op of raw) {
    // i === ops.length, so setOp appends: check becomes total + op points <= MAX_POINTS.
    if (setOp(ops, ops.length, op, layout, total)) total += op.p ? op.p.length / 2 : 0;
  }
  return ops;
}

export const isOps = (raw, layout) => Array.isArray(raw) && cleanOps(raw, layout).length === raw.length;

// Chỉ tính phần còn nhìn thấy: sau lần xóa hết cuối cùng, không tính nét tẩy.
export function isSavableHalf(ops) {
  const strokes = ops.slice(ops.findLastIndex((op) => op.clear) + 1).filter((op) => op.c !== 0);
  return strokes.length >= HALF_MIN_STROKES && points(strokes) >= HALF_MIN_POINTS;
}
