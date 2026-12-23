// Luật và phần logic của 8 thử thách ở chế độ Thoát nạn. Chạy cả trong Node lẫn trình duyệt.
// Hợp đồng: docs/escape-mode.md. Phần vẽ ở web/scenes.js.
import {
  ESCAPE_LIVES, ESCAPE_LIFE_STREAK, ESCAPE_TIME_MS, ESCAPE_MIN_TIME_MS, ESCAPE_STEP_TURNS,
} from './config.js';

// mulberry32
export function random(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const int = (rand, a, b) => a + Math.floor(rand() * (b - a + 1)); // nguyên, gồm cả hai đầu
function shuffle(rand, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(rand, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const range = (n) => Array.from({ length: n }, (_, i) => i);

export function limitAt(turn) {
  const ms = ESCAPE_TIME_MS * 0.9 ** Math.floor((turn - 1) / ESCAPE_STEP_TURNS);
  return Math.max(ESCAPE_MIN_TIME_MS, Math.round(ms / 100) * 100);
}

export function turnAt(seed, turn) {
  const rand = random(seed);
  const ids = Object.keys(CHALLENGES);
  const n = ids.length;
  let bag, seeds, last;
  for (let left = turn; left > 0; left -= n) {
    bag = shuffle(rand, ids);
    if (bag[0] === last) [bag[0], bag[n - 1]] = [bag[n - 1], bag[0]];
    last = bag[n - 1];
    seeds = bag.map(() => rand() * 2 ** 32);
  }
  const i = (turn - 1) % n;
  return { challenge: bag[i], seed: seeds[i], limit: limitAt(turn) };
}

export const newPlayer = () => ({ score: 0, gained: 0, lives: ESCAPE_LIVES, streak: 0, out: null });

export function settle(p, turn, win, ms, limit) {
  p.gained = win ? 100 + Math.round((50 * (limit - ms)) / limit) : 0;
  p.score += p.gained;
  p.streak = win ? p.streak + 1 : 0;
  if (!win) p.lives--;
  else if (p.streak % ESCAPE_LIFE_STREAK === 0) p.lives = Math.min(ESCAPE_LIVES, p.lives + 1);
  if (p.lives === 0) p.out = turn;
}

export function ranked(players) {
  const lasted = (p) => p.out ?? Infinity;
  const above = (a, b) => lasted(a) > lasted(b) || (lasted(a) === lasted(b) && a.score > b.score);
  return players.map((p) => ({ ...p, rank: 1 + players.filter((q) => above(q, p)).length }))
    .sort((a, b) => a.rank - b.rank);
}

const part = (limit, share) => Math.round(limit * share);
const near = (e, x, y, d) => Math.hypot(e.x - x, e.y - y) <= d;

// Điểm nhấn, hoặc đoạn vừa kéo, có đi qua trong vòng d quanh (x, y) không.
function swept({ x, y, x0 = x, y0 = y }, cx, cy, d) {
  const [dx, dy] = [x - x0, y - y0];
  const f = ((cx - x0) * dx + (cy - y0) * dy) / (dx * dx + dy * dy || 1);
  const k = Math.min(1, Math.max(0, f));
  return near({ x: x0 + k * dx, y: y0 + k * dy }, cx, cy, d);
}

// Quy tắc nonzero; path là [x, y, ...], tự khép.
function inside(path, x, y) {
  let winding = 0;
  for (let i = 0; i < path.length; i += 2) {
    const [x1, y1] = [path[i], path[i + 1]];
    const [x2, y2] = [path[(i + 2) % path.length], path[(i + 3) % path.length]];
    if ((y1 <= y) === (y2 <= y)) continue;
    const side = (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1);
    if (y1 <= y ? side > 0 : side < 0) winding += y1 <= y ? 1 : -1;
  }
  return winding !== 0;
}

// Chọn đích bằng phím. `usable` là mảng boolean theo đích. Trả đích được `ok`, hoặc -1.
const DIR = { left: -1, up: -1, right: 1, down: 1 };
function choose(s, e, usable) {
  const n = usable.length;
  const step = (from, d) => {
    const next = range(n).map((i) => (from + i * d + n * n) % n).find((i) => usable[i]);
    if (next !== undefined) s.pick = next;
  };
  if (!usable[s.pick]) step(s.pick, 1);
  if (e.k !== 'key') return -1;
  if (DIR[e.key]) step(s.pick + DIR[e.key], DIR[e.key]);
  return e.key === 'ok' && usable[s.pick] ? s.pick : -1;
}

const WIRE = [180, 500];
const SOCKETS = [[820, 250], [820, 500], [820, 750]];
const BREAD = [500, 760];
const LANDING = 270; // chim đậu ở mép đĩa; xa hơn 2 x 130 để tay chà trên bánh không với tới
const FLIGHT = 0.4;

export const CHALLENGES = {
  bridge: {
    minMs: () => 300,
    setup(rand) {
      const xl = int(rand, 260, 330);
      const yl = int(rand, 480, 620);
      return { xl, xr: xl + int(rand, 300, 420), yl, yr: yl + int(rand, -80, 80), path: [], side: null, plank: 0 };
    },
    on(s, e) {
      if (e.k === 'key' && e.key === 'right') {
        s.plank = Math.min(1, s.plank + 60 / (s.xr - s.xl));
        if (s.plank > 0.999) return true; // 7 lần 60/420 cộng lại hụt 1 một chút
      }
      if (e.k === 'down' || e.k === 'up') { s.path = []; s.side = null; }
      if (e.k !== 'down' && e.k !== 'move') return;
      s.path.push(e.x, e.y);
      const { x0 = e.x, y0 = e.y } = e;
      const n = Math.ceil(Math.hypot(e.x - x0, e.y - y0) / 10) || 1;
      for (let i = 1; i <= n; i++) {
        const x = x0 + ((e.x - x0) * i) / n;
        const y = y0 + ((e.y - y0) * i) / n;
        const side = x >= s.xl - 200 && x <= s.xl + 40 && Math.abs(y - s.yl) <= 90 ? 'L'
          : x >= s.xr - 40 && x <= s.xr + 200 && Math.abs(y - s.yr) <= 90 ? 'R' : null;
        if (side && s.side && side !== s.side) return true;
        if (side) s.side = side;
        else if (y < Math.min(s.yl, s.yr) - 220 || y > Math.max(s.yl, s.yr) + 220) s.side = null;
      }
    },
  },

  umbrella: {
    minMs: () => 300,
    setup: (rand) => ({ hx: int(rand, 300, 700), slant: int(rand, -1, 1), path: [], hits: Array(5).fill(false) }),
    on(s, e) {
      if (e.k === 'key') return { left: -1, up: 0, right: 1 }[e.key] === s.slant || undefined;
      if (e.k === 'down' || e.k === 'up') { s.path = []; s.hits.fill(false); }
      if (e.k === 'down' || e.k === 'move') s.path.push(e.x, e.y);
      if (e.k !== 'move') return;
      s.hits.forEach((_, i) => {
        const a = ((s.slant * 35 + i * 20 - 40) * Math.PI) / 180;
        const [dx, dy] = [Math.sin(a), -Math.cos(a)];
        // Độ lệch khỏi tia và khoảng cách dọc theo tia, ở hai đầu đoạn vừa kéo.
        const off = (x, y) => (x - s.hx) * dy - (y - 780) * dx;
        const along = (x, y) => (x - s.hx) * dx + (y - 780) * dy;
        const [o0, o1] = [off(e.x0, e.y0), off(e.x, e.y)];
        if (o0 * o1 > 0 || o0 === o1) return;
        const f = o0 / (o0 - o1);
        const d = along(e.x0, e.y0) * (1 - f) + along(e.x, e.y) * f;
        if (d >= 150 && d <= 480) s.hits[i] = true;
      });
      if (s.hits.every(Boolean)) return true;
    },
  },

  shark: {
    minMs: () => 400,
    setup(rand) {
      const cells = range(6);
      cells.splice(int(rand, 0, 5), 1);
      const shark = int(rand, 0, 4);
      return {
        items: cells.map((c, i) => ({
          x: 200 + 300 * (c % 3) + int(rand, -40, 40),
          y: (c < 3 ? 330 : 700) + int(rand, -40, 40),
          shark: i === shark,
          look: int(rand, 0, 3),
        })),
        path: [],
        pick: 0,
      };
    },
    on(s, e) {
      const i = choose(s, e, s.items.map(() => true));
      if (i >= 0) return s.items[i].shark;
      if (e.k === 'down') s.path = [];
      if (e.k === 'down' || e.k === 'move' || e.k === 'up') s.path.push(e.x, e.y);
      if (e.k !== 'up') return;
      const path = s.path;
      s.path = [];
      if (!near(e, path[0], path[1], 200)) return;
      const caught = s.items.filter((o) => inside(path, o.x, o.y));
      if (caught.length === 0) return;
      s.path = path; // có kết quả thì giữ nét để vẽ
      return caught.every((o) => o.shark);
    },
  },

  boat: {
    minMs: (limit) => part(limit, 0.25),
    setup(rand, limit) {
      const cells = shuffle(rand, range(8));
      return {
        holes: [0, 0, 0.15, 0.3].map((share, i) => ({
          x: 200 + 200 * (cells[i] % 4) + int(rand, -20, 20),
          y: (cells[i] < 4 ? 560 : 740) + int(rand, -20, 20),
          from: part(limit, share),
          plugged: null,
        })),
        pick: 0,
      };
    },
    on(s, e) {
      const open = s.holes.map((h) => h.plugged === null && e.t >= h.from);
      let i = choose(s, e, open);
      if (e.k === 'down') {
        const far = (h) => Math.hypot(h.x - e.x, h.y - e.y);
        const [hole] = s.holes.filter((h, j) => open[j] && far(h) <= 90).sort((a, b) => far(a) - far(b));
        i = s.holes.indexOf(hole);
      }
      if (i < 0) return;
      s.holes[i].plugged = e.t;
      if (s.holes.every((h) => h.plugged !== null)) return true;
    },
  },

  wire: {
    minMs: () => 300,
    setup(rand) {
      const sockets = shuffle(rand, range(4)).slice(0, 3);
      return { want: sockets[int(rand, 0, 2)], sockets, wire: null, pick: 0 };
    },
    on(s, e) {
      let i = choose(s, e, [true, true, true]);
      if (e.k === 'down') s.wire = near(e, ...WIRE, 130) ? [e.x, e.y] : null;
      if (e.k === 'move' && s.wire) s.wire = [e.x, e.y];
      if (e.k === 'up' && s.wire) {
        i = SOCKETS.findIndex(([x, y]) => near(e, x, y, 120));
        s.wire = null;
      }
      if (i < 0) return;
      s.wire = [...SOCKETS[i]];
      return s.sockets[i] === s.want;
    },
  },

  window: {
    minMs: () => 500,
    setup(rand) {
      const dirty = Array(35).fill(false);
      for (const i of shuffle(rand, range(35)).slice(0, 25)) dirty[i] = true;
      return { dirty, left: 20, sponge: null };
    },
    on(s, e) {
      const wipe = (hit) => s.dirty.forEach((d, i) => {
        if (!d || !hit(200 + 100 * (i % 7), 300 + 100 * Math.floor(i / 7))) return;
        s.dirty[i] = false;
        s.left = Math.max(0, s.left - 1);
      });
      if (e.k === 'key' && DIR[e.key]) {
        const block = () => wipe((x, y) => Math.abs(x - s.sponge[0]) <= 100 && Math.abs(y - s.sponge[1]) <= 100);
        if (!s.sponge) { s.sponge = [300, 400]; block(); }
        const flat = e.key === 'left' || e.key === 'right';
        // Con trỏ có thể để miếng lau ở chỗ bất kỳ: đưa về nấc gần nhất rồi mới đi.
        const snap = (v, first, count, d) =>
          first + 200 * Math.min(count - 1, Math.max(0, Math.round((v - first) / 200) + d));
        s.sponge = [snap(s.sponge[0], 300, 3, flat ? DIR[e.key] : 0), snap(s.sponge[1], 400, 2, flat ? 0 : DIR[e.key])];
        block();
      }
      if (e.k === 'down' || e.k === 'move') {
        s.sponge = [e.x, e.y];
        wipe((x, y) => swept(e, x, y, 80));
      }
      if (e.k === 'up') s.sponge = null;
      if (s.left === 0) return true;
    },
  },

  bee: {
    minMs: (limit) => part(limit, 0.75),
    setup: (rand) => ({
      x: int(rand, 350, 650), y: int(rand, 400, 600), fromLeft: rand() < 0.5, held: null, at: null,
    }),
    on(s, e, limit) {
      const land = part(limit, 0.35);
      const leave = part(limit, 0.8);
      if (e.t < land) {
        if (e.k === 'down' || e.k === 'move') s.held = near(e, s.x, s.y, 110) ? [e.x, e.y] : null;
        if (e.k === 'key' && e.key === 'ok') s.held = [s.x, s.y];
        if (e.k === 'up' || e.k === 'keyup') s.held = null;
        return;
      }
      // Từ đây `held` là điểm giữ lúc ong đáp, không đổi nữa.
      if (!s.held) { s.at = land; return false; }
      if (e.t >= leave) { s.at = leave; return true; }
      if (e.k === 'up' || e.k === 'keyup' || (e.k === 'move' && !near(e, ...s.held, 70))) return false;
    },
  },

  pigeons: {
    minMs: (limit) => part(limit, 0.45),
    setup(rand, limit) {
      const starts = shuffle(rand, [[0, 200], [0, 550], [250, 0], [750, 0], [1000, 200], [1000, 550]]);
      return {
        birds: starts.slice(0, 4).map(([x0, y0], i) => {
          const k = LANDING / Math.hypot(x0 - BREAD[0], y0 - BREAD[1]);
          return {
            x0, y0,
            x1: Math.round(BREAD[0] + (x0 - BREAD[0]) * k),
            y1: Math.round(BREAD[1] + (y0 - BREAD[1]) * k),
            from: part(limit, 0.05 + 0.15 * i),
            gone: null,
          };
        }),
        pick: 0,
        at: null,
      };
    },
    on(s, e, limit) {
      const flight = part(limit, FLIGHT);
      const landed = s.birds.find((b) => b.gone === null && e.t >= b.from + flight);
      if (landed) { s.at = landed.from + flight; return false; }
      const flying = s.birds.map((b) => b.gone === null && e.t >= b.from);
      if (!flying[s.pick]) s.pick = 0; // mặc định là con sớm nhất đang bay
      const picked = choose(s, e, flying);
      s.birds.forEach((b, i) => {
        if (!flying[i]) return;
        const u = (e.t - b.from) / flight;
        const touched = (e.k === 'down' || e.k === 'move') &&
          swept(e, b.x0 + (b.x1 - b.x0) * u, b.y0 + (b.y1 - b.y0) * u, 130);
        if (i === picked || touched) b.gone = e.t;
      });
      if (s.birds.every((b) => b.gone !== null)) return true;
    },
  },
};

// --- Bản khó (`hard` 1-3) cho 30 màn (docs/local-games.md) ---
// Không truyền `hard` thì không đi qua đoạn này: trạng thái mặc định giữ nguyên từng byte.

const BASE = { ...CHALLENGES }; // bản mặc định, giữ trước khi ghép
const lv = (hard, list) => list[hard - 1];
// Lần bấm hay chạm không trúng gì: quá `spare` lần là thua, để không gõ bừa được.
// t = 0 là ngón tay đã đặt sẵn lúc khung mở (web/escape.js open()), không tính là bấm trượt.
const slip = (s, e) => e.t > 0 && (e.k === 'down' || (e.k === 'key' && e.key === 'ok')) && ++s.slips > s.spare;

const HARD = {
  // Hai mố hẹp hơn; bằng phím thì mỗi nấc ván ngắn hơn nên phải bấm nhiều lần hơn.
  bridge: {
    setup: (rand, limit, hard) => ({ ...BASE.bridge.setup(rand), band: lv(hard, [80, 70, 60]), step: lv(hard, [40, 30, 24]) }),
    on(s, e) {
      if (e.k === 'key' && e.key === 'right') {
        s.plank = Math.min(1, s.plank + s.step / (s.xr - s.xl));
        if (s.plank > 0.999) return true;
      }
      if (e.k === 'down' || e.k === 'up') { s.path = []; s.side = null; }
      if (e.k !== 'down' && e.k !== 'move') return;
      s.path.push(e.x, e.y);
      const { x0 = e.x, y0 = e.y } = e;
      const n = Math.ceil(Math.hypot(e.x - x0, e.y - y0) / 10) || 1;
      for (let i = 1; i <= n; i++) {
        const x = x0 + ((e.x - x0) * i) / n;
        const y = y0 + ((e.y - y0) * i) / n;
        const side = x >= s.xl - 200 && x <= s.xl + 40 && Math.abs(y - s.yl) <= s.band ? 'L'
          : x >= s.xr - 40 && x <= s.xr + 200 && Math.abs(y - s.yr) <= s.band ? 'R' : null;
        if (side && s.side && side !== s.side) return true;
        if (side) s.side = side;
        else if (y < Math.min(s.yl, s.yr) - 220 || y > Math.max(s.yl, s.yr) + 220) s.side = null;
      }
    },
  },

  // Nhiều đợt thiên thạch: che xong đợt này mới lộ hướng đợt sau. Sai hướng là về đợt đầu; sai quá số lần cho phép (1, 1, 0 theo hard) là thua.
  // Một nét được xét khi nhấc tay, và không được quét sang hướng khác (lệch quá 65 độ) để quét bừa không ăn.
  umbrella: {
    setup(rand, limit, hard) {
      const s = BASE.umbrella.setup(rand);
      const seq = [s.slant];
      while (seq.length < lv(hard, [2, 3, 3])) seq.push(((seq.at(-1) + 1 + int(rand, 1, 2)) % 3) - 1);
      const reach = lv(hard, [[150, 350], [160, 320], [175, 295]]);
      return { ...s, seq, wave: 0, reach, spent: false, spare: lv(hard, [1, 1, 0]), slips: 0 };
    },
    on(s, e) {
      const aim = (wave) => {
        s.wave = wave;
        s.slant = s.seq[wave];
        s.path = [];
        s.hits.fill(false);
      };
      // Trả false khi hết lượt sai: thua.
      const wrong = () => (++s.slips > s.spare ? false : aim(0));
      const blocked = () => (s.wave === s.seq.length - 1 ? true : aim(s.wave + 1));
      if (e.k === 'key') {
        const way = { left: -1, up: 0, right: 1 }[e.key];
        if (way === undefined) return;
        return way === s.slant ? blocked() : wrong();
      }
      if (e.k === 'up' && !s.spent && s.hits.every(Boolean)) return blocked();
      if (e.k === 'down' || e.k === 'up') { s.path = []; s.hits.fill(false); s.spent = false; }
      if (e.k === 'down' || e.k === 'move') s.path.push(e.x, e.y);
      if (e.k !== 'move' || s.spent) return;
      // Đoạn vừa kéo cắt tia `deg` độ ở cách chân ô bao xa; null là không cắt.
      const cross = (deg) => {
        const a = (deg * Math.PI) / 180;
        const [dx, dy] = [Math.sin(a), -Math.cos(a)];
        const off = (x, y) => (x - s.hx) * dy - (y - 780) * dx;
        const along = (x, y) => (x - s.hx) * dx + (y - 780) * dy;
        const [o0, o1] = [off(e.x0, e.y0), off(e.x, e.y)];
        if (o0 * o1 > 0 || o0 === o1) return null;
        const f = o0 / (o0 - o1);
        return along(e.x0, e.y0) * (1 - f) + along(e.x, e.y) * f;
      };
      if ([-65, 65].some((side) => cross(s.slant * 35 + side) >= 60)) {
        s.spent = true;
        s.hits.fill(false);
        return wrong();
      }
      s.hits.forEach((_, i) => {
        const d = cross(s.slant * 35 + i * 20 - 40);
        if (d !== null && d >= s.reach[0] && d <= s.reach[1]) s.hits[i] = true;
      });
    },
  },

  // Nhiều cá mập, phải bắt đủ. Khoanh hay chọn trúng phao là thua.
  shark: {
    setup(rand, limit, hard) {
      const s = BASE.shark.setup(rand);
      const fish = shuffle(rand, range(5)).slice(0, lv(hard, [2, 3, 4]));
      s.items.forEach((o, i) => Object.assign(o, { shark: fish.includes(i), caught: false }));
      return { ...s, close: lv(hard, [150, 110, 80]) };
    },
    on(s, e) {
      const catchAll = (list) => {
        const bad = list.find((o) => !o.shark);
        if (bad) return false;
        for (const o of list) o.caught = true;
        return s.items.every((o) => !o.shark || o.caught) || undefined;
      };
      const i = choose(s, e, s.items.map((o) => !o.caught));
      if (i >= 0) return catchAll([s.items[i]]);
      if (e.k === 'down') s.path = [];
      if (e.k === 'down' || e.k === 'move' || e.k === 'up') s.path.push(e.x, e.y);
      if (e.k !== 'up') return;
      const path = s.path;
      s.path = [];
      if (!near(e, path[0], path[1], s.close)) return;
      const caught = s.items.filter((o) => !o.caught && inside(path, o.x, o.y));
      if (caught.length === 0) return;
      s.path = path;
      return catchAll(caught);
    },
  },

  // Nhiều lỗ hơn, vỡ theo ba đợt. Chạm hay bấm vào chỗ không có lỗ quá số lần cho phép là thua.
  boat: {
    setup(rand, limit, hard) {
      const cells = shuffle(rand, range(8));
      return {
        spare: lv(hard, [2, 1, 0]),
        slips: 0,
        holes: [0, 0, 0.4, 0.4, 0.65, 0.65, 0.65].slice(0, 4 + hard).map((share, i) => ({
          x: 200 + 200 * (cells[i] % 4) + int(rand, -20, 20),
          y: (cells[i] < 4 ? 560 : 740) + int(rand, -20, 20),
          from: part(limit, share),
          plugged: null,
        })),
        pick: 0,
      };
    },
    on(s, e) {
      const open = s.holes.map((h) => h.plugged === null && e.t >= h.from);
      let i = choose(s, e, open);
      if (e.k === 'down') {
        const far = (h) => Math.hypot(h.x - e.x, h.y - e.y);
        const [hole] = s.holes.filter((h, j) => open[j] && far(h) <= 90).sort((a, b) => far(a) - far(b));
        i = s.holes.indexOf(hole);
      }
      if (i < 0) return slip(s, e) ? false : undefined;
      s.holes[i].plugged = e.t;
      if (s.holes.every((h) => h.plugged !== null)) return true;
    },
  },

  // Nối lần lượt nhiều phích, vùng nhận phích hẹp hơn.
  wire: {
    setup(rand, limit, hard) {
      const s = BASE.wire.setup(rand);
      const queue = shuffle(rand, s.sockets).slice(0, lv(hard, [2, 2, 3]));
      return { ...s, queue, want: queue[0], step: 0, r: lv(hard, [110, 100, 92]) };
    },
    on(s, e) {
      let i = choose(s, e, [true, true, true]);
      if (e.k === 'down') s.wire = near(e, ...WIRE, 130) ? [e.x, e.y] : null;
      if (e.k === 'move' && s.wire) s.wire = [e.x, e.y];
      if (e.k === 'up' && s.wire) {
        i = SOCKETS.findIndex(([x, y]) => near(e, x, y, s.r));
        s.wire = null;
      }
      if (i < 0) return;
      const right = s.sockets[i] === s.want;
      if (right && s.step < s.queue.length - 1) { s.want = s.queue[++s.step]; return; }
      s.wire = [...SOCKETS[i]];
      return right;
    },
  },

  // Nhiều mứt hơn, phải lau sạch hết, miếng lau nhỏ hơn; bằng phím thì mỗi lần chỉ lau một hàng ba ô.
  window: {
    setup(rand, limit, hard) {
      const dirty = Array(35).fill(false);
      const count = lv(hard, [28, 30, 32]);
      for (const i of shuffle(rand, range(35)).slice(0, count)) dirty[i] = true;
      return { dirty, left: count, sponge: null, r: lv(hard, [75, 68, 60]) };
    },
    on(s, e) {
      const wipe = (hit) => s.dirty.forEach((d, i) => {
        if (!d || !hit(200 + 100 * (i % 7), 300 + 100 * Math.floor(i / 7))) return;
        s.dirty[i] = false;
        s.left--;
      });
      if (e.k === 'key' && DIR[e.key]) {
        const row = () => wipe((x, y) => Math.abs(x - s.sponge[0]) <= 100 && y === s.sponge[1]);
        if (!s.sponge) { s.sponge = [300, 300]; row(); }
        const flat = e.key === 'left' || e.key === 'right';
        const snap = (v, first, gap, count, d) => first + gap * Math.min(count - 1, Math.max(0, Math.round((v - first) / gap) + d));
        s.sponge = [snap(s.sponge[0], 300, 200, 3, flat ? DIR[e.key] : 0), snap(s.sponge[1], 300, 100, 5, flat ? 0 : DIR[e.key])];
        row();
      }
      if (e.k === 'down' || e.k === 'move') {
        s.sponge = [e.x, e.y];
        wipe((x, y) => swept(e, x, y, s.r));
      }
      if (e.k === 'up') s.sponge = null;
      if (s.left === 0) return true;
    },
  },

  // Ong đáp sớm hơn, đậu lâu hơn, mũi nhỏ hơn và tay được xê dịch ít hơn.
  bee: {
    minMs: (limit, hard) => part(limit, lv(hard, [0.85, 0.88, 0.92])),
    setup: (rand, limit, hard) => ({
      ...BASE.bee.setup(rand),
      land: lv(hard, [0.28, 0.24, 0.2]),
      leave: lv(hard, [0.85, 0.88, 0.92]),
      r: lv(hard, [90, 80, 70]),
      slack: lv(hard, [66, 63, 60]),
    }),
    on(s, e, limit) {
      const land = part(limit, s.land);
      const leave = part(limit, s.leave);
      if (e.t < land) {
        if (e.k === 'down' || e.k === 'move') s.held = near(e, s.x, s.y, s.r) ? [e.x, e.y] : null;
        if (e.k === 'key' && e.key === 'ok') s.held = [s.x, s.y];
        if (e.k === 'up' || e.k === 'keyup') s.held = null;
        return;
      }
      if (!s.held) { s.at = land; return false; }
      if (e.t >= leave) { s.at = leave; return true; }
      if (e.k === 'up' || e.k === 'keyup' || (e.k === 'move' && !near(e, ...s.held, s.slack))) return false;
    },
  },

  // Đông chim hơn, bay nhanh hơn, đến theo từng cặp; bấm hay chạm trượt quá số lần cho phép là thua.
  // Chỉ chạm mới đuổi được chim: kéo lê khắp khung không ăn.
  pigeons: {
    setup(rand, limit, hard) {
      const starts = shuffle(rand, [[0, 200], [0, 550], [250, 0], [750, 0], [1000, 200], [1000, 550]]);
      return {
        birds: starts.slice(0, lv(hard, [5, 6, 6])).map(([x0, y0], i) => {
          const k = LANDING / Math.hypot(x0 - BREAD[0], y0 - BREAD[1]);
          return {
            x0, y0,
            x1: Math.round(BREAD[0] + (x0 - BREAD[0]) * k),
            y1: Math.round(BREAD[1] + (y0 - BREAD[1]) * k),
            from: part(limit, [0.04, 0.34, 0.64][Math.floor(i / 2)]),
            gone: null,
          };
        }),
        flight: part(limit, lv(hard, [0.34, 0.3, 0.27])),
        r: lv(hard, [110, 100, 90]),
        spare: lv(hard, [2, 1, 0]),
        slips: 0,
        pick: 0,
        at: null,
      };
    },
    on(s, e) {
      const landed = s.birds.find((b) => b.gone === null && e.t >= b.from + s.flight);
      if (landed) { s.at = landed.from + s.flight; return false; }
      const flying = s.birds.map((b) => b.gone === null && e.t >= b.from);
      if (!flying[s.pick]) s.pick = 0;
      const picked = choose(s, e, flying);
      let hit = false;
      s.birds.forEach((b, i) => {
        if (!flying[i]) return;
        const u = (e.t - b.from) / s.flight;
        const touched = e.k === 'down' &&
          near(e, b.x0 + (b.x1 - b.x0) * u, b.y0 + (b.y1 - b.y0) * u, s.r);
        if (i === picked || touched) { b.gone = e.t; hit = true; }
      });
      if (s.birds.every((b) => b.gone !== null)) return true;
      if (!hit && slip(s, e)) return false;
    },
  },
};

// Ghép bản khó vào từng thử thách; thứ tự khóa giữ nguyên vì turnAt xáo theo đó.
for (const id of Object.keys(BASE)) {
  const base = BASE[id];
  const tough = HARD[id];
  CHALLENGES[id] = {
    minMs: (limit, hard) => (hard && tough.minMs ? tough.minMs(limit, hard) : base.minMs(limit)),
    setup: (rand, limit, hard) => (hard ? tough.setup(rand, limit, hard) : base.setup(rand, limit)),
    on: (s, e, limit, hard) => (hard ? tough.on(s, e, limit, hard) : base.on(s, e, limit)),
  };
}

export const begin = (challenge, seed, limit, hard) => ({
  challenge, limit, ...(hard && { hard }), s: CHALLENGES[challenge].setup(random(seed), limit, hard), done: null, at: null, last: null,
});

export function feed(play, e) {
  if (play.done) return play;
  const { challenge, limit, hard, s, last } = play;
  // Đã thắng nhưng sớm hơn minMs: đợi đến mốc đó mới báo, vì server bỏ kết quả sớm hơn.
  if (play.at !== null) {
    if (e.t >= play.at) play.done = 'win';
    return play;
  }
  if (e.t >= limit) return Object.assign(play, { done: 'fail', at: limit });
  if (e.k === 'move' || e.k === 'up') {
    if (!last) return play;
    if (e.k === 'move') e = { ...e, x0: last[0], y0: last[1] };
  }
  if (e.k === 'down' || e.k === 'move') play.last = [e.x, e.y];
  if (e.k === 'up') play.last = null;
  const { on, minMs } = CHALLENGES[challenge];
  const result = on(s, e, limit, hard);
  if (result === undefined) return play;
  play.at = s.at ?? Math.round(e.t);
  if (!result) play.done = 'fail';
  else if (e.t >= minMs(limit, hard)) play.done = 'win';
  else play.at = minMs(limit, hard);
  return play;
}
