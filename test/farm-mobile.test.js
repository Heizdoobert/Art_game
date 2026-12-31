// QA Q4 — Farm Mode mobile & responsive static checks (no DOM, no new deps).
// Passing tests lock in structure that must not regress; `{ todo }` tests assert
// the intended behavior and document known gaps (suite stays green, gaps listed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FARM_TILES_PER_ROW, FARM_GRID_TILES, FARM_MAX_PLAYERS } from '../shared/config.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const farmSrc = read('web/farm.js');
const htmlSrc = read('web/index.html');
const cssSrc = read('web/base.css');

// --- config constants (mini-map math basis) ---

test('farm grid constants: 10 tiles/row, 100 tiles/quadrant, 4 players', () => {
  assert.equal(FARM_TILES_PER_ROW, 10);
  assert.equal(FARM_GRID_TILES, 100);
  assert.equal(FARM_MAX_PLAYERS, 4);
  assert.equal(FARM_TILES_PER_ROW * FARM_TILES_PER_ROW, FARM_GRID_TILES);
});

// --- touch target sizes ---

test('TILE_SIZE_MOBILE >= 44px (WCAG/Apple min touch target)', () => {
  const m = farmSrc.match(/const TILE_SIZE_MOBILE = (\d+)/);
  assert.ok(m, 'TILE_SIZE_MOBILE constant missing');
  assert.ok(Number(m[1]) >= 44, `TILE_SIZE_MOBILE is ${m[1]}, expected >= 44`);
});

test('MINI_MAP_TILE_SIZE = 10 and quadrant = 10x10 tiles = 100px', () => {
  assert.match(farmSrc, /const MINI_MAP_TILE_SIZE = 10/);
  assert.match(farmSrc, /const quadrantSize = 10 \* miniTileSize/);
  assert.match(farmSrc, /const mapSize = quadrantSize \* 2/);
  assert.equal(10 * 10, 100); // 10 tiles * 10px, matches FARM_TILES_PER_ROW
});

test('mini-map quadrant offsets: (player%2)*q, floor(player/2)*q — 4 distinct corners', () => {
  assert.match(farmSrc, /const offsetX = \(player % 2\) \* quadrantSize/);
  assert.match(farmSrc, /const offsetY = Math\.floor\(player \/ 2\) \* quadrantSize/);
  const q = 10 * 10; // MINI_MAP_TILE_SIZE * tiles/row
  const map = q * 2;
  const seen = new Set();
  for (let player = 0; player < FARM_MAX_PLAYERS; player++) {
    const x = (player % 2) * q;
    const y = Math.floor(player / 2) * q;
    assert.ok(x >= 0 && x + q <= map && y >= 0 && y + q <= map, `quadrant ${player} overflows map`);
    seen.add(`${x},${y}`);
  }
  assert.equal(seen.size, 4, 'each seat must own a distinct quadrant');
});

test('mini-map reads global grid index player*FARM_GRID_TILES + i', () => {
  assert.match(farmSrc, /state\.grid\[player \* FARM_GRID_TILES \+ i\]/);
});

test('mini-map player indicator: 4 distinct seat colors + dot drawn', () => {
  const m = farmSrc.match(/const playerColors = \[([^\]]+)\]/);
  assert.ok(m, 'playerColors missing');
  const colors = m[1].split(',').map((s) => s.trim());
  assert.equal(colors.length, FARM_MAX_PLAYERS);
  assert.equal(new Set(colors).size, FARM_MAX_PLAYERS, 'seat colors must be distinct');
  assert.match(farmSrc, /ctx\.arc\(startX \+ offsetX \+ 10, startY \+ offsetY \+ 10, 5/);
});

// --- touch events ---

test('canvas has touchstart/touchend/touchcancel listeners', () => {
  for (const ev of ['touchstart', 'touchend', 'touchcancel']) {
    assert.match(farmSrc, new RegExp(`canvas\\.addEventListener\\('${ev}'`), `missing ${ev} listener`);
  }
});

test('long-press watering uses 500ms timer', () => {
  assert.match(farmSrc, /\}, 500\);/, '500ms long-press timer missing');
  assert.match(farmSrc, /farm\.water/);
});

test('tile index from pointer coords is clamped to grid', () => {
  const clamps = farmSrc.match(/Math\.max\(0, Math\.min\(cols - 1, Math\.floor\([xy] \/ tileSize\)\)\)/g) || [];
  assert.equal(clamps.length, 2, 'tileX and tileY must both be clamped');
});

// --- viewport / resize ---

test('index.html has mobile viewport meta', () => {
  const m = htmlSrc.match(/<meta name="viewport" content="([^"]+)">/);
  assert.ok(m, 'viewport meta missing');
  assert.match(m[1], /width=device-width/);
  assert.match(m[1], /initial-scale=1/);
});

test('farm canvas re-renders via ResizeObserver', () => {
  assert.match(farmSrc, /new ResizeObserver\(\(\) => \{\s*drawGrid\(\);\s*\}\)\.observe\(canvas\)/);
});

test('no per-frame render loop (no requestAnimationFrame in farm.js)', () => {
  assert.ok(!farmSrc.includes('requestAnimationFrame'), 'farm.js must not run a rAF loop');
});

test('harvest-all button meets 44px min touch target via .btn', () => {
  const m = cssSrc.match(/\.btn \{[^}]*min-height: (\d+)px/);
  assert.ok(m, '.btn min-height missing');
  assert.ok(Number(m[1]) >= 44);
  assert.match(htmlSrc, /id="harvest-all"[^>]*class="btn primary"|class="btn primary" id="harvest-all"/);
});

// ===========================================================================
// Known gaps — intended behavior asserted below FAILS today (todo = documented
// gap, does not fail the suite). See /home/alexheiz/.opencode/plan/qa-mobile.md
// ===========================================================================

test('GAP 1: drawGrid shows the current player quadrant (seat-offset tiles)', { todo: 'drawGrid hardcodes tiles 0..99 (seat 0) — farm.js:95-96,113-115,451-453' }, () => {
  assert.ok(/state\.seat \* FARM_GRID_TILES/.test(farmSrc), 'grid render must offset tiles by the player seat');
});

test('GAP 2: farm .cv gets --ratio so the canvas fills the stage (not 150x150)', { todo: 'farm.js never sets --ratio; base.css:333 var(--ratio) invalid -> canvas collapses' }, () => {
  assert.ok(/setProperty\('--ratio'/.test(farmSrc), 'farm.js must set --ratio like guess.js:210 / relay.js:46');
});

test('GAP 3: touchstart calls preventDefault (no synthetic-mouse double fire)', { todo: 'touchstart/touchend lack preventDefault — farm.js:472-474' }, () => {
  const block = farmSrc.slice(farmSrc.indexOf("addEventListener('touchstart'"));
  assert.ok(/preventDefault/.test(block.slice(0, 400)), 'touchstart must preventDefault');
});

test('GAP 4: touchmove cancels the long-press timer', { todo: 'no touchmove listener — drag after long-press still waters' }, () => {
  assert.ok(/addEventListener\('touchmove'/.test(farmSrc), 'touchmove must clear pressTimer');
});

test('GAP 5: press/touch listeners registered once, not inside handleCanvasClick', { todo: 'listeners re-added on every click (farm.js:457-475) -> N water msgs per long-press' }, () => {
  const clickFn = farmSrc.slice(farmSrc.indexOf('function handleCanvasClick'), farmSrc.indexOf('function renderPeers'));
  assert.ok(!clickFn.includes("addEventListener('touchstart'"), 'touch listeners belong in setup, not the click handler');
});

test('GAP 6: farm canvas suppresses scroll/zoom (touch-action)', { todo: 'base.css:29 covers button,label only; canvas is touch-action:auto' }, () => {
  assert.ok(/touch-action/.test(cssSrc.match(/[^{}]*canvas[^{}]*\{[^}]*\}/g)?.join('\n') ?? ''), 'farm canvas needs touch-action CSS');
});

test('GAP 7: crop selector options are >= 44px touch targets', { todo: 'no CSS for .crop-selector/.crop-option — native radios ~13px' }, () => {
  assert.ok(/\.crop-option[^{]*\{[^}]*(min-height|min-width)/.test(cssSrc), 'crop-option needs sizing CSS');
});

test('GAP 8: mini-map fits inside the canvas (needs canvas >= 220px)', { todo: 'startX/Y go negative when canvas < 220px (farm.js:188-189); canvas is 150px today' }, () => {
  assert.ok(/Math\.max\(0, canvas\.width - mapSize - 10\)|canvas\.width >= mapSize/.test(farmSrc), 'mini-map placement must guard small canvases');
});

test('GAP 9: desktop view shows all 4 quadrants (or a mini-map)', { todo: 'drawGrid always 10x10 tiles; mini-map gated to isMobile() — farm.js:174' }, () => {
  assert.ok(/FARM_MAX_PLAYERS \* FARM_GRID_TILES|FARM_LAYOUT/.test(farmSrc), 'desktop render should cover 4 quadrants');
});

test('GAP 10: crop-selector change listener attached once (not per render)', { todo: 'renderCropSelector re-adds change listener on every renderPhase -> duplicate farm.plant sends' }, () => {
  const fn = farmSrc.slice(farmSrc.indexOf('function renderCropSelector'), farmSrc.indexOf('function handleKeyDown'));
  assert.ok(!/selector\.addEventListener\('change'/.test(fn), "change listener must move to setup like harvest-all's onclick");
});