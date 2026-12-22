import { MAX_OPS, MAX_STROKE_POINTS, MAX_POINTS, OVERFLOW, POINTS_PER_SECOND, SEND_EVERY_MS } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { cleanOps } from '../shared/ops.js';
import { drawPiece } from '../shared/render.js';

const MIN_GAP_MS = 1000 / POINTS_PER_SECOND;
const MAX_P = MAX_STROKE_POINTS * 2;

// Khung vẽ một mảnh. Không biết gì về mạng: thay đổi được báo qua onSend dưới dạng
// {t:'draw.set', i, op} | {t:'draw.trim', n} | {t:'draw.sync', ops}; tầng mạng tự thêm `round`.
// CSS chỉ cần đặt chiều rộng cho canvas (không padding, không border); tỉ lệ luôn được giữ.
export function createPad(canvas, { layout, onSend = () => {} }) {
  const { w: pw, h: ph } = LAYOUTS[layout].pieces[0];
  const ctx = canvas.getContext('2d');
  const abort = new AbortController();
  let ops = [];
  let color = 1;
  let brush = 1;
  let locked = false;
  let total = 0; // số điểm trong ops
  let stroke = null; // { id, op, at }: nét đang vẽ, op === ops.at(-1)
  let timer = null; // đang hẹn gửi nét dở
  let frame = null;

  Object.assign(canvas.style, {
    aspectRatio: `${pw} / ${ph}`, touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none',
  });

  // Khung đúng tỉ lệ, canh giữa hộp CSS (px CSS).
  function fit() {
    const r = canvas.getBoundingClientRect();
    const scale = Math.min(r.width / pw, r.height / ph);
    return { r, scale, ox: (r.width - pw * scale) / 2, oy: (r.height - ph * scale) / 2 };
  }

  function paint() {
    frame = null;
    const { r, scale, ox, oy } = fit();
    const dpr = globalThis.devicePixelRatio || 1;
    const width = Math.round(r.width * dpr);
    const height = Math.round(r.height * dpr);
    if (!width || !height) return; // đang ẩn, ResizeObserver sẽ gọi lại
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);
    drawPiece(ctx, ops, { x: 0, y: 0, w: pw, h: ph });
  }

  function repaint() {
    if (!globalThis.requestAnimationFrame) paint();
    else frame ??= requestAnimationFrame(paint);
  }

  const recount = () => { total = ops.reduce((n, op) => n + (op.p ? op.p.length / 2 : 0), 0); };

  function sendSet(i) {
    const op = ops[i];
    onSend({ t: 'draw.set', i, op: op.p ? { c: op.c, w: op.w, p: op.p.slice() } : { clear: 1 } });
  }

  // Gửi ngay nét đang chờ.
  function flush() {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    sendSet(ops.length - 1);
  }

  const schedule = () => { timer ??= setTimeout(flush, SEND_EVERY_MS); };

  // Tọa độ mảnh tại con trỏ.
  function point(e, f) {
    const clamp = (v, max) => Math.min(max + OVERFLOW, Math.max(-OVERFLOW, Math.round(v)));
    return [clamp((e.clientX - f.r.left - f.ox) / f.scale, pw), clamp((e.clientY - f.r.top - f.oy) / f.scale, ph)];
  }

  // `last`: điểm lúc nhấc bút; nếu đến quá sớm thì thay điểm cuối thay vì thêm.
  function add(x, y, at, last = false) {
    let { p } = stroke.op;
    if (p.at(-2) === x && p.at(-1) === y) return;
    if (at - stroke.at < MIN_GAP_MS) {
      if (last && p.length > 2) p.splice(-2, 2, x, y);
      if (!last || p.length > 2) return schedule();
    }
    if (p.length >= MAX_P) {
      // Nét quá dài: tách, nét mới bắt đầu từ điểm cuối nét cũ nên không hở.
      if (ops.length >= MAX_OPS || total + 2 > MAX_POINTS) return;
      flush();
      p = p.slice(-2);
      stroke.op = { c: stroke.op.c, w: stroke.op.w, p };
      ops.push(stroke.op);
      total++;
    }
    if (total >= MAX_POINTS) return;
    p.push(x, y);
    total++;
    stroke.at = at;
    schedule();
  }

  function endStroke() {
    if (!stroke) return;
    stroke = null;
    clearTimeout(timer);
    timer = null;
    sendSet(ops.length - 1);
  }

  function down(e) {
    // Đang có nét thì bỏ qua ngón thứ hai.
    if (locked || stroke || e.button !== 0) return;
    e.preventDefault();
    const f = fit();
    const [x, y] = point(e, f);
    if (x < 0 || y < 0 || x > pw || y > ph) return; // phần thừa ngoài khung
    if (ops.length >= MAX_OPS || total >= MAX_POINTS) return;
    canvas.setPointerCapture?.(e.pointerId);
    stroke = { id: e.pointerId, op: { c: color, w: brush, p: [x, y] }, at: e.timeStamp };
    ops.push(stroke.op);
    total++;
    schedule();
    repaint();
  }

  function move(e) {
    if (e.pointerId !== stroke?.id) return;
    const f = fit();
    const events = e.getCoalescedEvents?.() ?? [];
    for (const c of events.length ? events : [e]) add(...point(c, f), c.timeStamp);
    repaint();
  }

  // pointercancel và mất capture: giữ phần đã vẽ, không lấy tọa độ của sự kiện.
  function end(e) {
    if (e.pointerId !== stroke?.id) return;
    if (e.type === 'pointerup') add(...point(e, fit()), e.timeStamp, true);
    endStroke();
    repaint();
  }

  const { signal } = abort;
  canvas.addEventListener('pointerdown', down, { signal });
  canvas.addEventListener('pointermove', move, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, end, { signal });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal }); // nhấn giữ trên cảm ứng
  globalThis.addEventListener?.('resize', repaint, { signal }); // đổi zoom, đổi màn hình
  const observer = globalThis.ResizeObserver && new ResizeObserver(repaint);
  observer?.observe(canvas);
  repaint();

  return {
    setColor(c) { color = c; },
    setBrush(w) { brush = w; },

    undo() {
      if (locked) return;
      endStroke();
      if (!ops.length) return;
      // Nét dài bị tách thì undo cả cụm.
      let n = ops.length - 1;
      for (; n > 0; n--) {
        const a = ops[n - 1];
        const b = ops[n];
        if (!(a.p?.length === MAX_P && b.p && a.c === b.c && a.w === b.w && a.p.at(-2) === b.p[0] && a.p.at(-1) === b.p[1])) break;
      }
      ops.length = n;
      recount();
      onSend({ t: 'draw.trim', n });
      repaint();
    },

    clear() {
      if (locked) return;
      endStroke();
      if (!ops.length || ops.at(-1).clear || ops.length >= MAX_OPS) return;
      ops.push({ clear: 1 });
      sendSet(ops.length - 1);
      repaint();
    },

    // Khôi phục nét đã có (tải lại trang). Không gửi gì.
    load(raw) {
      stroke = null;
      clearTimeout(timer);
      timer = null;
      ops = cleanOps(structuredClone(raw), layout);
      recount();
      repaint();
    },

    getOps: () => structuredClone(ops),
    // Gửi lại cả mảnh: sau khi nối lại hoặc khi server trả bad_op.
    sync() { onSend({ t: 'draw.sync', ops: structuredClone(ops) }); },

    // Khóa lúc hết giờ: chốt và gửi nét đang vẽ trước, rồi tầng mạng gửi draw.final.
    lock() { endStroke(); locked = true; repaint(); },
    unlock() { locked = false; },

    destroy() {
      abort.abort();
      observer?.disconnect();
      clearTimeout(timer);
      if (frame !== null) cancelAnimationFrame(frame);
    },
  };
}
