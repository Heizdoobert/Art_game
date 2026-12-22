// Dựng bức tranh ghép. Canvas vẽ đúng cỡ bảng (1 đơn vị = 1 px) rồi để CSS thu nhỏ.
//
// .pic[data-layout][data-stage=playing|done] (--n)
//   canvas.pic-full                          tranh liền, hiện khi done, cũng là nguồn PNG
//   .pc[data-seat][data-kind][data-me] (--i --x --y --w --h)
//     .in > canvas                           một mảnh, để theme làm chuyển động
//     i.cover, i.deco.deco-1, i.deco.deco-2  để trống cho theme
//     span.pc-label                          đã gỡ, đã rời, nửa đã lưu
//   i.overlay                                phủ cả tranh, cho thanh chia của theme
import { LAYOUTS } from '../shared/layouts.js';
import { drawPiece } from '../shared/render.js';
import { say } from './i18n.js';

const MAX_PLAY_MS = 6_000;
const LABELS = { removed: 'kind.removed', left: 'kind.left', saved: 'savedTag', seed: 'seedTag' };

const el = (tag, className, parent) => parent.appendChild(Object.assign(document.createElement(tag), { className }));

const canvas = (w, h, className, parent) => {
  const c = el('canvas', className, parent);
  Object.assign(c, { width: w, height: h });
  c.setAttribute('aria-hidden', 'true');
  return c;
};

export function showPicture(pic, message, { animate = false } = {}) {
  const { layout, pieces, seat: mine } = message;
  const board = LAYOUTS[layout];
  pic.replaceChildren();
  pic.dataset.layout = layout;
  pic.style.setProperty('--n', layout);
  pic.style.setProperty('--ratio', board.w / board.h);
  const full = canvas(board.w, board.h, 'pic-full', pic);
  const ctx = full.getContext('2d');
  pieces.forEach((piece, i) => {
    const rect = board.pieces[i];
    drawPiece(ctx, piece.ops, rect);
    const box = el('div', 'pc', pic);
    Object.assign(box.dataset, { seat: piece.seat, kind: piece.kind });
    if (i === mine) box.dataset.me = '';
    const percent = { x: rect.x / board.w, y: rect.y / board.h, w: rect.w / board.w, h: rect.h / board.h };
    for (const [k, v] of Object.entries(percent)) box.style.setProperty(`--${k}`, `${v * 100}%`);
    box.style.setProperty('--i', i);
    drawPiece(canvas(rect.w, rect.h, '', el('div', 'in', box)).getContext('2d'), piece.ops, { x: 0, y: 0, w: rect.w, h: rect.h });
    for (const name of ['cover', 'deco deco-1', 'deco deco-2']) el('i', name, box).setAttribute('aria-hidden', 'true');
    if (LABELS[piece.kind]) {
      const label = el('span', 'pc-label', box);
      say(label, LABELS[piece.kind]);
    }
  });
  el('i', 'overlay', pic).setAttribute('aria-hidden', 'true');
  play(pic, animate);
  return full;
}

// Theme đặt animation cho [data-stage=playing]; chờ đúng các animation đó rồi chuyển sang done.
function play(pic, animate) {
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pic.dataset.stage = 'done';
    return;
  }
  pic.dataset.stage = 'playing';
  const marker = pic.firstChild; // đổi tranh giữa chừng thì bỏ qua
  const running = pic.parentElement.getAnimations({ subtree: true })
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
  const cap = new Promise((done) => setTimeout(done, MAX_PLAY_MS));
  Promise.race([Promise.allSettled(running.map((a) => a.finished)), cap]).then(() => {
    if (pic.firstChild === marker) pic.dataset.stage = 'done';
  });
}

export function toPng(full) {
  return new Promise((resolve) => full.toBlob(resolve, 'image/png'));
}
