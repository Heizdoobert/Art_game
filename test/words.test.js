import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judge, maskOf, normalize, wordErrors } from '../shared/answer.js';

const words = JSON.parse(readFileSync(new URL('../data/words.json', import.meta.url), 'utf8'));
const answers = (w) => [w.vi, w.en, ...(w.also ?? [])];
const find = (id) => words.find((w) => w.id === id);

test('định dạng', () => {
  assert.deepEqual(wordErrors(words), []);
  assert.ok(words.length >= 170);
});

test('wordErrors bắt lỗi', () => {
  assert.equal(wordErrors({}).length, 1);
  const ok = { id: 'a', topic: 'animal', vi: 'mèo', en: 'cat' };
  for (const bad of [null, {}, { ...ok, x: 1 }, { ...ok, topic: 'x' }, { ...ok, topic: undefined }, { ...ok, id: 'A b' }, { ...ok, vi: ' mèo' },
    { ...ok, vi: 'mèo'.normalize('NFD') }, { ...ok, en: 'a b c d' }, { ...ok, also: [] }, { ...ok, also: [1] }]) {
    assert.equal(wordErrors([bad]).length, 1, JSON.stringify(bad));
  }
  assert.equal(wordErrors([ok, ok]).length, 1);
});

// Trùng nhau sau khi bỏ dấu thì được (mỗi lượt chỉ có một từ), còn dấu thì phải khác.
test('không mục nào trùng đáp án (còn dấu, bỏ loại từ)', () => {
  const owner = new Map();
  const clashes = [];
  for (const w of words) {
    for (const a of answers(w)) {
      const full = a.normalize('NFC').toLowerCase();
      for (const key of [full, full.replace(/^(con|cái|chiếc) /, '').replace(/^trái /, 'quả ')]) {
        if (owner.has(key) && owner.get(key) !== w.id) clashes.push(`${key}: ${owner.get(key)} / ${w.id}`);
        owner.set(key, w.id);
      }
    }
  }
  assert.deepEqual(clashes, []);
});

// Mọi cách gõ được chấp nhận: có/không dấu, NFD, hoa, thừa khoảng trắng và dấu câu, thêm/bớt loại từ.
const variants = (a) => {
  const bare = a.replace(/^(con|cái|chiếc) /, '');
  return [a, a.normalize('NFD'), a.toUpperCase(), normalize(a), `  ${a.replaceAll(' ', '   ')} !`,
    bare, `con ${bare}`, `cái ${bare}`, `chiếc ${bare}`, normalize(`cái ${bare}`)];
};

test('mỗi đáp án đúng cho mục của nó', () => {
  const bad = [];
  for (const w of words) {
    for (const a of answers(w)) {
      for (const v of variants(a)) if (judge(v, w) !== 'right') bad.push(`${w.id} !~ ${v}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('đáp án của mục khác hẳn thì không đúng', () => {
  for (const [guess, id] of [['chó', 'cat'], ['con bò', 'chicken'], ['horse', 'house'], ['cây cầu', 'cyclo']]) {
    assert.notEqual(judge(guess, find(id)), 'right', guess);
  }
  assert.equal(judge('dừa', find('coconut-tree')), 'right');
  assert.equal(judge('trái dừa', find('coconut-tree')), 'right');
});

test('đ, trái/quả, dấu nháy', () => {
  assert.equal(normalize('  Đôi   ĐŨA!! '), 'doi dua');
  assert.equal(judge('doi dua', find('chopsticks')), 'right');
  assert.equal(judge('trái táo', find('apple')), 'right');
  assert.equal(judge('trai xoai', find('mango')), 'right');
  assert.equal(judge('birds nest', find('birds-nest')), 'right');
  assert.equal(judge('bird’s nest', find('birds-nest')), 'right');
});

test('gần đúng và sai', () => {
  assert.equal(judge('hors', find('horse')), 'close');
  assert.equal(judge('buterfly', find('butterfly')), 'close');
  assert.equal(judge('buterfy', find('butterfly')), 'close');
  assert.equal(judge('butefy', find('butterfly')), 'wrong');
  assert.equal(judge('horsess', find('horse')), 'wrong');
  assert.equal(judge('cot', find('cat')), 'wrong'); // ngắn: không có 'close'
  assert.equal(judge('con cá', find('chicken')), 'wrong');
  assert.equal(judge('con gì', find('cow')), 'wrong'); // loại từ không tính vào độ dài
  assert.equal(judge('con', find('cat')), 'wrong');
});

test('dấu: gõ thiếu thì đúng, gõ dấu không có trong tiếng đó thì chỉ gần đúng', () => {
  for (const [id, text] of [['sandals', 'dep'], ['sandals', 'dép'], ['sandals', 'đôi dep'], ['crab', 'cua'], ['chair', 'ghê'], ['chair', 'ghe'], ['bat', 'bat']]) {
    assert.equal(judge(text, find(id)), 'right', text);
  }
  for (const [id, text] of [['sandals', 'đẹp'], ['strawberry', 'đâu'], ['crab', 'cửa'], ['umbrella', 'ồ'], ['table', 'bạn'], ['bat', 'bát'], ['bamboo', 'trẻ'], ['cat', 'cón meo']]) {
    assert.equal(judge(text, find(id)), 'close', text);
  }
});

test('từ đệm quanh đáp án thì vẫn đúng', () => {
  for (const s of ['a cat', 'The cat!', 'là con mèo', 'là mèo hả?', 'la meo ha', 'mèo à', 'con mèo nhỉ', 'mèo phải không', 'là a cat hả']) assert.equal(judge(s, find('cat')), 'right', s);
  assert.equal(judge('an apple', find('apple')), 'right');
  assert.equal(judge('là đẹp hả', find('sandals')), 'close');
  for (const s of ['lá mèo', 'thấy con mèo', 'là', 'a', 'là hả']) assert.notEqual(judge(s, find('cat')), 'right', s);
});

test('đầu vào độc hại', () => {
  const w = find('cat');
  for (const s of ['', '   ', '!!!', '😀'.repeat(40), '\u0301'.repeat(40), `meo${' '.repeat(1000)}`, 'a'.repeat(1e6), null, undefined, 5, {}]) {
    assert.equal(judge(s, w), 'wrong');
  }
  assert.equal(judge('me\u0300\u0301\u0302o', w), 'close'); // dấu kết hợp thừa
});

test('mask', () => {
  assert.deepEqual(maskOf({ vi: 'con ếch', en: 'frog' }), { vi: [3, 3], en: [4] });
  assert.deepEqual(maskOf({ vi: 'ghế'.normalize('NFD'), en: "bird's nest" }), { vi: [3], en: [5, 4] });
  assert.deepEqual(maskOf(find('t-shirt')), { vi: [2, 4], en: [6] });
});
