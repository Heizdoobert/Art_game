import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHALLENGES } from '../shared/escape.js';
import { ERROR_CODES, ESCAPE_STATUSES, IDLE_REASONS, PEER_STATUSES, REPORT_REASONS } from '../shared/protocol.js';
import { GAME_NAME, TOPICS } from '../shared/config.js';
import { COLORS } from '../shared/palette.js';
import { LAYOUTS } from '../shared/layouts.js';
import { STR, pickLang, t } from '../web/i18n.js';
import { backoff, pickOffset } from '../web/net.js';

const read = (name) => readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();

test('hai ngôn ngữ cùng bộ khóa và cùng tham số', () => {
  assert.deepEqual(Object.keys(STR.en).sort(), Object.keys(STR.vi).sort());
  for (const [key, vi] of Object.entries(STR.vi)) {
    assert.ok(vi && STR.en[key], key);
    assert.equal(holes(STR.en[key]), holes(vi), key);
  }
});

test('mọi mã của giao thức đều có chữ', () => {
  const keys = [
    ...ERROR_CODES.map((c) => `error.${c}`), 'error.network',
    ...IDLE_REASONS.map((r) => `idle.${r}`),
    ...PEER_STATUSES.map((s) => `status.${s}`),
    ...['drawing', 'guessing', 'solved', 'offline', 'left'].map((s) => `gstatus.${s}`), // docs/guess-mode.md
    ...['cmd', 'how', 'keys', 'oops'].flatMap((p) => Object.keys(CHALLENGES).map((c) => `${p}.${c}`)), // docs/escape-mode.md
    ...ESCAPE_STATUSES.map((s) => `estatus.${s}`),
    ...[0, 1, 2, 3, 4, 5].map((n) => `cast.${n}`),
    ...TOPICS.map((id) => `topic.${id}`),
    ...REPORT_REASONS.map((r) => `reason.${r}`),
    ...COLORS.slice(1).map((_, i) => `color.${i + 1}`),
    ...Object.entries(LAYOUTS).flatMap(([n, l]) => l.pieces.map((_, i) => `pos.${n}.${i}`)),
    'blkName', 'blkWhy', ...['xo', 'caro'].flatMap((g) => [`duelName.${g}`, `duelWhy.${g}`]), // docs/local-games.md
  ];
  for (const key of keys) assert.ok(STR.vi[key], key);
});

test('khóa dùng trong HTML và JS đều tồn tại', () => {
  const used = [...read('index.html').matchAll(/data-i18n(?:-label|-placeholder)?="([^"]+)"/g)].map((m) => m[1]);
  for (const file of ['app.js', 'guess.js', 'chat.js', 'picture.js', 'reveal.js', 'escape.js', 'people.js', 'scenes.js', 'blocks.js', 'duel.js', 'farm.js', 'blocks-text.js']) {
    used.push(...[...read(file).matchAll(/(?:\bt|notify|goHome|showMessage)\('([\w.]+)'/g)].map((m) => m[1]));
    used.push(...[...read(file).matchAll(/say\([^'\n]*'([a-zA-Z][\w.]*)'(?=[,)])/g)].map((m) => m[1]));
  }
  // Filter out dynamic 'crop.' prefix used in t('crop.' + var) patterns
  const keys = used.filter((k) => k !== 'i18nLabel' && k !== 'crop.');
  for (const key of keys) assert.ok(STR.vi[key], key);
});

test('HTML không có script hay style inline (CSP)', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /\sstyle=|<style|\son\w+=|https?:\/\//);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
  for (const file of ['app.js', 'guess.js', 'chat.js', 'picture.js', 'reveal.js', 'i18n.js', 'escape.js', 'people.js', 'scenes.js', 'escape-text.js', 'blocks.js', 'duel.js', 'blocks-text.js', 'duel-text.js']) assert.doesNotMatch(read(file), /innerHTML|insertAdjacentHTML/);
});

test('tên game một chỗ, tên theme không lộ ra người chơi', () => {
  assert.ok(read('index.html').includes(`<title>${GAME_NAME}</title>`));
  for (const file of ['index.html', 'app.js', 'guess.js', 'chat.js', 'picture.js', 'i18n.js', 'escape.js', 'people.js', 'scenes.js', 'escape-text.js', 'blocks.js', 'duel.js', 'blocks-text.js', 'duel-text.js']) assert.doesNotMatch(read(file), /THEMES|Blinds Up|Paste Crew|Clack/);
});

test('ngôn ngữ mặc định và chữ lồng nhau', () => {
  assert.equal(pickLang(null, 'vi-VN'), 'vi');
  assert.equal(pickLang(null, 'fr'), 'en');
  assert.equal(pickLang('vi', 'en-US'), 'vi');
  assert.equal(t('yourPiece', { pos: '@pos.2.0' }), STR.en.yourPiece.replace('{pos}', STR.en['pos.2.0']));
});

test('tên người chơi không bị dịch như một khóa', () => {
  assert.equal(t('playerLeft', { who: '@pos.2.0' }), STR.en.playerLeft.replace('{who}', '@pos.2.0'));
});

test('đồng hồ lấy mẫu RTT nhỏ nhất; nối lại giãn dần, có trần', () => {
  assert.equal(pickOffset([{ rtt: 90, offset: 5 }, { rtt: 10, offset: 7 }, { rtt: 40, offset: 9 }]), 7);
  assert.equal(backoff(0, () => 0.5), 500);
  assert.equal(backoff(3, () => 0.5), 4000);
  assert.equal(backoff(20, () => 0.5), 10_000);
});
