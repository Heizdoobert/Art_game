import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { promptErrors, seedHalfErrors } from '../shared/protocol.js';
import { isSavableHalf } from '../shared/ops.js';
import { LAYOUTS } from '../shared/layouts.js';
import { BRUSHES } from '../shared/palette.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const prompts = load('prompts');
const halves = load('seed-halves');

test('đề bài: hợp lệ, ít nhất 60 đề, mỗi layout ít nhất 25, không trùng câu', () => {
  assert.deepEqual(promptErrors(prompts), []);
  assert.ok(prompts.length >= 60);
  for (const layout of [2, 3, 4]) assert.ok(prompts.filter((p) => p.layouts.includes(layout)).length >= 25, `layout ${layout}`);
  for (const lang of ['vi', 'en']) assert.equal(new Set(prompts.map((p) => p[lang].toLowerCase())).size, prompts.length, lang);
});

test('nửa mẫu: 12 nửa hợp lệ, 6 đề đủ trái và phải', () => {
  assert.deepEqual(seedHalfErrors(halves, prompts), []);
  assert.equal(halves.length, 12);
  assert.equal(new Set(halves.map((h) => h.prompt)).size, 6);
});

test('nửa mẫu: đủ nội dung và chạm mép giữa để nửa kia nối vào', () => {
  const { w } = LAYOUTS[2].pieces[0];
  for (const { prompt, side, ops } of halves) {
    assert.ok(isSavableHalf(ops), `${prompt}/${side}`);
    const reaches = ops.some((op) => op.p.some((x, i) => i % 2 === 0 && (side ? x <= BRUSHES[op.w] / 2 : x >= w - BRUSHES[op.w] / 2)));
    assert.ok(reaches, `${prompt}/${side} không chạm mép`);
  }
});
