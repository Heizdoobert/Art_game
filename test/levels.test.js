import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CHALLENGES, begin, feed, turnAt } from '../shared/escape.js';
import { LEVELS, judge } from '../shared/levels.js';

const IDS = Object.keys(CHALLENGES);
// Chỉ 8 thử thách có bản khó (HARD); các thử thách khác sẽ lỗi khi gọi hard.
const HARD_IDS = IDS.filter((id) => { try { begin(id, 1, 3000, 1); return true; } catch { return false; } });
const SEEDS = Array.from({ length: 30 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0);
const LIMITS = [5400, 4900, 4400, 3900, 3500, 3200, 3000];
const WIRE = [180, 500];
const SOCKETS = [[820, 250], [820, 500], [820, 750]];

// Nhịp tay người (docs/local-games.md).
const REACT = 250;
const KEY_GAP = 120;
const SPEED = 3; // đơn vị/ms, trần
const FAST = 2.8; // người giải đi chậm hơn trần một chút

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const arc = (x, y, r, from, to) => Array.from({ length: 25 }, (_, i) => {
  const a = ((from + ((to - from) * i) / 24) * Math.PI) / 180;
  return [x + r * Math.sin(a), y - r * Math.cos(a)];
});
function stroke(points, t) {
  const events = [{ k: 'down', x: points[0][0], y: points[0][1], t }];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const ms = far(a, b) / FAST;
    for (let d = 16; d < ms - 1; d += 16) events.push({ k: 'move', x: a[0] + ((b[0] - a[0]) * d) / ms, y: a[1] + ((b[1] - a[1]) * d) / ms, t: t + d });
    t += ms;
    events.push({ k: 'move', x: b[0], y: b[1], t });
  }
  const [x, y] = points.at(-1);
  return [...events, { k: 'up', x, y, t: t + 1 }];
}
const tap = (t, x, y) => [{ k: 'down', x, y, t }, { k: 'up', x, y, t: t + 40 }];

// Người giải bằng con trỏ: trả về nét tiếp theo, chỉ dựa vào thứ đang vẽ trên khung.
const POINTER = {
  bridge: (s) => stroke([[s.xl - 20, s.yl], [s.xr + 20, s.yr]], REACT),
  umbrella: (s, { t }) => stroke(arc(s.hx, 780, 250, s.slant * 35 - 45, s.slant * 35 + 45), t),
  shark(s, { t, at }) {
    const o = s.items.find((i) => i.shark && !i.caught);
    return stroke(arc(o.x, o.y, 115, 0, 360), Math.max(t, at ? t - KEY_GAP + far(at, [o.x, o.y - 115]) / FAST : 0));
  },
  boat(s, { t, at }) {
    const h = s.holes.find((o) => o.plugged === null);
    return tap(Math.max(t, h.from + REACT, at ? t - KEY_GAP + far(at, [h.x, h.y]) / FAST : 0), h.x, h.y);
  },
  wire: (s, { t }) => stroke([WIRE, SOCKETS[s.sockets.indexOf(s.want)]], t),
  window: () => stroke([300, 400, 500, 600, 700].flatMap((y, i) => (i % 2 ? [[800, y], [200, y]] : [[200, y], [800, y]])), REACT),
  bee: (s, { limit }) => [
    { k: 'down', x: s.x, y: s.y, t: REACT },
    { k: 'up', x: s.x, y: s.y, t: Math.round(s.leave * limit) + 40 },
  ],
  pigeons(s, { t, at }) {
    const b = s.birds.find((o) => o.gone === null);
    const spot = (when) => {
      const u = (when - b.from) / s.flight;
      return [b.x0 + (b.x1 - b.x0) * u, b.y0 + (b.y1 - b.y0) * u];
    };
    let when = Math.max(t, b.from + REACT);
    while (at && when < t + far(at, spot(when)) / FAST) when += 8;
    return tap(when, ...spot(when));
  },
};

// Người giải bằng phím: mỗi lần trả một phím (hoặc null: chờ).
function seek(list, pick, ready, move) {
  if (ready(list[pick])) return 'ok';
  return list.some(ready) ? move : null;
}
const PATH = ['left', 'right', 'right', 'down', 'left', 'left', 'down', 'right', 'right', 'down', 'left', 'left', 'down', 'right', 'right'];
const KEYS = {
  bridge: () => 'right',
  umbrella: (s) => ['left', 'up', 'right'][s.slant + 1],
  shark: (s) => seek(s.items, s.pick, (o) => o.shark && !o.caught, 'right'),
  boat: (s, { t }) => seek(s.holes, s.pick, (h) => h.plugged === null && t >= h.from + REACT, 'right'),
  wire: (s) => (s.sockets[s.pick] === s.want ? 'ok' : 'down'),
  window: (s, { n }) => PATH[n] ?? null,
  bee: (s, { n }) => (n === 0 ? 'ok' : null),
  pigeons: (s, { t }) => seek(s.birds, s.pick, (b) => b.gone === null && t >= b.from + REACT, 'right'),
};

// Thứ buộc người chơi phải nhìn lại trước khi làm tiếp.
const stimulus = (s) => `${s.want} ${s.wave}`;

function solve(step, way) {
  const { challenge, seed, limit, hard } = step;
  const play = begin(challenge, seed, limit, hard);
  const inputs = [];
  let seen = stimulus(play.s);
  let ready = REACT;
  let t = 0;
  const send = (e) => {
    while (t < e.t) { feed(play, { k: 'tick', t }); t += 1000 / 60; }
    feed(play, e);
    if (e.k !== 'tick') inputs.push(e);
    if (stimulus(play.s) !== seen) { seen = stimulus(play.s); ready = e.t + REACT; }
  };
  if (way === 'pointer') {
    let last = 0;
    let at = null;
    for (let n = 0; n < 8 && !play.done && play.at === null; n++) {
      const events = POINTER[challenge](play.s, { t: Math.max(ready, last + KEY_GAP), at, limit });
      assert.ok(events[0].t >= ready, 'phản ứng sớm');
      for (const e of events) send(e);
      last = events.at(-1).t;
      at = [events.at(-1).x, events.at(-1).y];
    }
  } else {
    let n = 0;
    for (let now = REACT; now < limit && !play.done && play.at === null; now += KEY_GAP) {
      if (now < ready) continue;
      send({ k: 'tick', t: now });
      const key = KEYS[challenge](play.s, { t: now, n });
      if (!key || play.done) continue;
      n++;
      send({ k: 'key', key, t: now });
    }
    if (challenge === 'bee') send({ k: 'keyup', key: 'ok', t: Math.round(play.s.leave * limit) + 40 });
  }
  while (!play.done && t <= limit + 20) { feed(play, { k: 'tick', t }); t += 1000 / 60; }
  return { play, inputs };
}

// Kiểm lại nhịp tay trên chính dãy thao tác, không tin người giải.
function paced({ play, inputs }, label) {
  assert.ok(inputs[0].t >= REACT, `${label}: nhanh hơn phản ứng`);
  let key = -Infinity;
  let last = null;
  for (const e of inputs) {
    if (e.k === 'key') { assert.ok(e.t - key >= KEY_GAP - 1e-9, `${label}: phím dồn`); key = e.t; }
    if (e.x === undefined) continue;
    if (last) assert.ok(far([last.x, last.y], [e.x, e.y]) <= SPEED * (e.t - last.t) + 1e-6, `${label}: con trỏ quá nhanh`);
    last = e;
  }
  for (const h of play.s.holes ?? []) assert.ok(h.plugged - h.from >= REACT, `${label}: bịt lỗ quá sớm`);
  for (const b of play.s.birds ?? []) assert.ok(b.gone - b.from >= REACT, `${label}: đuổi chim quá sớm`);
}

function check(step, way, label) {
  const result = solve(step, way);
  assert.equal(result.play.done, 'win', label);
  assert.ok(result.play.at <= step.limit, label);
  paced(result, label);
  return result.play.at;
}

test('đúng 30 màn, độ khó không bao giờ giảm, đủ 8 thử thách', () => {
  assert.deepEqual(LEVELS.map((l) => l.id), Array.from({ length: 30 }, (_, i) => i + 1));
  const flat = LEVELS.flatMap((l) => l.steps);
  flat.slice(1).forEach((s, i) => assert.ok(s.hard >= flat[i].hard && s.limit <= flat[i].limit, `bước ${i + 2}`));
  LEVELS.slice(1).forEach((l, i) => assert.ok(l.steps.length >= LEVELS[i].steps.length && l.spare <= LEVELS[i].spare, `màn ${l.id}`));
  for (const l of LEVELS) {
    assert.ok(l.steps.length >= 3 && l.steps.length <= 8 && l.spare >= 0, `màn ${l.id}`);
    assert.ok(l.steps.every((s) => IDS.includes(s.challenge) && s.limit >= 3000 && [1, 2, 3].includes(s.hard)));
  }
  assert.equal(new Set(flat.map((s) => s.challenge)).size, 8);
});

test('mọi bước của 30 màn giải được bằng con trỏ và bằng phím, đúng nhịp tay người', () => {
  for (const level of LEVELS) {
    for (const way of ['pointer', 'keys']) {
      const wins = level.steps.map((step, i) => Boolean(check(step, way, `màn ${level.id} bước ${i + 1} ${step.challenge} ${way}`)));
      assert.equal(judge(level, wins), 'win');
    }
  }
});

for (const id of HARD_IDS) {
  test(`${id} bản khó: giải được với mọi seed, mọi mức giờ`, (t) => {
    let slowest = 0;
    for (const hard of [1, 2, 3]) {
      for (const limit of LIMITS) {
        for (const seed of SEEDS) {
          for (const way of ['pointer', 'keys']) {
            const at = check({ challenge: id, seed, limit, hard }, way, `${way} hard ${hard} seed ${seed} limit ${limit}`);
            if (limit === 3000) slowest = Math.max(slowest, at);
          }
        }
      }
    }
    t.diagnostic(`chậm nhất ở 3000 ms: ${slowest} ms`);
  });
}

test('không làm gì thì thua từng bước và thua màn', () => {
  for (const level of LEVELS) {
    const results = [];
    for (const { challenge, seed, limit, hard } of level.steps) {
      const play = begin(challenge, seed, limit, hard);
      for (let t = 0; t <= limit + 17 && !play.done; t += 16) feed(play, { k: 'tick', t });
      assert.equal(play.done, 'fail', `màn ${level.id} ${challenge}`);
      results.push(false);
      if (judge(level, results)) break;
    }
    assert.equal(judge(level, results), 'lose');
    assert.equal(results.length, level.spare + 1);
  }
});

test('judge: hỏng trong hạn thì đi tiếp', () => {
  const level = { spare: 1, steps: [0, 0, 0] };
  assert.equal(judge(level, [false, true]), null);
  assert.equal(judge(level, [false, true, true]), 'win');
  assert.equal(judge(level, [false, true, false]), 'lose');
});

// Số càng lớn càng khó; so bản mặc định (lấy hằng số trong luật) với hard 1, 2, 3.
const METRICS = {
  bridge: [(s) => -(s.band ?? 90), (s) => -(s.step ?? 60)],
  umbrella: [(s) => s.seq?.length ?? 1, (s) => (s.reach ? s.reach[0] - s.reach[1] : -330)],
  shark: [(s) => s.items.filter((o) => o.shark).length, (s) => -(s.close ?? 200)],
  boat: [(s) => s.holes.length, (s) => -(s.spare ?? 99)],
  wire: [(s) => s.queue?.length ?? 1, (s) => -(s.r ?? 120)],
  window: [(s) => s.left, (s) => -(s.r ?? 80)],
  bee: [(s) => (s.leave ?? 0.8) - (s.land ?? 0.35), (s) => -(s.slack ?? 70), (s) => -(s.r ?? 110)],
  pigeons: [(s) => s.birds.length, (s) => -(s.flight ?? 1200), (s) => -(s.r ?? 130), (s) => -(s.spare ?? 99)],
};

test('bản khó khó hơn mặc định và khó dần theo hard', () => {
  for (const id of HARD_IDS) {
    for (const seed of SEEDS) {
      const states = [undefined, 1, 2, 3].map((hard) => begin(id, seed, 3000, hard).s);
      for (const [i, metric] of METRICS[id].entries()) {
        const values = states.map(metric);
        assert.ok(values[1] >= values[0] && values[2] >= values[1] && values[3] >= values[2] && values[3] > values[0], `${id} #${i}: ${values}`);
      }
      assert.ok(METRICS[id].some((m) => m(states[1]) > m(states[0])), `${id}: hard 1 không khó hơn`);
    }
  }
});

test('bản khó: 30 Hz và 120 Hz ra cùng kết quả', () => {
  for (const id of HARD_IDS) {
    for (const hard of [1, 2, 3]) {
      for (const seed of SEEDS.slice(0, 30)) {
        for (const way of ['pointer', 'keys', null]) {
          const inputs = way ? solve({ challenge: id, seed, limit: 3000, hard }, way).inputs : [];
          const [a, b] = [1000 / 30, 1000 / 120].map((tick) => {
            const play = begin(id, seed, 3000, hard);
            const ticks = Array.from({ length: Math.ceil(3100 / tick) }, (_, i) => ({ k: 'tick', t: i * tick }));
            for (const e of [...ticks, ...inputs].sort((x, y) => x.t - y.t)) feed(play, e);
            return [play.done, play.at];
          });
          assert.deepEqual(a, b, `${id} hard ${hard} seed ${seed} ${way}`);
        }
      }
    }
  }
});

test('bản khó: vùng nhận không nhỏ hơn 60 đơn vị', () => {
  for (const hard of [1, 2, 3]) {
    const s = (id) => begin(id, 1, 3000, hard).s;
    const [near, farthest] = s('umbrella').reach;
    const radii = [s('bridge').band, (farthest - near) / 2, s('shark').close, s('wire').r, s('window').r, s('bee').r, s('bee').slack, s('pigeons').r];
    assert.ok(radii.every((r) => r >= 60), `hard ${hard}: ${radii}`);
    // vẽ theo đúng cung gợi ý (bán kính 235, web/scenes.js) phải che được
    for (const seed of SEEDS) {
      const play = begin('umbrella', seed, 3000, hard);
      let t = REACT;
      while (!play.done && t < 3000) {
        for (const e of stroke(arc(play.s.hx, 780, 235, play.s.slant * 35 - 45, play.s.slant * 35 + 45), t)) feed(play, e);
        t += 500;
      }
      assert.equal(play.done, 'win', `hard ${hard} seed ${seed}`);
    }
  }
});

test('bản khó: ngón tay đặt sẵn lúc khung mở không tính là trượt', () => {
  for (const id of ['boat', 'pigeons']) {
    const play = begin(id, 1, 3000, 3);
    feed(play, { k: 'down', x: 10, y: 10, t: 0 });
    feed(play, { k: 'up', x: 10, y: 10, t: 100 });
    assert.deepEqual([play.done, play.s.slips], [null, 0], id);
  }
});

test('bản khó: gõ bừa ở lỗ thuyền và bồ câu thì thua', () => {
  for (const id of ['boat', 'pigeons']) {
    for (const hard of [1, 2, 3]) {
      for (const limit of LIMITS) {
        for (const seed of SEEDS) {
          const play = begin(id, seed, limit, hard);
          for (let t = REACT; t < limit && !play.done; t += KEY_GAP) feed(play, { k: 'key', key: 'ok', t });
          assert.equal(play.done, 'fail', `${id} hard ${hard} seed ${seed} limit ${limit}`);
        }
      }
    }
  }
});

// Kéo liền một nét từ lúc REACT, lặp lại đến hết giờ: người chơi không nhìn màn hình.
function blind(play, path) {
  for (let t = REACT; t < play.limit && !play.done;) {
    const events = stroke(path(play.s), t);
    for (const e of events) feed(play, e);
    t = events.at(-1).t + KEY_GAP;
  }
  feed(play, { k: 'tick', t: play.limit });
}

test('bản khó: quét nửa vòng tròn quanh bé không che được thiên thạch', () => {
  for (const hard of [1, 2, 3]) {
    for (const seed of SEEDS) {
      for (const [from, to] of [[-90, 90], [90, -90], [-75, 75], [75, -75]]) {
        for (const r of [200, 235, 290]) {
          const play = begin('umbrella', seed, 5400, hard);
          blind(play, (s) => [...arc(s.hx, 780, r, from, to), ...arc(s.hx, 780, r, to, from)]);
          assert.equal(play.done, 'fail', `một nét hard ${hard} seed ${seed} ${from} r ${r}`);
          const again = begin('umbrella', seed, 5400, hard);
          blind(again, (s) => arc(s.hx, 780, r, from, to));
          assert.equal(again.done, 'fail', `nhiều nét hard ${hard} seed ${seed} ${from} r ${r}`);
        }
      }
    }
  }
});

test('bản khó: kéo lê khắp khung không đuổi được bồ câu', () => {
  const scrub = [];
  for (let y = 0; y <= 1000; y += 150) scrub.push(...(y % 300 ? [[1000, y], [0, y]] : [[0, y], [1000, y]]));
  for (const hard of [1, 2, 3]) {
    for (const limit of LIMITS) {
      for (const seed of SEEDS) {
        const play = begin('pigeons', seed, limit, hard);
        blind(play, () => scrub);
        assert.equal(play.done, 'fail', `hard ${hard} seed ${seed} limit ${limit}`);
      }
    }
  }
});

// Bấm xoay vòng ba hướng mà không nhìn: số lần sai có hạn nên phần lớn phải thua.
test('bản khó: bấm xoay vòng ba phím hướng phần lớn không che được thiên thạch', () => {
  const orders = [['left', 'up', 'right'], ['left', 'right', 'up'], ['up', 'left', 'right'],
    ['up', 'right', 'left'], ['right', 'left', 'up'], ['right', 'up', 'left'], ['left', 'up', 'right', 'up']];
  for (const [hard, most] of [[1, 0.4], [2, 0.2], [3, 0.12]]) {
    let wins = 0;
    for (const seed of SEEDS) {
      for (const order of orders) {
        const play = begin('umbrella', seed, 5400, hard);
        for (let t = REACT, i = 0; t < play.limit && !play.done; t += KEY_GAP, i++) {
          feed(play, { k: 'key', key: order[i % order.length], t });
        }
        if (play.done === 'win') wins++;
      }
    }
    const share = wins / (SEEDS.length * orders.length);
    assert.ok(share <= most, `hard ${hard}: ${share}`);
  }
});

test('bản khó: ô che được sai 1, 1, 0 lần, bằng phím hay bằng nét', () => {
  const ways = {
    key: (play) => feed(play, { k: 'key', key: ['left', 'up', 'right'][(play.s.slant + 2) % 3], t: REACT }),
    stroke(play) {
      const c = (((play.s.slant + 2) % 3) - 1) * 35;
      for (const e of stroke(arc(play.s.hx, 780, 250, c - 45, c + 45), REACT)) feed(play, e);
    },
  };
  for (const [way, wrong] of Object.entries(ways)) {
    for (const [hard, spare] of [[1, 1], [2, 1], [3, 0]]) {
      for (const seed of SEEDS) {
        const play = begin('umbrella', seed, 5400, hard);
        for (let i = 0; i < spare; i++) {
          wrong(play);
          assert.deepEqual([play.done, play.s.wave], [null, 0], `${way} hard ${hard} seed ${seed}`);
        }
        wrong(play);
        assert.equal(play.done, 'fail', `${way} hard ${hard} seed ${seed}`);
      }
    }
  }
});

// Vàng: bản mặc định không được đổi. Băm cảnh và turnAt (không băm nét vẽ, tránh lệch số thực giữa các bản Node).
test('không truyền hard: cảnh và chuỗi lượt giống hệt trước khi thêm bản khó', () => {
  const hash = createHash('sha256');
  for (const id of IDS) {
    for (const limit of [6000, ...LIMITS]) for (const seed of SEEDS) hash.update(JSON.stringify(begin(id, seed, limit)));
  }
  for (const seed of SEEDS) for (let turn = 1; turn <= 60; turn++) hash.update(JSON.stringify(turnAt(seed, turn)));
  assert.equal(hash.digest('hex'), 'b746ce7e269e3a237afd2f6a9312dc0f057563d222a79e9758ae19630f7e5689');
});
