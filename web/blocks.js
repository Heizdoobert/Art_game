// Giao diện trò "Lát Sân". Luật ở shared/blocks.js. DOM dựng một lần rồi chỉ sửa tại chỗ để không mất focus.
import { HAND, PIECES, SIZE, canPlace, fits, newGame, place } from '../shared/blocks.js';
import { say, t, translate } from './i18n.js';

const BEST = 'blocks-best';
const DRAG_AFTER = 8; // px: dưới ngưỡng này là chạm, không phải kéo
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const button = (className, key) => {
  const el = make('button', { type: 'button', className });
  if (key) say(el, key);
  return el;
};
const label = (el, text) => el.setAttribute('aria-label', text);
const clamp = (v, max) => Math.min(Math.max(v, 0), max);

function loadBest() {
  try {
    const n = Number(localStorage.getItem(BEST));
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch { return 0; } // chế độ riêng tư
}
function saveBest(n) {
  try { localStorage.setItem(BEST, String(n)); } catch { /* chế độ riêng tư */ }
}

// Vẽ hình một mảng bằng các ô nhỏ. style đặt qua CSSOM nên CSP không chặn.
function shapeEl(item) {
  const p = PIECES[item.piece];
  const box = make('span', { className: 'blk-shape' });
  box.setAttribute('aria-hidden', 'true');
  box.style.setProperty('--cols', p.cols);
  box.style.setProperty('--rows', p.rows);
  for (const [r, c] of p.cells) {
    const i = make('i', { className: 'blk-mini' });
    i.dataset.tile = item.tile;
    i.style.gridRow = r + 1;
    i.style.gridColumn = c + 1;
    box.append(i);
  }
  return box;
}

export function createBlocks({ root, show, announce, back }) {
  let state = null;
  let best = loadBest();
  let record = false;
  let picked = null; // ô tay đang chọn
  let cursor = { r: 4, c: 4 }; // ô neo cho bàn phím và chuột
  let hover = false; // đang hiện bản xem trước ở cursor
  let drag = null;
  let suppressClick = false;
  let flashTimer = null;
  let armTimer = null;
  let armedAt = 0;

  // --- DOM ---

  const backBtn = button('btn blk-small', 'blkBack');
  const title = make('h1', { className: 'title', tabIndex: -1 });
  say(title, 'blkName');
  const newBtn = button('btn blk-small', 'blkNew');
  const scoreNum = make('b', { className: 'blk-score' });
  const bestNum = make('b', { className: 'blk-best' });
  const scoreName = make('span');
  const bestName = make('span');
  say(scoreName, 'blkScore');
  say(bestName, 'blkBest');

  const board = make('div', { className: 'blk-board' });
  board.setAttribute('role', 'grid');
  const cells = [];
  for (let r = 0; r < SIZE; r++) {
    const row = make('div', { className: 'blk-row' });
    row.setAttribute('role', 'row');
    for (let c = 0; c < SIZE; c++) {
      const cell = button('blk-cell');
      cell.setAttribute('role', 'gridcell');
      cell.tabIndex = -1;
      cell.dataset.r = r;
      cell.dataset.c = c;
      cells.push(cell);
      row.append(cell);
    }
    board.append(row);
  }

  const msg = make('p', { className: 'blk-msg' });
  const slots = Array.from({ length: HAND }, () => button('blk-slot'));
  const hand = make('div', { className: 'blk-hand' }, ...slots);
  hand.setAttribute('role', 'group');
  const overTitle = make('h2');
  const overScore = make('p');
  const againBtn = button('btn primary', 'blkAgain');
  const over = make('div', { className: 'blk-over', hidden: true }, make('div', {}, overTitle, overScore), againBtn);
  const ghost = make('div', { className: 'blk-ghost', hidden: true });
  ghost.setAttribute('aria-hidden', 'true');

  root.append(
    make('div', { className: 'blk-head' }, backBtn, title, newBtn),
    make('p', { className: 'blk-scores' },
      make('span', {}, scoreName, ' ', scoreNum), make('span', {}, bestName, ' ', bestNum)),
    make('div', { className: 'blk-fit' }, board),
    msg,
    make('div', { className: 'blk-foot' }, hand, over),
    ghost,
  );

  // --- Vẽ ---

  const item = (slot) => (slot === null ? null : state.hand[slot]);

  // Góc trên trái khi neo mảng ở ô (r, c): mảng nằm quanh ô đó và không tràn khỏi sân.
  function originAt(piece, r, c) {
    const p = PIECES[piece];
    return {
      r: clamp(r - Math.floor((p.rows - 1) / 2), SIZE - p.rows),
      c: clamp(c - Math.floor((p.cols - 1) / 2), SIZE - p.cols),
    };
  }

  function preview() {
    const chosen = item(picked);
    if (!chosen || state.over) return null;
    if (drag?.active) return drag.target;
    return hover ? originAt(chosen.piece, cursor.r, cursor.c) : null;
  }

  function paintBoard() {
    const chosen = item(picked);
    const where = preview();
    const marked = new Map();
    if (where) {
      const mark = canPlace(state.cells, chosen.piece, where.r, where.c) ? 'ok' : 'no';
      for (const [r, c] of PIECES[chosen.piece].cells) marked.set((where.r + r) * SIZE + where.c + c, mark);
    }
    cells.forEach((cell, i) => {
      const r = Math.floor(i / SIZE);
      const c = i % SIZE;
      if (state.cells[i]) cell.dataset.tile = state.cells[i];
      else delete cell.dataset.tile;
      if (marked.has(i)) cell.dataset.preview = marked.get(i);
      else delete cell.dataset.preview;
      let what = t(state.cells[i] ? 'blkFilled' : 'blkEmpty');
      if (chosen && !state.over) {
        const o = originAt(chosen.piece, r, c);
        what += `, ${t(canPlace(state.cells, chosen.piece, o.r, o.c) ? 'blkFitsHere' : 'blkNoFitHere')}`;
      }
      label(cell, t('blkCell', { r: r + 1, c: c + 1, what }));
      cell.tabIndex = r === cursor.r && c === cursor.c ? 0 : -1;
    });
  }

  function describe(slot) {
    const h = state.hand[slot];
    if (!h) return t('blkUsed', { n: slot + 1 });
    const p = PIECES[h.piece];
    const layout = Array.from({ length: p.rows }, (_, r) => t('blkRow', {
      r: r + 1,
      list: p.cells.filter((cell) => cell[0] === r).map((cell) => cell[1] + 1).join(' '),
    })).join('; ');
    const text = t('blkPiece', { n: slot + 1, shape: t(`blkShape.${p.shape}`), count: p.cells.length, layout });
    return fits(state.cells, h.piece) ? text : `${text}, ${t('blkNoRoom')}`;
  }

  function paintHand() {
    slots.forEach((slot, i) => {
      const h = state.hand[i];
      // Chỉ thay hình khi mảng đổi, để không cắt ngang pointer đang giữ.
      const key = h ? `${h.piece}.${h.tile}` : '';
      if (slot.dataset.key !== key) {
        slot.dataset.key = key;
        slot.replaceChildren(...(h ? [shapeEl(h)] : []));
      }
      slot.disabled = !h || state.over;
      slot.setAttribute('aria-pressed', String(picked === i));
      slot.toggleAttribute('data-stuck', !!h && !fits(state.cells, h.piece));
      slot.toggleAttribute('data-dragging', drag?.active === true && drag.slot === i);
      label(slot, describe(i));
    });
  }

  function paintOver() {
    hand.hidden = state.over;
    over.hidden = !state.over;
    if (!state.over) return;
    say(overTitle, record ? 'blkRecord' : 'blkOver');
    say(overScore, 'blkFinal', { score: state.score, lines: state.lines });
  }

  function paint() {
    scoreNum.textContent = state.score;
    bestNum.textContent = best;
    paintHand();
    paintBoard();
    paintOver();
  }

  function render() {
    if (!state) return;
    translate(root);
    label(board, t('blkBoard'));
    label(hand, t('blkHand'));
    paint();
  }

  // --- Hành động ---

  function disarm() {
    clearTimeout(armTimer);
    armTimer = null;
    say(newBtn, 'blkNew');
  }

  function unflash() {
    clearTimeout(flashTimer);
    flashTimer = null;
    for (const cell of cells) delete cell.dataset.flash;
  }

  function start() {
    cancelDrag();
    disarm();
    unflash();
    state = newGame(Math.floor(Math.random() * 2 ** 32));
    record = false;
    picked = null;
    cursor = { r: 4, c: 4 };
    hover = false;
    say(msg, 'blkHint');
    render();
  }

  function tell(key, params) {
    say(msg, key, params);
    announce(t(key, params));
  }

  function pick(slot) {
    if (drag?.active || state.over || !state.hand[slot]) return;
    picked = slot;
    paint();
    say(msg, 'blkHold', { n: slot + 1 }); // chỉ tham số là số, để đổi ngôn ngữ không sót chữ cũ
    announce(t('blkPicked', { piece: describe(slot) }));
  }

  function unpick() {
    if (picked === null) return;
    picked = null;
    paint();
    tell('blkDropped');
  }

  // Đặt mảng đang chọn với góc trên trái ở `where`. `keys`: thao tác từ bàn phím.
  function commit(where, keys = false) {
    const out = where && place(state, picked, where.r, where.c);
    if (!out) {
      paint();
      tell('blkCantPlace');
      return;
    }
    const focused = root.contains(document.activeElement);
    state = out.state;
    // Bàn phím: cầm luôn mảng kế tiếp còn chỗ, khỏi phải bấm số lại.
    const next = keys ? state.hand.findIndex((h) => h && fits(state.cells, h.piece)) : -1;
    picked = next < 0 || state.over ? null : next;
    hover = keys && picked !== null;
    if (state.score > best) {
      best = state.score;
      record = true;
      saveBest(best);
    }
    unflash();
    if (out.cleared.length) {
      for (const i of out.cleared) cells[i].dataset.flash = '';
      flashTimer = setTimeout(unflash, 500);
    }
    paint();
    // Ô tay vừa dùng bị khóa nên focus có thể rơi mất: đưa về sân để phím 1 2 3 vẫn ăn.
    if (focused && !state.over && (!root.contains(document.activeElement) || document.activeElement.disabled)) cells[cursor.r * SIZE + cursor.c].focus({ preventScroll: true });
    const lines = out.rows.length + out.cols.length;
    const key = out.swept ? 'blkSwept' : lines ? 'blkCleared' : 'blkPlaced';
    const params = { n: out.gained, score: state.score, lines };
    say(msg, key, params);
    const said = [t(key, params)];
    if (state.over) {
      said.push(t(record ? 'blkRecord' : 'blkOver'), t('blkFinal', { score: state.score, lines: state.lines }));
      if (focused) againBtn.focus({ preventScroll: true });
    } else if (keys && picked !== null) said.push(t('blkPicked', { piece: describe(picked) }));
    announce(said.join(' ')); // một lần gọi: announce sau đè announce trước
  }

  function moveCursor(r, c) {
    cursor = { r: clamp(r, SIZE - 1), c: clamp(c, SIZE - 1) };
    hover = true;
    paintBoard();
    cells[cursor.r * SIZE + cursor.c].focus({ preventScroll: true });
  }

  // --- Kéo thả ---

  function cancelDrag() {
    if (!drag) return;
    const { el, id } = drag;
    drag = null;
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    ghost.hidden = true;
    ghost.replaceChildren();
    if (state) paint();
  }

  function dragTo(e) {
    const chosen = state.hand[drag.slot];
    const p = PIECES[chosen.piece];
    const rect = board.getBoundingClientRect();
    const size = cells[1].getBoundingClientRect().left - cells[0].getBoundingClientRect().left;
    const first = cells[0].getBoundingClientRect();
    const [w, h] = [p.cols * size, p.rows * size];
    const left = e.clientX - w / 2;
    // Cảm ứng: nhấc mảng lên trên ngón tay cho khỏi bị che.
    const top = e.pointerType === 'mouse' ? e.clientY - h / 2 : e.clientY - h - size * 0.8;
    ghost.style.setProperty('--cell', `${size}px`);
    ghost.style.transform = `translate(${left}px, ${top}px)`;
    const r = Math.round((top - first.top) / size);
    const c = Math.round((left - first.left) / size);
    const near = r >= -1 && c >= -1 && r <= SIZE - p.rows + 1 && c <= SIZE - p.cols + 1 && rect.width > 0;
    drag.target = near ? { r: clamp(r, SIZE - p.rows), c: clamp(c, SIZE - p.cols) } : null;
    paintBoard();
  }

  slots.forEach((slot, i) => {
    slot.addEventListener('pointerdown', (e) => {
      if (drag || e.button !== 0 || slot.disabled) return;
      suppressClick = false;
      drag = { slot: i, id: e.pointerId, el: slot, x: e.clientX, y: e.clientY, active: false, target: null };
      slot.setPointerCapture(e.pointerId);
    });
    slot.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      if (!drag.active) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_AFTER) return;
        drag.active = true;
        picked = i;
        ghost.replaceChildren(shapeEl(state.hand[i]));
        ghost.hidden = false;
        paintHand();
      }
      dragTo(e);
    });
    slot.addEventListener('pointerup', (e) => {
      if (drag?.id !== e.pointerId) return;
      if (!drag.active) { drag = null; return; } // chạm: để sự kiện click xử lý
      dragTo(e);
      const { target } = drag;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      cancelDrag();
      if (target) commit(target);
    });
    slot.addEventListener('pointercancel', cancelDrag);
    slot.addEventListener('click', (e) => {
      if (suppressClick) return;
      if (picked === i) { unpick(); return; }
      pick(i);
      if (e.detail === 0 && picked === i) moveCursor(cursor.r, cursor.c); // chọn bằng bàn phím: sang sân
    });
  });

  // --- Sân ---

  board.addEventListener('click', (e) => {
    const cell = e.target.closest('.blk-cell');
    if (!cell || state.over || drag?.active) return;
    const [r, c] = [Number(cell.dataset.r), Number(cell.dataset.c)];
    cursor = { r, c };
    const chosen = item(picked);
    if (!chosen) {
      paintBoard();
      tell('blkPickFirst');
      return;
    }
    hover = e.detail === 0; // chạm và chuột không để lại bản xem trước
    commit(originAt(chosen.piece, r, c), e.detail === 0);
  });
  board.addEventListener('focusin', (e) => {
    const cell = e.target.closest('.blk-cell');
    if (!cell?.matches(':focus-visible')) return;
    cursor = { r: Number(cell.dataset.r), c: Number(cell.dataset.c) };
    hover = true;
    paintBoard();
  });
  board.addEventListener('pointerover', (e) => {
    const cell = e.target.closest('.blk-cell');
    if (!cell || e.pointerType !== 'mouse') return;
    cursor = { r: Number(cell.dataset.r), c: Number(cell.dataset.c) };
    hover = true;
    paintBoard();
  });
  board.addEventListener('pointerleave', () => {
    hover = false;
    paintBoard();
  });

  const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  root.addEventListener('keydown', (e) => {
    if (!state || e.ctrlKey || e.metaKey || e.altKey) return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= HAND) {
      e.preventDefault();
      pick(n - 1);
      if (picked === n - 1) moveCursor(cursor.r, cursor.c);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      // Đang kéo mà hủy: nuốt luôn cú click đi kèm lúc nhả.
      if (drag?.active) {
        suppressClick = true;
        const release = () => {
          removeEventListener('pointerup', release);
          removeEventListener('pointercancel', release);
          setTimeout(() => { suppressClick = false; }, 0);
        };
        addEventListener('pointerup', release);
        addEventListener('pointercancel', release);
      }
      cancelDrag();
      unpick();
    } else if (ARROWS[e.key] && board.contains(e.target)) {
      e.preventDefault();
      moveCursor(cursor.r + ARROWS[e.key][0], cursor.c + ARROWS[e.key][1]);
    } else if ((e.key === 'Home' || e.key === 'End') && board.contains(e.target)) {
      e.preventDefault();
      moveCursor(cursor.r, e.key === 'Home' ? 0 : SIZE - 1);
    }
  });

  backBtn.addEventListener('click', () => {
    stop();
    back();
  });
  // Đang chơi dở thì bấm hai lần mới bỏ ván, tránh lỡ tay.
  newBtn.addEventListener('click', () => {
    if (state.moves && !state.over && !armTimer) {
      say(newBtn, 'blkSure');
      announce(t('blkSure'));
      armTimer = setTimeout(disarm, 3000);
      armedAt = performance.now();
      return;
    }
    // Bấm đúp không phải là xác nhận.
    if (armTimer && performance.now() - armedAt < 400) return;
    start();
  });
  againBtn.addEventListener('click', () => {
    start();
    slots[0].focus({ preventScroll: true });
  });

  function stop() {
    cancelDrag();
    disarm();
    unflash();
  }

  return {
    // Ván dở được giữ; hết ván thì mở ván mới.
    open() {
      if (!state || state.over) start();
      else render();
      show('blocks');
    },
    render,
    stop,
  };
}
