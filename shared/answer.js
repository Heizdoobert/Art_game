// So đáp án cho chế độ Vẽ & đoán. Chạy cả trong Node lẫn trình duyệt.
import { TOPICS } from './config.js';

const MAX_INPUT = 400; // đủ cho MAX_GUESS_LENGTH ký tự ở dạng NFD

export function normalize(text) {
  return String(text).toLowerCase().normalize('NFD')
    .replace(/[\p{M}'’]/gu, '').replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Loại từ: phải xét khi còn dấu, để "cải" không bị coi là "cái".
const CLASSIFIER = /^(con|cái|cai|chiếc|chiec) (?=.)/;
// Từ đệm người đoán gõ quanh đáp án: "là con mèo hả", "a cat".
const FILLER = /^((là|la|a|an|the) )+(?=.)|( (hả|ha|à|a|nhỉ|nhi|phải không|phai khong))+$/g;
const clean = (text) => String(text).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}'’]+/gu, ' ').trim();

// Từng tiếng: chữ không dấu, và các dấu đã gõ.
const syllables = (t) => t.split(' ')
  .map((s) => ({ base: normalize(s), marks: s.normalize('NFD').match(/[\p{M}đ]/gu) ?? [] }))
  .filter((s) => s.base);
const plain = (form) => form.map((s) => s.base).join(' ');

function parse(t) {
  const forms = [t, t.replace(CLASSIFIER, ''), t.replace(/^(trái|trai) /, 'quả ')].map(syllables); // trái = quả
  return { core: plain(forms[1]), forms };
}
const accepted = (word) => [word.vi, word.en, ...(word.also ?? [])].map((a) => parse(clean(a)));

// Mọi đáp án được nhận, viết liền không dấu.
export const plainAnswers = (word) => [...new Set(accepted(word).flatMap((a) => a.forms.map((f) => plain(f).replaceAll(' ', ''))))];

// Thiếu dấu thì được, dấu đã gõ thì phải có trong cùng tiếng của đáp án: "đẹp" không phải "dép".
const marksFit = (guess, answer) => guess.every((s, i) => s.marks.every((m) => answer[i].marks.includes(m)));

// Levenshtein, O(n*m) với n, m đã bị chặn độ dài.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

// Chỉ so phần không có loại từ, độ dài tính theo chữ cái.
function isNear(guess, answer) {
  const letters = answer.replaceAll(' ', '').length;
  const max = letters >= 8 ? 2 : letters >= 4 ? 1 : 0;
  return max > 0 && Math.abs(answer.length - guess.length) <= max && distance(guess, answer) <= max;
}

export function judge(text, word) {
  if (typeof text !== 'string' || text.length > MAX_INPUT) return 'wrong';
  const t = clean(text);
  const guesses = [t, t.replace(FILLER, '')].map(parse).filter((g) => g.core);
  const answers = accepted(word);
  let result = 'wrong';
  for (const guess of guesses) {
    for (const answer of answers) {
      for (const g of guess.forms) {
        for (const a of answer.forms) {
          if (plain(g) !== plain(a)) continue;
          if (marksFit(g, a)) return 'right';
          result = 'close';
        }
      }
      if (isNear(guess.core, answer.core)) result = 'close';
    }
  }
  return result;
}

export function maskOf({ vi, en }) {
  const count = (s) => s.normalize('NFC').split(' ').map((w) => w.match(/[\p{L}\p{N}]/gu)?.length ?? 0);
  return { vi: count(vi), en: count(en) };
}

const isAnswer = (v) =>
  typeof v === 'string' && v.length <= 40 && v === v.normalize('NFC') &&
  /^[\p{L}\p{N}'-]+( [\p{L}\p{N}'-]+)*$/u.test(v);
const isName = (v) => isAnswer(v) && v.split(' ').length <= 3;

// data/words.json: [{ id, topic, vi, en, also? }]. Trả danh sách lỗi, rỗng là hợp lệ.
export function wordErrors(data) {
  if (!Array.isArray(data)) return ['words: phải là mảng'];
  const errors = [];
  const ids = new Set();
  data.forEach((w, i) => {
    const ok = w !== null && typeof w === 'object' && !Array.isArray(w) &&
      Object.keys(w).every((k) => ['id', 'topic', 'vi', 'en', 'also'].includes(k)) &&
      typeof w.id === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(w.id) &&
      TOPICS.includes(w.topic) && isName(w.vi) && isName(w.en) &&
      (w.also === undefined || (Array.isArray(w.also) && w.also.length > 0 && w.also.every(isAnswer)));
    if (!ok) errors.push(`words[${i}]: sai định dạng`);
    else if (ids.has(w.id)) errors.push(`words[${i}]: trùng id ${w.id}`);
    else ids.add(w.id);
  });
  return errors;
}
