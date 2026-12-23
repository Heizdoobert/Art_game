// Gợi ý của một lượt: tính hết khi chọn từ, giữ ở server, đưa dần từng bước.
import { GUESS_HINTS, LANGS } from '../shared/config.js';
import { normalize, plainAnswers } from '../shared/answer.js';
import { shuffle } from './party.js';

const CLASSIFIER = /^(con|cái|quả|cây|chiếc) /;

// Các chữ sẽ hiện, theo thứ tự hiện: [số thứ tự chữ cái, chữ]. Tối đa nửa số chữ, và tối đa nửa của mỗi đáp án
// nằm trong đó, để không bao giờ hiện trọn "mèo" của "con mèo". Từ chỉ loại dùng sau cùng.
function lettersOf(text, answers, random) {
  const chars = text.normalize('NFC').match(/[\p{L}\p{N}]/gu);
  const flat = chars.map(normalize).join('');
  const spans = [];
  for (const a of answers) {
    for (let at = flat.indexOf(a); at >= 0; at = flat.indexOf(a, at + 1)) {
      spans.push({ from: at, to: at + a.length, left: Math.floor(a.length / 2) });
    }
  }
  const skip = CLASSIFIER.exec(text)?.[1].length ?? 0;
  const order = shuffle([...chars.keys()], random).sort((a, b) => (a < skip) - (b < skip));
  const out = [];
  for (const i of order) {
    const inside = spans.filter((s) => i >= s.from && i < s.to);
    if (inside.some((s) => s.left === 0)) continue; // cả đáp án cũng là một span
    inside.forEach((s) => { s.left--; });
    out.push([i, chars[i]]);
  }
  return { out, half: Math.floor(chars.length / 2) };
}

// Phần tử `step` là những gì được thấy sau bước đó, 0 đến GUESS_HINTS.
export function hintsOf(word, random) {
  const answers = plainAnswers(word);
  const letters = LANGS.map((lang) => [lang, lettersOf(word[lang], answers, random)]);
  return Array.from({ length: GUESS_HINTS + 1 }, (_, step) => ({
    step,
    topic: step ? word.topic : null,
    ...Object.fromEntries(letters.map(([lang, { out, half }]) =>
      [lang, out.slice(0, Math.round((Math.max(0, step - 1) / (GUESS_HINTS - 1)) * half))])),
  }));
}
