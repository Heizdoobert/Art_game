// So đáp án cho chế độ Vẽ & đoán. Chạy cả trong Node lẫn trình duyệt.
const MAX_INPUT = 200; // đủ cho 40 ký tự ở dạng NFD hoặc 40 emoji

export function normalize(text) {
  return String(text).toLowerCase().normalize('NFD')
    .replace(/[\p{M}'’]/gu, '').replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Loại từ: phải xét khi còn dấu, để "cải" không bị coi là "cái".
const CLASSIFIER = /^(con|cái|cai|chiếc|chiec) (?=.)/;
function parse(text) {
  const t = String(text).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}'’]+/gu, ' ').trim();
  const full = normalize(t);
  const core = normalize(t.replace(CLASSIFIER, ''));
  const forms = [full, core];
  if (/^(trái|trai) /.test(t)) forms.push(`qua${full.slice(4)}`); // trái = quả
  return { core, forms };
}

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

export function judge(text, word) {
  if (typeof text !== 'string' || text.length > MAX_INPUT) return 'wrong';
  const guess = parse(text);
  if (!guess.core) return 'wrong';
  const answers = [word.vi, word.en, ...(word.also ?? [])].map(parse);
  if (answers.some((a) => a.forms.some((f) => guess.forms.includes(f)))) return 'right';
  // "gần đúng" chỉ so phần không có loại từ, độ dài tính theo chữ cái
  const close = answers.some(({ core }) => {
    const letters = core.replaceAll(' ', '').length;
    const max = letters >= 8 ? 2 : letters >= 4 ? 1 : 0;
    return max > 0 && Math.abs(core.length - guess.core.length) <= max && distance(guess.core, core) <= max;
  });
  return close ? 'close' : 'wrong';
}

export function maskOf({ vi, en }) {
  const count = (s) => s.normalize('NFC').split(' ').map((w) => w.match(/[\p{L}\p{N}]/gu)?.length ?? 0);
  return { vi: count(vi), en: count(en) };
}

const isAnswer = (v) =>
  typeof v === 'string' && v.length <= 40 && v === v.normalize('NFC') &&
  /^[\p{L}\p{N}'-]+( [\p{L}\p{N}'-]+)*$/u.test(v);
const isName = (v) => isAnswer(v) && v.split(' ').length <= 3;

// data/words.json: [{ id, vi, en, also? }]. Trả danh sách lỗi, rỗng là hợp lệ.
export function wordErrors(data) {
  if (!Array.isArray(data)) return ['words: phải là mảng'];
  const errors = [];
  const ids = new Set();
  data.forEach((w, i) => {
    const ok = w !== null && typeof w === 'object' && !Array.isArray(w) &&
      Object.keys(w).every((k) => ['id', 'vi', 'en', 'also'].includes(k)) &&
      typeof w.id === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(w.id) &&
      isName(w.vi) && isName(w.en) &&
      (w.also === undefined || (Array.isArray(w.also) && w.also.length > 0 && w.also.every(isAnswer)));
    if (!ok) errors.push(`words[${i}]: sai định dạng`);
    else if (ids.has(w.id)) errors.push(`words[${i}]: trùng id ${w.id}`);
    else ids.add(w.id);
  });
  return errors;
}
