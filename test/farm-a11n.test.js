import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FARM_TEXT } from '../web/farm-text.js';
import { STR } from '../web/i18n.js';
import { FARM_PHASES, FARM_STATUSES } from '../shared/farm.js';
import { FARM_CROPS, FARM_SEASON_SCORE_MULT } from '../shared/config.js';

const read = (name) => readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
const farmSrc = read('farm.js');
const indexHtml = read('index.html');

// Key coverage: every t('key') in farm.js must exist in vi AND en.
// Skip dynamic 'crop.' prefix used in t('crop.' + var).
test('farm: mọi khóa t() trong farm.js có trong farm-text.js cả hai ngôn ngữ', () => {
  const keys = [...farmSrc.matchAll(/\bt\('([\w.]+)'\)/g)].map((m) => m[1]).filter((k) => k !== 'crop.');
  assert.ok(keys.length >= 5, 'expected literal t() keys in farm.js');
  for (const key of keys) {
    assert.ok(FARM_TEXT.vi[key], `missing vi key: ${key}`);
    assert.ok(FARM_TEXT.en[key], `missing en key: ${key}`);
  }
});
