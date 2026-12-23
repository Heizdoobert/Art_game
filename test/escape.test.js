import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CHALLENGES, begin, feed, limitAt, newPlayer, random, ranked, settle, turnAt } from '../shared/escape.js';
import { ESCAPE_MAX_TURNS } from '../shared/config.js';

const IDS = Object.keys(CHALLENGES);
const SEEDS = Array.from({ length: 300 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0);
const LIMITS = [6000, 5400, 4900, 4400, 3900, 3500, 3200, 3000];

// Ngón tay: 1000 đơn vị/s là 380 px/s trên khung 382 px; 600 ms đầu để nhìn ra tình huống.
const SPEED = 1000;
const LOOK = 600;

const key = (t, k) => ({ k: 'key', key: k, t });
const down = (t, x, y) => ({ k: 'down', x, y, t });
const move = (t, x, y) => ({ k: 'move', x, y, t });
const up = (t, x, y) => ({ k: 'up', x, y, t });

// Một nét qua các điểm với tốc độ đều, một `move` mỗi 16 ms.
function stroke(points, t = LOOK, speed = SPEED) {
  const events = [down(t, ...points[0])];
  for (let i = 1; i < points.length; i++) {
    const [[x0, y0], [x, y]] = [points[i - 1], points[i]];
    const ms = (Math.hypot(x - x0, y - y0) / speed) * 1000;
    for (let d = 16; d < ms; d += 16) events.push(move(t + d, x0 + ((x - x0) * d) / ms, y0 + ((y - y0) * d) / ms));
    t += ms;
    events.push(move(t, x, y));
  }
  return [...events, up(t, ...points.at(-1))];
}
const tap = (t, x, y) => [down(t, x, y), up(t + 60, x, y)];
const arc = (x, y, r, from, to) => Array.from({ length: 25 }, (_, i) => {
  const a = ((from + ((to - from) * i) / 24) * Math.PI) / 180;
  return [x + r * Math.sin(a), y - r * Math.cos(a)];
});
const ring = (o, r = 115, turns = 1) => arc(o.x, o.y, r, 0, 360 * turns);

// Chạy cả lượt; `tick` là khoảng cách hai khung hình.
function run(play, events, tick = 1000 / 60) {
  const ticks = Array.from({ length: Math.ceil(play.limit / tick) + 1 }, (_, i) => ({ k: 'tick', t: i * tick }));
  for (const e of [...ticks, ...events].sort((a, b) => a.t - b.t)) feed(play, e);
  return play;
}
const outcome = ({ done, at }) => ({ done, at });
const go = (id, events, { seed = 1, limit = 6000, tick } = {}) => {
  const play = begin(id, seed, limit);
  return run(play, typeof events === 'function' ? events(play.s, limit) : events, tick);
};
const mid = (s) => (s.yl + s.yr) / 2;
const SOCKETS = [[820, 250], [820, 500], [820, 750]];
const birdAt = (b, t, limit) => {
  const u = (t - b.from) / (0.4 * limit);
  return [b.x0 + (b.x1 - b.x0) * u, b.y0 + (b.y1 - b.y0) * u];
};
const mash = (limit) => Array.from({ length: Math.floor((limit - LOOK) / 150) }, (_, i) => key(LOOK + 150 * i, 'ok'));

const POINTER = {
  bridge: (s) => stroke([[s.xl - 20, s.yl], [s.xr + 20, s.yr]]),
  umbrella: (s) => stroke(arc(s.hx, 780, 250, s.slant * 35 - 45, s.slant * 35 + 45)),
  shark: (s) => stroke(ring(s.items.find((o) => o.shark))),
  boat: (s) => s.holes.flatMap((h, i) => tap(LOOK + 350 * i + 0.1 * h.from, h.x, h.y)),
  wire: (s) => stroke([[180, 500], SOCKETS[s.sockets.indexOf(s.want)]]),
  window: () => stroke([[250, 350], [750, 350], [750, 550], [250, 550], [250, 700], [750, 700]]),
  bee: (s, limit) => [down(LOOK, s.x + 30, s.y), move(0.5 * limit, s.x + 60, s.y + 30), up(0.9 * limit, s.x, s.y)],
  pigeons: (s, limit) => s.birds.flatMap((b) => tap(b.from + LOOK, ...birdAt(b, b.from + LOOK, limit))),
};
const KEYS = {
  bridge: () => Array.from({ length: 7 }, (_, i) => key(LOOK + 150 * i, 'right')),
  umbrella: (s) => [key(LOOK, ['left', 'up', 'right'][s.slant + 1])],
  shark: (s) => [...Array(s.items.findIndex((o) => o.shark)).fill('right'), 'ok'].map((k, i) => key(LOOK + 150 * i, k)),
  boat: (s, limit) => mash(limit),
  wire: (s) => [...Array(s.sockets.indexOf(s.want)).fill('down'), 'ok'].map((k, i) => key(LOOK + 150 * i, k)),
  window: () => ['right', 'right', 'down', 'left', 'left'].map((k, i) => key(LOOK + 150 * i, k)),
  bee: (s, limit) => [key(LOOK, 'ok'), { k: 'keyup', key: 'ok', t: 0.9 * limit }],
  pigeons: (s, limit) => mash(limit),
};

test('limitAt đúng bảng', () => {
  LIMITS.forEach((ms, i) => {
    assert.equal(limitAt(4 * i + 1), ms);
    if (i < 7) assert.equal(limitAt(4 * i + 4), ms);
  });
  assert.equal(limitAt(200), 3000);
});

test('túi đủ 8, mép túi không lặp, cùng seed cùng chuỗi', () => {
  const firsts = new Set();
  for (let seed = 0; seed < 1000; seed++) {
    const turns = Array.from({ length: 32 }, (_, i) => turnAt(seed, i + 1));
    const ids = turns.map((t) => t.challenge);
    for (let i = 0; i < 32; i += 8) assert.equal(new Set(ids.slice(i, i + 8)).size, 8);
    assert.ok(ids.every((id, i) => id !== ids[i - 1]), `seed ${seed}`);
    assert.ok(turns.every((t, i) => Number.isInteger(t.seed) && t.seed >= 0 && t.seed < 2 ** 32 && t.limit === limitAt(i + 1)));
    assert.equal(new Set(turns.map((t) => t.seed)).size, 32);
    assert.deepEqual(turnAt(seed, 32), turns[31]);
    firsts.add(ids[0]);
  }
  assert.equal(firsts.size, 8);
  assert.ok(IDS.includes(turnAt(2 ** 32 - 1, ESCAPE_MAX_TURNS).challenge));
});

test('settle: điểm, mạng, chuỗi', () => {
  const p = newPlayer();
  assert.deepEqual(p, { score: 0, gained: 0, lives: 3, streak: 0, out: null });
  settle(p, 1, true, 0, 6000);
  assert.equal(p.gained, 150);
  settle(p, 2, true, 6000, 6000);
  assert.deepEqual(p, { score: 250, gained: 100, lives: 3, streak: 2, out: null });
  settle(p, 3, true, 0.8 * 3000, 3000);
  assert.equal(p.gained, 110);
  settle(p, 4, false, 100, 6000);
  assert.deepEqual(p, { score: 360, gained: 0, lives: 2, streak: 0, out: null });
  settle(p, 5, false, 100, 6000);
  for (let i = 1; i <= 9; i++) settle(p, 5 + i, true, 0, 6000);
  assert.equal(p.lives, 1);
  settle(p, 15, true, 0, 6000);
  assert.deepEqual([p.lives, p.streak], [2, 10]);
  for (let i = 1; i <= 10; i++) settle(p, 15 + i, true, 0, 6000);
  assert.deepEqual([p.lives, p.streak], [3, 20]);
  for (let i = 1; i <= 10; i++) settle(p, 25 + i, true, 0, 6000);
  assert.deepEqual([p.lives, p.streak], [3, 30]); // không quá 3
  for (let i = 1; i <= 3; i++) settle(p, 35 + i, false, 0, 6000);
  assert.deepEqual([p.lives, p.streak, p.gained, p.out], [0, 0, 0, 38]);
});

test('ranked', () => {
  const list = [
    { seat: 0, out: 5, score: 900 }, { seat: 1, out: null, score: 100 },
    { seat: 2, out: 7, score: 300 }, { seat: 3, out: 7, score: 400 },
  ];
  const before = structuredClone(list);
  assert.deepEqual(ranked(list).map((p) => [p.seat, p.rank]), [[1, 1], [3, 2], [2, 3], [0, 4]]);
  assert.deepEqual(list, before);
  // bị loại cùng lượt, bằng điểm: đồng hạng; người sau nhảy hạng
  const tie = [{ seat: 0, out: 3, score: 1 }, { seat: 1, out: 3, score: 200 }, { seat: 2, out: 3, score: 200 }];
  assert.deepEqual(ranked(tie).map((p) => [p.seat, p.rank]), [[1, 1], [2, 1], [0, 3]]);
  assert.deepEqual(ranked([{ out: null, score: 5 }, { out: null, score: 9 }]).map((p) => [p.score, p.rank]), [[9, 1], [5, 2]]);
  assert.deepEqual(ranked([{ out: 0, score: 5 }, { out: 1, score: 0 }]).map((p) => p.out), [1, 0]);
});

test('random: trong [0, 1), cùng seed cùng dãy', () => {
  const [a, b] = [random(7), random(7)];
  for (let i = 0; i < 1000; i++) {
    const v = a();
    assert.ok(v >= 0 && v < 1);
    assert.equal(v, b());
  }
});

for (const id of IDS) {
  test(`${id}: lời giải con trỏ và phím, mọi mức giờ`, (t) => {
    let slowest = 0;
    for (const limit of LIMITS) {
      for (const seed of SEEDS) {
        for (const script of [POINTER, KEYS]) {
          const at = `${script === POINTER ? 'pointer' : 'keys'} seed ${seed} limit ${limit}`;
          const play = go(id, script[id], { seed, limit });
          assert.equal(play.done, 'win', at);
          assert.ok(play.at >= CHALLENGES[id].minMs(limit) && play.at <= limit, at);
          if (script === POINTER) {
            assert.ok(play.at <= 0.8 * limit, `${at}: ${play.at}`);
            if (limit === 3000) slowest = Math.max(slowest, play.at);
          }
        }
      }
    }
    t.diagnostic(`chậm nhất ở 3000 ms: ${slowest} ms`);
  });

  test(`${id}: 30 Hz và 120 Hz ra cùng kết quả`, () => {
    for (const limit of [6000, 4900, 3000]) {
      for (const seed of SEEDS) {
        for (const script of [POINTER[id], KEYS[id], []]) {
          const [a, ...rest] = [1000 / 30, 1000 / 120, 8, 33].map((tick) => outcome(go(id, script, { seed, limit, tick })));
          for (const b of rest) assert.deepEqual(b, a, `seed ${seed} limit ${limit}`);
        }
      }
    }
  });

  test(`${id}: setup là JSON thuần, cùng seed cùng cảnh; không làm gì thì thua`, () => {
    const seen = new Set();
    for (const seed of SEEDS) {
      const { s } = begin(id, seed, 3000);
      assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
      assert.deepEqual(begin(id, seed, 3000).s, s);
      seen.add(JSON.stringify(s));
      assert.equal(go(id, [], { seed, limit: 3000 }).done, 'fail');
    }
    assert.ok(seen.size > 10);
  });

  test(`${id}: đúng giờ thì hết, xong rồi thì không đổi`, () => {
    if (id !== 'bee' && id !== 'pigeons') {
      const play = begin(id, 1, 3000);
      feed(play, { k: 'tick', t: 2999.9 });
      assert.equal(play.done, null);
      feed(play, { k: 'tick', t: 3000 });
      assert.deepEqual(outcome(play), { done: 'fail', at: 3000 });
    }
    const late = begin(id, 1, 3000);
    feed(late, key(3000, 'ok'));
    assert.deepEqual(outcome(late), { done: 'fail', at: 3000 });
    const won = go(id, POINTER[id]);
    const copy = structuredClone(won);
    for (const e of [down(1, 500, 500), move(2, 0, 0), up(3, 0, 0), key(4, 'ok'), { k: 'tick', t: 9999 }]) feed(won, e);
    assert.deepEqual(won, copy);
  });
}

test('đích nằm trong khung và không chồng nhau', () => {
  const apart = (list, d) => list.forEach((a, i) => {
    assert.ok(a.x >= 0 && a.x <= 1000 && a.y >= 0 && a.y <= 1000);
    for (const b of list.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= d);
  });
  for (const seed of SEEDS) {
    const s = (id) => begin(id, seed, 3000).s;
    const b = s('bridge');
    assert.ok(b.xl - 200 >= 0 && b.xr + 200 <= 1000 && Math.min(b.yl, b.yr) >= 400 && Math.max(b.yl, b.yr) <= 700);
    apart(s('shark').items, 180); // bán kính vẽ 90
    assert.equal(s('shark').items.filter((o) => o.shark).length, 1);
    apart(s('boat').holes, 91); // chạm giữa lỗ này không trúng lỗ kia
    apart(s('pigeons').birds.map((p) => ({ x: p.x0, y: p.y0 })), 260);
    assert.ok(s('pigeons').birds.every((p) => Math.abs(Math.hypot(p.x1 - 500, p.y1 - 760) - 270) < 1));
    const nose = s('bee');
    assert.ok(nose.x >= 110 && nose.x <= 890 && nose.y >= 110 && nose.y <= 890);
    assert.equal(s('window').dirty.filter(Boolean).length, 25);
    const w = s('wire');
    assert.ok(new Set(w.sockets).size === 3 && w.sockets.includes(w.want));
  }
});

test('thắng trước minMs thì đợi đến minMs mới báo', () => {
  const play = begin('umbrella', 1, 3000);
  for (const k of ['left', 'up', 'right']) feed(play, key(20, k));
  assert.equal(play.done, null);
  feed(play, { k: 'tick', t: 299 });
  assert.equal(play.done, null);
  feed(play, { k: 'tick', t: 305 });
  assert.deepEqual(outcome(play), { done: 'win', at: 300 });
  // giờ lẻ làm tròn lên cũng báo ngay
  const wire = begin('wire', 1, 3000);
  wire.s.pick = wire.s.sockets.indexOf(wire.s.want);
  assert.deepEqual(outcome(feed(wire, key(700.6, 'ok'))), { done: 'win', at: 701 });
});

test('move và up khi chưa down thì bỏ', () => {
  const play = begin('window', 1, 6000);
  feed(play, move(10, 200, 300));
  feed(play, up(20, 200, 300));
  assert.equal(play.s.left, 20);
  assert.equal(play.s.sponge, null);
});

test('bridge: phải sang trái, nét dở, vòng ra ngoài', () => {
  for (const seed of SEEDS) {
    const { s } = begin('bridge', seed, 6000);
    const [l, r, m] = [[s.xl, s.yl], [s.xr, s.yr], [(s.xl + s.xr) / 2, mid(s)]];
    assert.equal(go('bridge', stroke([r, l]), { seed }).done, 'win');
    // hai nửa nét không cộng lại thành cầu
    assert.equal(go('bridge', [...stroke([l, m]), ...stroke([m, r], 2000)], { seed }).done, 'fail');
    assert.equal(go('bridge', [...stroke([l, m]), ...stroke([l, r], 2000)], { seed }).done, 'win');
    const high = Math.min(s.yl, s.yr) - 260;
    assert.equal(go('bridge', stroke([l, [s.xl, high], [s.xr, high], r]), { seed }).done, 'fail');
    // một `move` dài duy nhất vẫn được lấy mẫu
    assert.equal(go('bridge', [down(600, ...l), move(616, ...r), up(620, ...r)], { seed }).done, 'win');
  }
});

test('umbrella: nét dở không cộng, sai hướng, ngoài tầm', () => {
  for (const seed of SEEDS) {
    const { hx, slant } = begin('umbrella', seed, 6000).s;
    const a = slant * 35;
    const [left, right] = [arc(hx, 780, 250, a - 45, a + 5), arc(hx, 780, 250, a + 5, a + 45)];
    assert.equal(go('umbrella', [...stroke(left), ...stroke(right, 2500)], { seed }).done, 'fail');
    assert.equal(go('umbrella', [...stroke(left), ...stroke(arc(hx, 780, 250, a + 45, a - 45), 2500)], { seed }).done, 'win');
    for (const r of [140, 490]) assert.equal(go('umbrella', stroke(arc(hx, 780, r, a - 45, a + 45)), { seed }).done, 'fail');
    // bấm sai hướng thì bấm lại được
    const wrong = ['left', 'up', 'right'][(slant + 2) % 3];
    const retry = go('umbrella', [key(600, wrong), key(800, ['left', 'up', 'right'][slant + 1])], { seed });
    assert.deepEqual(outcome(retry), { done: 'win', at: 800 });
  }
});

test('shark: chiều vẽ, hai vòng, khoanh nhầm, nét hụt', () => {
  for (const seed of SEEDS) {
    const { items } = begin('shark', seed, 6000).s;
    const shark = items.find((o) => o.shark);
    const buoy = items.find((o) => !o.shark);
    assert.equal(go('shark', stroke(ring(shark).reverse()), { seed }).done, 'win');
    assert.equal(go('shark', stroke(ring(shark, 115, 2)), { seed }).done, 'win');
    assert.equal(go('shark', stroke(ring(buoy)), { seed }).done, 'fail');
    const pool = go('shark', stroke([[20, 150], [980, 150], [980, 900], [20, 900], [20, 160]], 600, 2000), { seed });
    assert.ok(pool.done === 'fail' && pool.at < 6000);
    // chưa khép, rồi khoanh trống, rồi đúng
    const open = stroke(arc(shark.x, shark.y, 115, 0, 180));
    const tries = [...open, ...tap(1200, shark.x, shark.y), ...stroke(ring(shark), 1500)];
    assert.equal(go('shark', tries, { seed }).done, 'win');
    const at = items.indexOf(buoy);
    const pick = go('shark', [...Array(at).fill('right'), 'ok'].map((k, i) => key(500 + i, k)), { seed });
    assert.deepEqual(outcome(pick), { done: 'fail', at: 500 + at });
  }
});

test('boat: chạm hụt, lỗ chưa hiện, phím đi vòng', () => {
  const play = begin('boat', 3, 6000);
  const { holes } = play.s;
  feed(play, down(100, 10, 10));
  feed(play, down(100, holes[3].x, holes[3].y)); // chưa hiện
  assert.ok(holes.every((h) => h.plugged === null));
  feed(play, key(110, 'left'));
  assert.equal(play.s.pick, 1); // chỉ hai lỗ đã hiện
  feed(play, key(120, 'right'));
  assert.equal(play.s.pick, 0);
  feed(play, key(130, 'ok'));
  feed(play, { k: 'tick', t: 140 });
  assert.deepEqual([holes[0].plugged, play.s.pick], [130, 1]);
  for (const [t, h] of [[200, 1], [900, 2], [1800, 3]]) feed(play, down(t, holes[h].x + 60, holes[h].y + 60));
  assert.deepEqual(outcome(play), { done: 'win', at: 1800 });
});

test('wire: sai ổ thì dính, thả giữa chừng hay kéo từ chỗ khác thì làm lại', () => {
  for (const seed of SEEDS) {
    const { sockets, want } = begin('wire', seed, 6000).s;
    const right = SOCKETS[sockets.indexOf(want)];
    const wrong = SOCKETS[(sockets.indexOf(want) + 1) % 3];
    const bad = go('wire', stroke([[180, 500], wrong]), { seed });
    assert.ok(bad.done === 'fail' && bad.at < 6000);
    assert.equal(go('wire', stroke([[400, 500], right]), { seed }).done, 'fail'); // không cầm đầu dây
    assert.equal(go('wire', [...stroke([[180, 500], [500, 500]]), ...stroke([[180, 500], right], 2000)], { seed }).done, 'win');
    const key2 = go('wire', [...Array((sockets.indexOf(want) + 1) % 3).fill('down'), 'ok'].map((k) => key(600, k)), { seed });
    assert.deepEqual(outcome(key2), { done: 'fail', at: 600 });
  }
});

test('window: nhiều nét cộng dồn, phím sau con trỏ', () => {
  const rows = [300, 400, 500, 600, 700];
  assert.equal(go('window', rows.flatMap((y, i) => stroke([[200, y], [800, y]], 600 + 700 * i))).done, 'win');
  assert.equal(go('window', stroke([[200, 300], [800, 300]])).done, 'fail');
  const play = begin('window', 1, 6000);
  feed(play, down(500, 790, 710));
  feed(play, key(510, 'left'));
  assert.deepEqual(play.s.sponge, [500, 600]);
});

test('bee: mốc giờ, dời 70 và 71, nhấc tay', () => {
  for (const limit of LIMITS) {
    const [land, leave] = [Math.round(0.35 * limit), Math.round(0.8 * limit)];
    const bee = (events) => outcome(go('bee', (s) => events(s.x, s.y), { limit }));
    const win = { done: 'win', at: leave };
    assert.deepEqual(bee((x, y) => [down(land - 1, x, y)]), win);
    assert.deepEqual(bee((x, y) => [down(land, x, y)]), { done: 'fail', at: land });
    assert.deepEqual(bee((x, y) => [down(land - 9, x, y), move(land + 5, x + 70, y)]), win);
    assert.deepEqual(bee((x, y) => [down(land - 9, x, y), move(land + 5, x + 71, y)]), { done: 'fail', at: land + 5 });
    assert.deepEqual(bee((x, y) => [down(100, x, y), up(land + 5, x, y)]), { done: 'fail', at: land + 5 });
    assert.deepEqual(bee((x, y) => [down(100, x, y), up(leave, x, y)]), win);
    assert.deepEqual(bee((x, y) => [down(100, x, y), move(200, x + 111, y)]), { done: 'fail', at: land });
    // trước khi ong đáp thì thoải mái làm lại
    assert.deepEqual(bee((x, y) => [down(100, x, y), up(200, x, y), down(300, x - 100, y), move(400, x, y)]), win);
    assert.deepEqual(bee(() => [key(100, 'ok'), { k: 'keyup', key: 'ok', t: land + 5 }]), { done: 'fail', at: land + 5 });
  }
});

test('pigeons: giữ hay chà tay trên bánh thì thua', () => {
  for (const seed of SEEDS) {
    for (const limit of [6000, 3000]) {
      for (const r of [0, 5, 65, 130]) {
        const rub = Array.from({ length: Math.floor(limit / 8) }, (_, i) => move(8 * i + 8, 500 + r * Math.cos(i), 760 + r * Math.sin(i)));
        assert.equal(go('pigeons', [down(1, 500, 760), ...rub], { seed, limit }).done, 'fail', `seed ${seed} r ${r}`);
      }
    }
  }
});

test('pigeons: đến nơi thì dính, kể cả khi bị chạm đúng lúc đó; một đường quẹt được nhiều con', () => {
  for (const limit of LIMITS) {
    const land = Math.round(0.05 * limit) + Math.round(0.4 * limit);
    assert.deepEqual(outcome(go('pigeons', [], { limit })), { done: 'fail', at: land });
    assert.deepEqual(outcome(go('pigeons', (s) => tap(land, s.birds[0].x1, s.birds[0].y1), { limit })), { done: 'fail', at: land });
  }
  const play = begin('pigeons', 1, 6000);
  const [a, b, c] = play.s.birds;
  const t = 2200; // ba con đang bay, con thứ tư chưa ra
  feed(play, down(t, ...birdAt(a, t, 6000)));
  assert.deepEqual([a.gone, play.done], [t, null]);
  feed(play, move(t, ...birdAt(b, t, 6000)));
  feed(play, move(t, ...birdAt(c, t, 6000)));
  assert.deepEqual([b.gone, c.gone, play.s.birds[3].gone], [t, t, null]);
  // đoạn kéo đi ngang qua chim, hai đầu đều ở xa
  const swipe = begin('pigeons', 1, 6000);
  const bird = swipe.s.birds[0];
  const [x, y] = birdAt(bird, 900, 6000);
  const n = Math.hypot(bird.x1 - bird.x0, bird.y1 - bird.y0);
  const [px, py] = [(-(bird.y1 - bird.y0) / n) * 400, ((bird.x1 - bird.x0) / n) * 400];
  feed(swipe, down(900, x + px, y + py));
  assert.equal(bird.gone, null);
  feed(swipe, move(900, x - px, y - py));
  assert.equal(bird.gone, 900);
});

// Vàng: kết quả {done, at} của bản mặc định phải giống hệt trước khi thêm bản khó.
test('mặc định: kết quả thao tác giống hệt trước khi thêm bản khó', () => {
  const hash = createHash('sha256');
  for (const id of IDS) {
    for (const limit of LIMITS) {
      for (const seed of SEEDS.slice(0, 100)) {
        for (const script of [POINTER[id], KEYS[id], () => []]) hash.update(JSON.stringify(outcome(go(id, script, { seed, limit }))));
      }
    }
  }
  assert.equal(hash.digest('hex'), 'a8363657ffc57f462aa7553d18a48ca79c1b16b70f0899ea534e6304bd1a06fa');
});
