// Bản đồ 50 màn của chế độ Thoát nạn và số sao lưu ở máy (docs/escape-levels.md). Chơi một màn là việc của escape.js.
import { LEVELS } from '../shared/levels.js';
import { say } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const SAVED = 'escape-levels';

// Số sao các màn đã qua, liền từ màn 1. Muốn qua màn sau thì phải qua màn trước, nên gặp 0 hay ký tự lạ là hết phần dùng được.
export const readStars = (text) => [...(/^[1-3]*/.exec(text ?? '')[0])].slice(0, LEVELS.length).map(Number);
export const writeStars = (stars) => stars.join('').padEnd(LEVELS.length, '0');
// Màn chưa mở thì bỏ qua; màn đã qua thì chỉ ghi khi nhiều sao hơn.
export const addStars = (stars, n, got) => (n > stars.length + 1 ? stars
  : Object.assign([...stars], { [n - 1]: Math.max(got, stars[n - 1] ?? 0) }));

export const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);

export function createLevels({ show, play }) {
  let stars = [];
  const load = () => { try { stars = readStars(localStorage.getItem(SAVED)); } catch { /* chế độ riêng tư: chỉ nhớ đến khi đóng trang */ } };
  load();

  const newest = () => Math.min(LEVELS.length, stars.length + 1);
  const isOpen = (n) => n <= newest();

  const cells = LEVELS.map((_, i) => {
    const button = make('button', { type: 'button', onclick: () => play(i + 1) });
    button.append(make('b', { textContent: i + 1 }), make('span'));
    const li = make('li');
    li.append(button);
    return button;
  });
  $('#em-grid').append(...cells.map((b) => b.parentElement));

  function render() {
    cells.forEach((button, i) => {
      const n = i + 1;
      const got = stars[i] ?? 0;
      button.disabled = !isOpen(n);
      button.toggleAttribute('data-now', n === newest());
      button.lastChild.textContent = isOpen(n) ? starText(got) : '';
      if (isOpen(n)) say(button, 'lvlStars', { n, stars: got }, 'i18nLabel');
      else say(button, 'lvlLocked', { n }, 'i18nLabel');
    });
    say($('#em-total'), 'lvlTotal', { n: stars.reduce((a, b) => a + b, 0), of: LEVELS.length * 3 });
  }

  // Tab khác vừa ghi: đọc lại, để tab này không ghi đè bằng số cũ.
  addEventListener('storage', (e) => {
    if (e.key !== SAVED && e.key !== null) return;
    load();
    render();
  });
  render();

  return {
    isOpen,
    open() {
      render();
      show('emap');
      const now = cells[newest() - 1];
      now.scrollIntoView({ block: 'center' });
      now.focus({ preventScroll: true });
    },
    save(n, got) {
      stars = addStars(stars, n, got);
      try { localStorage.setItem(SAVED, writeStars(stars)); } catch { /* chế độ riêng tư */ }
    },
  };
}
