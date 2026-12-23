import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { openStore } from '../server/store.js';
import { isServerMessage } from '../shared/protocol.js';

const DAY = 86_400_000;
const id = (n) => `round${n}`.padEnd(22, '_');
// Ba nét, mỗi nét 20 điểm (đủ để lưu); `mark` làm tọa độ khác nhau giữa các mảnh.
const ops = (mark) => [0, 1, 2].map((k) => ({ c: 1, w: 1, p: Array.from({ length: 40 }, (_, i) => (i % 2 ? mark : 100 + k)) }));
const needle = (mark) => `${mark},100,${mark}`;

// Windows không xóa được file DB đang mở, mà t.after chạy theo thứ tự đăng ký: phải đóng và xóa trong cùng một hook.
function tmp(t, stores = []) {
  const dir = mkdtempSync(join(tmpdir(), 'store-'));
  t.after(() => {
    stores.forEach((s) => s.close());
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}
function mem(t, opts) {
  const s = openStore(':memory:', opts);
  t.after(() => s.close());
  return s;
}
const player = (s, now = 0) => s.createPlayer(now).playerId;
const live = (playerId, mark, kind = 'live') => ({ playerId, kind, ops: ops(mark) });
const borrowed = (h) => ({ savedHalfId: h.savedHalfId, ops: h.ops });
function duo(s, n, a, b, markA = 300 + n, markB = 600 + n) {
  s.savePicture({ id: id(n), layout: 2, promptId: 'cat-bus', pieces: [live(a, markA), live(b, markB)] }, 0);
  return id(n);
}
// Người chơi lẻ `c` ghép với nửa `h`.
function solo(s, n, c, h, mark = 900 + n) {
  const pieces = [];
  pieces[h.side] = borrowed(h);
  pieces[1 - h.side] = live(c, mark);
  s.savePicture({ id: id(n), layout: 2, promptId: h.promptId, pieces }, 0);
  return id(n);
}
const kinds = (s, pic) => s.getPicture(pic, null, { includeHidden: true }).pieces.map((p) => p.kind);

test('token: chỉ lưu hash, mở lại DB cũ vẫn nhận ra', (t) => {
  const path = join(tmp(t), 'a.sqlite');
  let s = openStore(path);
  const { token, playerId } = s.createPlayer(1);
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  assert.equal(s.authenticate(token, 2), playerId);
  assert.equal(s.authenticate('x', 2), null);
  assert.equal(s.authenticate(undefined, 2), null);
  s.close();
  const bytes = readFileSync(path);
  assert.ok(!bytes.includes(token));
  assert.ok(!bytes.includes(Buffer.from(token, 'base64url')));
  assert.ok(bytes.includes(createHash('sha256').update(token).digest()));
  s = openStore(path);
  assert.equal(s.authenticate(token, 3), playerId);
  s.close();
});

test('getPicture khớp message reveal, không lộ id; lưu là transaction', (t) => {
  const s = mem(t);
  const [a, b] = [player(s), player(s)];
  const pic = duo(s, 1, a, b);
  const got = s.getPicture(pic, b);
  assert.deepEqual([got.seat, got.half], [1, 'can_save']);
  const { promptId, ...rest } = got;
  assert.equal(promptId, 'cat-bus');
  assert.ok(isServerMessage({ t: 'reveal', ...rest, prompt: { vi: 'a', en: 'a' } }));
  assert.deepEqual(Object.keys(got).sort(), ['half', 'layout', 'pieces', 'promptId', 'round', 'seat']);
  assert.deepEqual([s.getPicture(pic, null).seat, s.getPicture(pic, null).half], [null, 'none']);
  assert.equal(s.getPicture(id(99), a), null);
  // mảnh thứ hai trỏ tới người chơi không tồn tại -> không còn gì
  assert.throws(() => duo(s, 2, a, 12345));
  assert.equal(s.getPicture(id(2), a), null);
  assert.throws(() => s.savePicture({ id: id(3), layout: 2, promptId: 'x', pieces: [live(a, 1)] }, 0));
  assert.throws(() => s.savePicture({ id: id(3), layout: 2, promptId: 'x', pieces: [live(a, 1), { playerId: b, kind: 'live', ops: [{ c: 99 }] }] }, 0));
  assert.equal(s.getPicture(id(3), a), null);
});

test('lưu nửa: chỉ tác giả, đủ nét; rút giữ tranh đã ghép', (t) => {
  const s = mem(t);
  const [a, b, c, d] = [player(s), player(s), player(s), player(s)];
  const pic = duo(s, 1, a, b);
  assert.equal(s.saveHalf(pic, c), false);
  s.savePicture({ id: id(2), layout: 2, promptId: 'p', pieces: [{ playerId: a, kind: 'live', ops: [] }, live(b, 5)] }, 0);
  assert.equal(s.saveHalf(id(2), a), false);
  assert.equal(s.chooseHalf(c), null);
  assert.equal(s.hasHalf(c), false);
  assert.equal(s.saveHalf(pic, a), true);
  assert.equal(s.getPicture(pic, a).half, 'saved');
  assert.equal(s.hasHalf(c), true);
  const h = s.chooseHalf(c);
  assert.deepEqual([h.kind, h.side, h.promptId, h.ops], ['saved', 0, 'cat-bus', ops(301)]);
  const paired = solo(s, 3, c, h);
  assert.equal(s.withdrawHalf(pic, b), false);
  assert.equal(s.withdrawHalf(pic, a), true);
  assert.equal(s.chooseHalf(d), null);
  assert.deepEqual(kinds(s, paired), ['saved', 'live']);
  assert.deepEqual(s.getPicture(paired, c).pieces[0].ops, ops(301));
  assert.equal(s.getPicture(pic, a).half, 'can_save');
  assert.equal(s.saveHalf(pic, a), true);
  assert.equal(s.chooseHalf(d).savedHalfId, h.savedHalfId);
});

test('chọn nửa: bỏ của mình, người chặn hai chiều, đã gặp; ít dùng nhất; hết thì lặp', (t) => {
  const s = mem(t, { random: () => 0 });
  const [a, b, x, y, c, d] = Array.from({ length: 6 }, () => player(s));
  const p1 = duo(s, 1, a, x);
  const p2 = duo(s, 2, b, y);
  s.saveHalf(p1, a);
  assert.equal(s.chooseHalf(a), null); // của mình
  assert.equal(s.chooseHalf(x).ops[0].p[1], 301); // lặp: x đã gặp nhưng không còn nửa khác
  s.saveHalf(p2, b);
  assert.equal(s.chooseHalf(x).ops[0].p[1], 302); // x từng vẽ cùng nửa 1 nên đã gặp
  // uses: nửa 1 = 1, nửa 2 = 1
  const first = s.chooseHalf(c);
  const second = s.chooseHalf(c);
  assert.notEqual(first.savedHalfId, second.savedHalfId); // không lặp khi còn nửa mới
  assert.ok(s.chooseHalf(c)); // hết nửa mới thì cho lặp
  const d1 = s.chooseHalf(d); // ít dùng nhất
  assert.equal(d1.savedHalfId, second.savedHalfId);

  // chặn: người chặn và người bị chặn đều không gặp nửa của nhau
  const [e, f] = [player(s), player(s)];
  const p3 = duo(s, 3, e, a); // e chặn a
  assert.equal(s.block(p3, e, 1), true);
  assert.equal(s.chooseHalf(e).ops[0].p[1], 302);
  assert.equal(s.chooseHalf(e).ops[0].p[1], 302);
  const p4 = duo(s, 4, b, f); // b chặn f; f không được nhận nửa của b
  assert.equal(s.block(p4, b, 1), true);
  assert.equal(s.chooseHalf(f).ops[0].p[1], 301);
  assert.equal(s.chooseHalf(f).ops[0].p[1], 301);
  assert.ok(s.isBlocked(a, e) && s.isBlocked(e, a) && s.isBlocked(f, b) && !s.isBlocked(a, b));
});

test('chọn nửa: không đọc nét của cả kho vào RAM', (t) => {
  const s = mem(t);
  const [a, b, c] = [player(s), player(s), player(s)];
  for (let n = 0; n < 3; n++) s.saveHalf(duo(s, n, a, b), a);
  const rows = [];
  const all = StatementSync.prototype.all;
  t.mock.method(StatementSync.prototype, 'all', function (...args) {
    const out = all.apply(this, args);
    rows.push(...out);
    return out;
  });
  const half = s.chooseHalf(c);
  assert.equal(half.ops.length, 3);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => !('ops' in r)));
});

test('chặn: chỉ người trong tranh, không tự chặn', (t) => {
  const s = mem(t);
  const [a, b, c] = [player(s), player(s), player(s)];
  const pic = duo(s, 1, a, b);
  assert.equal(s.block(pic, c, 0), false);
  assert.equal(s.block(pic, a, 0), false);
  assert.equal(s.block(pic, a, 3), false);
  assert.equal(s.block(pic, a, 1), true);
  assert.equal(s.block(pic, a, 1), true);
  // tác giả nửa đã lưu không ở trong tranh ghép, nhưng người vẽ chặn được họ
  s.saveHalf(pic, a);
  const paired = solo(s, 2, c, s.chooseHalf(c));
  assert.equal(s.block(paired, a, 1), false);
  assert.equal(s.block(paired, c, 0), true);
  assert.ok(s.isBlocked(a, c));
});

test('nửa mẫu: nạp một lần', (t) => {
  const s = mem(t);
  const seeds = [{ prompt: 'cat-bus', side: 1, ops: ops(7) }];
  s.seedHalves(seeds);
  s.seedHalves(seeds);
  const c = player(s);
  const h = s.chooseHalf(c);
  assert.deepEqual([h.kind, h.side], ['seed', 1]);
  assert.deepEqual(kinds(s, solo(s, 1, c, h)), ['live', 'seed']);
  assert.equal(s.chooseHalf(c).savedHalfId, h.savedHalfId);
});

test('gỡ mảnh: chỉ của mình, lan sang tranh đã ghép kể cả khi đã rút, hiệu lực giữa vòng', (t) => {
  const s = mem(t);
  const [a, b, c, d] = [player(s), player(s), player(s), player(s)];
  const pic = duo(s, 1, a, b);
  s.saveHalf(pic, a);
  const h = s.chooseHalf(c);
  const paired = solo(s, 2, c, h);
  const running = s.chooseHalf(d); // vòng của d đang chạy
  s.withdrawHalf(pic, a);
  assert.equal(s.removePiece(pic, c), null);
  assert.equal(s.removePiece(paired, a), null); // gỡ qua tranh nguồn
  assert.equal(s.removePiece(id(50), a), null);
  assert.deepEqual(kinds(s, paired), ['saved', 'live']);
  const res = s.removePiece(pic, a);
  assert.deepEqual(res, { pictureIds: [pic, paired], savedHalfId: h.savedHalfId });
  assert.deepEqual(kinds(s, pic), ['removed', 'live']);
  assert.deepEqual(kinds(s, paired), ['removed', 'live']);
  assert.deepEqual(s.getPicture(paired, c).pieces[0].ops, []);
  assert.deepEqual(s.getPicture(pic, a).pieces[1].ops, ops(601)); // mảnh người khác giữ nguyên
  assert.deepEqual([s.getPicture(pic, a).seat, s.getPicture(pic, a).half], [0, 'none']);
  assert.equal(s.saveHalf(pic, a), false);
  assert.deepEqual(kinds(s, solo(s, 3, d, running)), ['removed', 'live']);
  assert.equal(s.block(pic, b, 0), true); // điểm 5: vẫn chặn được
  // gỡ hết mọi mảnh, link vẫn mở
  s.removePiece(pic, b);
  assert.deepEqual(kinds(s, pic), ['removed', 'removed']);
  assert.ok(s.getPicture(pic, null));
});

test('báo cáo: ẩn ngay tranh và nửa; khôi phục không trả nét đã gỡ; xóa', (t) => {
  const s = mem(t);
  const [a, b, c, d] = [player(s), player(s), player(s), player(s)];
  const pic = duo(s, 1, a, b);
  s.saveHalf(pic, a);
  const paired = solo(s, 2, c, s.chooseHalf(c));
  assert.equal(s.report(pic, null, 3, 'other', 0), false);
  assert.equal(s.report(id(9), c, 0, 'other', 0), false);
  // báo cáo nửa đã lưu qua tranh ghép
  assert.equal(s.report(paired, c, 0, 'hate', 5), true);
  assert.equal(s.getPicture(paired, c), null);
  assert.equal(s.hasHalf(d), false);
  s.withdrawHalf(pic, a); // rút rồi đồng ý lại không lách được báo cáo
  assert.equal(s.saveHalf(pic, a), false);
  assert.deepEqual(s.listReported(), [{ pictureId: paired, reports: [{ seat: 0, reason: 'hate', createdAt: 5 }] }]);
  assert.equal(s.restorePicture(paired), true);
  assert.deepEqual(s.listReported(), []);
  assert.equal(s.saveHalf(pic, a), true);
  assert.ok(s.hasHalf(d));

  s.report(pic, d, 1, 'sexual', 6);
  assert.equal(s.hasHalf(d), false);
  s.removePiece(pic, a); // vẫn gỡ được khi đang ẩn
  assert.equal(s.restorePicture(pic), true);
  assert.deepEqual(kinds(s, pic), ['removed', 'live']);
  assert.equal(s.hasHalf(d), false);

  s.saveHalf(pic, b);
  const paired2 = solo(s, 3, d, s.chooseHalf(d));
  s.report(pic, c, 1, 'hate', 7);
  assert.equal(s.deletePicture(pic), true);
  assert.equal(s.getPicture(pic, a, { includeHidden: true }), null);
  assert.equal(s.restorePicture(pic), false);
  assert.deepEqual(s.listReported(), []);
  assert.deepEqual(kinds(s, paired2), ['live', 'removed']);
});

test('xóa nửa bị báo cáo qua tranh ghép xóa cả ở tranh nguồn', (t) => {
  const s = mem(t);
  const [a, b, c] = [player(s), player(s), player(s)];
  const pic = duo(s, 1, a, b);
  s.saveHalf(pic, a);
  const paired = solo(s, 2, c, s.chooseHalf(c));
  s.report(paired, c, 0, 'hate', 1);
  s.deletePicture(paired);
  assert.deepEqual(kinds(s, pic), ['removed', 'live']);
  assert.equal(s.hasHalf(b), false);
});

test('cleanup: mốc 90 ngày cho báo cáo, 180 ngày cho người chơi', (t) => {
  const s = mem(t);
  const old = s.createPlayer(1000);
  const fresh = s.createPlayer(1001);
  const pic = duo(s, 1, old.playerId, fresh.playerId);
  s.block(pic, fresh.playerId, 0);
  s.saveHalf(pic, old.playerId);
  s.report(pic, old.playerId, 0, 'other', 1000);
  assert.deepEqual(s.cleanup(1000 + 90 * DAY), { reports: 0, players: 0 });
  assert.deepEqual(s.cleanup(1001 + 90 * DAY), { reports: 1, players: 0 });
  assert.deepEqual(s.cleanup(1000 + 180 * DAY), { reports: 0, players: 0 });
  assert.deepEqual(s.cleanup(1001 + 180 * DAY), { reports: 0, players: 1 });
  assert.equal(s.authenticate(old.token, 0), null);
  assert.ok(!s.isBlocked(old.playerId, fresh.playerId));
  assert.deepEqual(kinds(s, pic), ['live', 'live']);
  assert.equal(s.getPicture(pic, old.playerId, { includeHidden: true }).seat, null);
  assert.equal(s.removePiece(pic, old.playerId), null);
  assert.ok(player(s) > fresh.playerId); // id không dùng lại
  s.restorePicture(pic);
  assert.ok(s.hasHalf(fresh.playerId)); // nửa còn lại dù tác giả đã bị xóa
});

test('nét đã xóa không còn trong file, kể cả DB từng để WAL', (t) => {
  const stores = [];
  const dir = tmp(t, stores);
  const path = join(dir, 'b.sqlite');
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL');
  raw.close();
  const s = openStore(path);
  stores.push(s);
  // Nhiều mảnh cỡ khác nhau để B-tree phải tách/gộp trang và dùng trang tràn.
  const players = Array.from({ length: 80 }, () => player(s));
  const sizes = (mark, n) => Array.from({ length: n }, () => ops(mark)[0]);
  players.forEach((a, n) => {
    s.savePicture({ id: id(n), layout: 2, promptId: 'p', pieces: [
      { playerId: a, kind: 'live', ops: sizes(1100 + n, 3 + (n % 7) * 12) },
      { playerId: a, kind: 'live', ops: ops(5) },
    ] }, 0);
    s.saveHalf(id(n), a);
  });
  const files = () => Buffer.concat(readdirSync(dir).map((f) => readFileSync(join(dir, f))));
  assert.ok(files().includes(needle(1100)));
  players.forEach((a, n) => {
    if (n % 3 === 0) s.removePiece(id(n), a);
    else if (n % 3 === 1) s.deletePicture(id(n));
  });
  const after = files();
  assert.deepEqual(readdirSync(dir), ['b.sqlite']);
  players.forEach((_, n) => assert.equal(after.includes(needle(1100 + n)), n % 3 === 2, `mảnh ${n}`));
});
