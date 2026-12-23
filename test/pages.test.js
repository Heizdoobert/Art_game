// Bản GitHub Pages: đường dẫn không phụ thuộc thư mục gốc, và chơi được một vòng không cần server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPages } from '../scripts/build-pages.js';
import { isOps } from '../shared/ops.js';

function build(t) {
  const out = mkdtempSync(join(tmpdir(), 'pages-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  buildPages(out);
  return out;
}

test('mọi file được trỏ tới đều có trong bản dựng, bằng đường dẫn tương đối', (t) => {
  const out = build(t);
  let seen = 0;
  for (const file of readdirSync(out, { recursive: true }).filter((f) => /\.(html|css|js)$/.test(f))) {
    const text = readFileSync(join(out, file), 'utf8');
    const refs = file.endsWith('.js')
      ? [...text.matchAll(/^import .*?from '([^']+)'|^} from '([^']+)'/gm)]
      : [...text.matchAll(/(?:href|src)="([^"]+)"|url\(["']?([^"')]+)/g)];
    for (const [, a, b] of refs) {
      const ref = a ?? b;
      assert.match(ref, /^\.{0,2}[^/:]*\/|^[\w-]+[\w.-]*$/, `${file}: ${ref}`);
      assert.ok(!ref.startsWith('/') && existsSync(join(out, dirname(file), ref)), `${file}: ${ref}`);
      seen++;
    }
  }
  assert.ok(seen > 60);
  for (const file of ['escape.js', 'people.js', 'scenes.js', 'escape-text.js', 'escape.css', 'shared/escape.js', 'shared/levels.js',
    'blocks.js', 'blocks.css', 'blocks-text.js', 'shared/blocks.js', 'duel.js', 'duel.css', 'duel-text.js', 'shared/grid.js']) assert.ok(existsSync(join(out, file)), file);
  assert.match(readFileSync(join(out, 'theme.js'), 'utf8'), /href="\.\/themes\//);
  assert.ok(!existsSync(join(out, 'dev-draw.html')));
});

test('không ghi vào thư mục đang chứa thứ khác', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'pages-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  writeFileSync(join(out, 'cua-toi.txt'), '');
  assert.throws(() => buildPages(out), /không ghi đè/);
});

test('chơi một mình trong trình duyệt: vẽ, xong, reveal, vòng sau là hình khác', async (t) => {
  const out = build(t);
  writeFileSync(join(out, 'package.json'), '{"type":"module"}');
  t.mock.method(globalThis, 'fetch', async (url) => new Response(readFileSync(join(out, url))));
  const { createNet, api } = await import(pathToFileURL(join(out, 'net.js')));
  const log = [];
  const net = createNet({ onMessage: (m) => log.push(m), onDown: () => assert.fail('không tải được dữ liệu') });
  assert.equal(net.send({ t: 'queue.join' }), false); // chưa có dữ liệu
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  t.after(() => net.send({ t: 'room.leave' })); // không để lại timer của phòng
  await net.open();
  await flush();
  assert.deepEqual(log.shift(), { t: 'welcome', state: 'idle' });

  const op = { c: 1, w: 1, p: [100, 100, 200, 200] };
  net.send({ t: 'queue.join' });
  await flush();
  const round = log.find((m) => m.t === 'round');
  assert.deepEqual([round.layout, round.partner], [2, 'seed']);
  assert.ok(!('ops' in round)); // nửa mẫu không lộ trước reveal
  net.send({ t: 'draw.set', round: round.round, i: 0, op });
  net.send({ t: 'done', round: round.round, value: true });
  await flush();
  const reveal = log.find((m) => m.t === 'reveal');
  assert.deepEqual(reveal.pieces[round.seat], { seat: round.seat, kind: 'live', ops: [op] });
  const sample = reveal.pieces[1 - round.seat];
  assert.equal(sample.kind, 'seed');
  assert.ok(sample.ops.length && isOps(sample.ops, 2));
  await assert.rejects(api('GET', reveal.round), (code) => code === 'not_found');

  net.send({ t: 'room.leave' });
  net.send({ t: 'queue.join' });
  await flush();
  assert.equal(log.filter((m) => m.t === 'round').length, 2);
  net.send({ t: 'room.leave' });
});

test('ONLINE_URL: ghi vào bản dựng, từ chối địa chỉ lạ', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'pages-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  for (const bad of ["https://a.b/x", "javascript:alert(1)", "https://a.b';alert(1)//"]) assert.throws(() => buildPages(out, bad));
  buildPages(out, 'https://ve.example');
  assert.match(readFileSync(join(out, 'net.js'), 'utf8'), /ONLINE = 'https:\/\/ve\.example'/);
});
