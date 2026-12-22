import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';

const CLI = join(import.meta.dirname, '..', 'scripts', 'moderate.js');
const A = 'reported'.padEnd(22, '_');
const B = '-dash'.padEnd(22, '_'); // mã bắt đầu bằng '-'
const stroke = (y) => ({ c: 2, w: 1, p: [100, y, 300, y + 200, 500, y] });

// Store để mở suốt test, như server đang chạy trên cùng file.
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'moderate-'));
  const db = join(dir, 'game.sqlite');
  const store = openStore(db);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const me = store.createPlayer(0);
  const other = store.createPlayer(0);
  for (const id of [A, B]) {
    store.savePicture({ id, layout: 2, promptId: 'rocket', pieces: [
      { playerId: me.playerId, kind: 'live', ops: [stroke(10), { clear: 1 }, stroke(400), { c: 1, w: 3, p: [700, 900] }] },
      { playerId: other.playerId, kind: 'live', ops: [stroke(600)] },
    ] }, 0);
    store.report(id, me.playerId, 1, 'hate', 0);
  }
  const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, DB_PATH: db } });
  return { dir, db, store, cli, secrets: [me.token, other.token] };
}

test('list, show, restore, delete', (t) => {
  const { dir, store, cli, secrets } = setup(t);
  const list = cli('list');
  assert.equal(list.status, 0, list.stderr);
  for (const part of [A, B, 'mảnh 1: hate', 'rocket']) assert.ok(list.stdout.includes(part), part);
  assert.ok(![...secrets, 'player'].some((s) => list.stdout.includes(s)));

  const out = join(dir, 'a.svg');
  assert.equal(cli('show', A, '--out', out).status, 0);
  const svg = readFileSync(out, 'utf8');
  assert.ok(svg.includes('d="M100 400Q300 600 400 500L500 400"'), 'làm mượt như render.js');
  assert.ok(svg.includes('<circle cx="700" cy="900" r="48" fill="#000000"/>'));
  assert.ok(svg.includes('<svg x="1440" y="0" width="1440" height="2160">'));
  assert.ok(!svg.includes('M100 10Q'), 'nét trước lần xóa hết không hiện');

  writeFileSync(out, 'giữ');
  assert.equal(cli('show', A, '--out', out).status, 1);
  assert.equal(readFileSync(out, 'utf8'), 'giữ');
  assert.equal(cli('show', A, '--out', out, '--force').status, 0);
  assert.match(readFileSync(out, 'utf8'), /^<svg/);

  assert.equal(cli('restore', A).status, 0);
  assert.ok(store.getPicture(A, null));
  assert.equal(cli('restore', A).status, 1);

  const refused = cli('delete', B);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /KHÔNG hoàn tác/);
  assert.ok(store.getPicture(B, null, { includeHidden: true }));
  assert.equal(cli('delete', B, '--yes').status, 0);
  assert.equal(store.getPicture(B, null, { includeHidden: true }), null);
  assert.equal(cli('delete', B, '--yes').status, 1);
  assert.match(cli('list').stdout, /Không có tranh nào/);
});

test('lỗi: thiếu database, sai lệnh, ghi đè database', (t) => {
  const { dir, db, cli } = setup(t);
  const none = join(dir, 'none.sqlite');
  const missing = cli('list', '--db', none);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Không có database/);
  assert.ok(!existsSync(none));
  for (const args of [[], ['nope'], ['show', A], ['delete'], ['list', '--bad']]) assert.equal(cli(...args).status, 2, args.join(' '));
  assert.equal(cli('show', 'x'.repeat(22), '--out', join(dir, 'x.svg')).status, 1);
  assert.equal(cli('show', A, '--out', db, '--force').status, 1);
  assert.equal(cli('list').status, 0);
});
