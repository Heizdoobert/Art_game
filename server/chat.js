// Khung chat của Vẽ & đoán và Thoát nạn: lọc chữ, giữ các mục cuối. Chữ vào đã qua parseClient nên dài tối đa MAX_GUESS_LENGTH.

import { FEED_KEEP } from '../shared/config.js';

export const keep = (list, item) => { if (list.push(item) > FEED_KEEP) list.shift(); };

// Tách thành từng chữ cái không dấu, kèm số thứ tự từ và các dấu của nó. Chữ và số liền nhau là hai từ.
function lettersOf(text) {
  const out = [];
  let word = 0;
  let kind = '';
  for (const ch of text.normalize('NFKD').toLowerCase()) {
    if (/\p{M}/u.test(ch)) {
      if (kind) out.at(-1).marks.push(ch);
    } else if (ch !== "'" && ch !== '’') {
      const next = /\p{L}/u.test(ch) ? 'L' : /\p{N}/u.test(ch) ? 'N' : '';
      if (next !== kind) word++;
      kind = next;
      if (kind) out.push(ch === 'đ' ? { c: 'd', word, marks: ['đ'] } : { c: ch, word, marks: [] });
    }
  }
  return out;
}

const LONG = 5; // đáp án từ chừng này chữ cái thì tìm cả bên trong một từ dính liền

// Các chữ cái của đáp án nằm liền nhau từ `start`, bỏ qua cách tách từ và chữ kéo dài ("mèooo").
function matchAt(text, start, answer) {
  const starts = start === 0 || text[start - 1].word !== text[start].word;
  if (!starts && answer.length < LONG) return false;
  let i = start;
  const repeated = () => i > start && text[i]?.c === text[i - 1].c && text[i].word === text[i - 1].word;
  const fits = new Map(); // từ của đáp án -> mọi dấu đã gõ đều là dấu của từ đó
  for (const a of answer) {
    while (text[i]?.c !== a.c && repeated()) i++;
    if (text[i]?.c !== a.c) return false;
    const own = answer.filter((b) => b.word === a.word).flatMap((b) => b.marks);
    fits.set(a.word, (fits.get(a.word) ?? true) && text[i].marks.every((m) => own.includes(m)));
    i++;
  }
  if (![...fits.values()].includes(true)) return false;
  while (repeated()) i++;
  const { word } = text[i - 1];
  const rest = text.slice(i).filter((l) => l.word === word).map((l) => l.c).join('');
  return (starts && ['', 's', 'es'].includes(rest)) || (answer.length >= LONG && text[start].word === word);
}

// Câu có chứa một đáp án, kể cả khi bị tách ("m è o") hay viết liền. Phải khớp trọn từ, nên "ca tô" không chứa "cat".
// Gõ thiếu dấu vẫn tính. Gõ dấu khác thì là từ khác ("đẹp" với "dép", "bạn" với "bàn").
// Đáp án nhiều tiếng thì chỉ cần một tiếng đúng dấu: thà giấu thừa "con mẻo" còn hơn để lộ.
export function hasAnswer(text, { vi, en, also = [] }) {
  const letters = lettersOf(text);
  return [vi, en, ...also].map(lettersOf)
    .some((answer) => letters.some((_, start) => matchAt(letters, start, answer)));
}

// Các mẫu không có hai phần lặp chồng nhau, nên thời gian tuyến tính.
const FORBIDDEN = [
  /:\/\/|(?<![\p{L}\p{N}])www\.|[^\s@]@[^\s@]/u,
  /[\p{L}\p{N}]\.(?:com|net|org|vn|io|info|xyz|link|site|online|app|dev|shop|club|top|biz|edu|gov|tk)(?![\p{L}\p{N}])/u,
  /[\p{L}\p{N}]\.[a-z]{2,}(?::\d+)?\/\S/u, // t.me/abc
  /\p{Nd}(?:[\s.()\p{Pd}]*\p{Nd}){7}/u,
];

// Liên kết, email, số điện thoại.
export function isForbidden(text) {
  const t = text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
  return FORBIDDEN.some((re) => re.test(t));
}
