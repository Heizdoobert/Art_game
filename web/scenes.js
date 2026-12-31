// Hình vẽ của chế độ Thoát nạn: 6 nhân vật và 16 cảnh. Hợp đồng: docs/escape-mode.md, mục "Vẽ", và docs/escape-levels.md.
// Mọi hình chỉ phụ thuộc tham số truyền vào: không đồng hồ, không ngẫu nhiên, không trạng thái.
import { COLORS } from '../shared/palette.js';

const [PAPER, INK, RED, ORANGE, YELLOW, GREEN, BLUE, PINK, BROWN] = COLORS;
const SKY = '#CBEAF6';
const HAZE = '#A9D3E6';
const NIGHT = '#2A2F63';
const WATER = '#8ADBE8';
const FOAM = '#D9F7FB';
const JET = '#4DB9DC';
const GRASS = '#A8D98A';
const EARTH = '#B97C4C';
const WOOD = '#EBC08A';
const METAL = '#B8C4CF';
const SLATE = '#566B8A';
const CREAM = '#FFF0C4';
const GLOW = '#FFE27A';

const END = 1200; // ms, hết hoạt cảnh kết quả
const TAU = 2 * Math.PI;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const seg = (a, from, to) => clamp((a - from) / (to - from));
const soft = (k) => k * k * (3 - 2 * k);
const pop = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // vọt quá 1 rồi về 1
const arc = (k) => 4 * k * (1 - k);

// --- Nét và mảng ---

let flat = null; // chỉ khác null bên trong drawHero(..., 'locked'): [màu, nét dày thêm]

const path = (shape) => (typeof shape === 'string' ? new Path2D(shape) : shape);

function ink(ctx, shape, fill, w = 9) {
  const p = path(shape);
  const [only, more] = flat ?? [];
  if (fill) { ctx.fillStyle = only ?? fill; ctx.fill(p); }
  if (w || more) { ctx.strokeStyle = only ?? INK; ctx.lineWidth = w + (more ?? 0); ctx.stroke(p); }
}

function line(ctx, shape, color = INK, w = 9) {
  ctx.strokeStyle = flat?.[0] ?? color;
  ctx.lineWidth = w + (flat?.[1] ?? 0);
  ctx.stroke(path(shape));
}

// Nét màu có viền đen hai bên.
function cord(ctx, shape, color, w, edge = 8) {
  const p = path(shape);
  line(ctx, p, INK, w + 2 * edge);
  line(ctx, p, color, w);
}

function oval(x, y, rx, ry = rx, rot = 0) {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, rot, 0, TAU);
  return p;
}

function box(x, y, w, h, r = 0) {
  const p = new Path2D();
  p.roundRect(x, y, w, h, r);
  return p;
}

// Nhiều hình tròn dính thành một khối, viền chỉ ở mép ngoài.
function blob(ctx, circles, fill, w = 9) {
  const p = new Path2D();
  for (const [x, y, r] of circles) { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); }
  ink(ctx, p, null, 2 * w);
  ink(ctx, p, fill, 0);
}

function polyline(pts) {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  if (pts.length === 2) p.lineTo(pts[0], pts[1]);
  return p;
}

function place(ctx, [x, y, sx = 1, sy = sx, rot = 0], draw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  draw();
  ctx.restore();
}

function ground(ctx, color, y = 0) {
  ctx.fillStyle = color;
  ctx.fillRect(-10, y, 1020, 1010 - y);
}

function stroke(ctx, pts, color = YELLOW) {
  if (pts.length) cord(ctx, polyline(pts), color, 18);
}

// Nét đứt gợi ý chỗ cần vẽ.
function guide(ctx, shape) {
  ctx.setLineDash([22, 34]);
  cord(ctx, shape, PAPER, 10, 6);
  ctx.setLineDash([]);
}

function chosen(ctx, x, y, r) {
  const d = r * 0.45;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    cord(ctx, `M${x + a * (r - d)} ${y + b * r}H${x + a * r}V${y + b * (r - d)}`, YELLOW, 14);
  }
}

// Vài vạch mừng tỏa ra, k: 0-1.
function cheer(ctx, x, y, r, k) {
  if (!k) return;
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) * 27 - 90) * (Math.PI / 180);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const r0 = r * mix(0.5, 1, k);
    const r1 = r0 + 34 * k;
    cord(ctx, `M${x + c * r0} ${y + s * r0}L${x + c * r1} ${y + s * r1}`, i % 2 ? PINK : YELLOW, 11, 6);
  }
}

const puff = (ctx, x, y, k, fill = PAPER) => place(ctx, [x, y, k], () =>
  blob(ctx, [[-46, 8, 34], [0, -14, 44], [48, 6, 36], [4, 20, 34]], fill, 0));

function burst(ctx, x, y, r, fill = YELLOW) {
  const pts = [];
  for (let i = 0; i < 20; i++) {
    const d = i % 2 ? r * 0.62 : r;
    pts.push(x + d * Math.cos((i * TAU) / 20), y + d * Math.sin((i * TAU) / 20));
  }
  const p = polyline(pts);
  p.closePath();
  ink(ctx, p, fill, 10);
}

// --- Nhân vật: chân ở (0, 0), cao 200 ---
// body(ctx, w): thân, w là bề dày viền. face: giữa hai mắt. eyes: bán kính mắt trái, phải.

const CAST = [
  { // Bút Cụt
    skin: YELLOW, shoe: RED, close: 13, face: [0, -108], eyes: [19, 19], gap: 23, arm: [48, -84], hip: 24,
    body(ctx, w) {
      ink(ctx, 'M-48 -62L-15 -28Q0 -18 15 -28L48 -62Z', WOOD, w);
      ink(ctx, 'M-22 -35L-15 -28Q0 -18 15 -28L22 -35Q0 -44 -22 -35Z', INK, w / 2);
      const barrel = 'M-50 -152H50V-62Q37 -48 25 -62Q12 -48 0 -62Q-12 -48 -25 -62Q-37 -48 -50 -62Z';
      ink(ctx, barrel, YELLOW, 0);
      ink(ctx, 'M34 -152H50V-62Q42 -52 34 -56Z', ORANGE, 0);
      ink(ctx, barrel, null, w);
      ink(ctx, 'M-47 -170V-184Q-47 -201 -28 -201H6Q10 -186 22 -187Q31 -188 32 -197Q47 -194 47 -182V-170Z', PINK, w);
      ink(ctx, box(-55, -172, 110, 24, 7), METAL, w);
      line(ctx, 'M-20 -166V-154M0 -166V-154M20 -166V-154', INK, w * 0.5);
    },
  },
  { // Củ Cải
    skin: RED, shoe: GREEN, face: [0, -106], eyes: [19, 19], gap: 24, mouth: 32, arm: [66, -84], hip: 32,
    body(ctx, w) {
      line(ctx, 'M-30 -168L-6 -140M30 -168L6 -140', INK, 8 + 2 * w);
      line(ctx, 'M-30 -168L-6 -140M30 -168L6 -140', GRASS, 8);
      ink(ctx, 'M-18 -158Q-40 -146 -54 -160Q-76 -162 -74 -182Q-82 -200 -60 -202Q-40 -212 -30 -196Q-10 -184 -18 -158Z', GREEN, w);
      ink(ctx, 'M18 -158Q40 -146 54 -160Q76 -162 74 -182Q82 -200 60 -202Q40 -212 30 -196Q10 -184 18 -158Z', GREEN, w);
      ink(ctx, 'M0 -138Q-26 -156 -18 -176Q-26 -200 0 -210Q26 -200 18 -176Q26 -156 0 -138Z', GREEN, w);
      line(ctx, 'M0 -152V-186', GRASS, w * 0.6);
      const root = 'M0 -146C46 -152 78 -130 75 -98C71 -64 40 -52 20 -36Q8 -24 14 -2Q-8 -8 -16 -34C-38 -52 -71 -64 -75 -98C-78 -130 -46 -152 0 -146Z';
      ink(ctx, root, RED, 0);
      ink(ctx, 'M-66 -72Q-52 -78 -44 -66Q-34 -56 -24 -68Q-12 -54 0 -56Q12 -54 24 -68Q34 -56 44 -66Q52 -78 66 -72C56 -54 34 -47 20 -36Q8 -24 14 -2Q-8 -8 -16 -34C-34 -47 -56 -54 -66 -72Z', PAPER, 0);
      line(ctx, 'M-22 -44H-8M6 -34H16', INK, w * 0.5);
      ink(ctx, root, null, w);
    },
  },
  { // Ấm Trà
    skin: GREEN, shoe: YELLOW, face: [-6, -112], eyes: [18, 18], gap: 22, mouth: 60, arm: [70, -72], hip: 30,
    body(ctx, w) {
      const handle = 'M-62 -122C-116 -134 -116 -52 -62 -62';
      line(ctx, handle, INK, 14 + 2 * w);
      line(ctx, handle, YELLOW, 14);
      const pot = 'M-80 -90C-80 -134 -44 -150 0 -150C44 -150 80 -134 80 -90C80 -50 46 -28 0 -28C-46 -28 -80 -50 -80 -90Z';
      ink(ctx, oval(0, -187, 14, 13), YELLOW, w);
      ink(ctx, 'M-54 -148Q-50 -178 0 -178Q50 -178 54 -148Q0 -134 -54 -148Z', YELLOW, w);
      ink(ctx, pot, GREEN, w);
    },
    nose(ctx, w) {
      ink(ctx, 'M-4 -96C30 -84 60 -92 74 -120L66 -132L108 -138L102 -120C94 -72 52 -54 2 -64C-20 -70 -22 -96 -4 -96Z', GREEN, w);
      ink(ctx, oval(87, -135, 21, 6, -0.14), BROWN, w * 0.7);
    },
  },
  { // Mây Con
    skin: PAPER, shoe: BLUE, face: [0, -116], eyes: [19, 19], gap: 24, close: 7, arm: [70, -92], hip: 26, sleepy: true, floats: true,
    body(ctx, w) {
      blob(ctx, [[-50, -88, 32], [50, -90, 34], [-32, -134, 38], [24, -152, 46], [0, -88, 44]], PAPER, w);
      ink(ctx, 'M-74 -80Q-50 -72 -38 -66Q-10 -46 18 -60Q44 -66 78 -78Q74 -56 48 -57Q38 -58 32 -60Q0 -34 -30 -59Q-66 -50 -74 -80Z', HAZE, 0);
    },
  },
  { // Tất Lẻ
    skin: ORANGE, shoe: BROWN, face: [0, -126], eyes: [23, 15], gap: 21, arm: [42, -92], hip: 22,
    body(ctx, w) {
      const sock = 'M-44 -178H44V-94Q50 -84 66 -80Q98 -72 95 -48Q90 -28 62 -28H-22Q-66 -30 -64 -68Q-60 -86 -44 -98Z';
      ink(ctx, sock, ORANGE, 0);
      ink(ctx, 'M-52 -91Q0 -72 47 -90L56 -83Q50 -74 46 -68Q0 -56 -63 -74Q-60 -84 -52 -91Z', PAPER, 0);
      ink(ctx, 'M-52 -91Q-60 -86 -64 -68Q-66 -30 -22 -28Q-14 -62 -52 -91Z', BLUE, w * 0.7);
      ink(ctx, 'M66 -80Q98 -72 95 -48Q90 -28 62 -28Q44 -52 66 -80Z', BLUE, w * 0.7);
      ink(ctx, sock, null, w);
      ink(ctx, box(-52, -203, 104, 36, 15), PAPER, w);
      line(ctx, 'M-26 -194V-176M0 -194V-176M26 -194V-176', INK, w * 0.5);
    },
  },
  { // Đèn Ngủ
    skin: GLOW, shoe: PINK, face: [0, -84], eyes: [17, 17], gap: 20, mouth: 27, close: 4, arm: [48, -66], hip: 22,
    body(ctx, w) {
      ink(ctx, 'M-42 -130H42Q60 -64 50 -42Q42 -28 0 -28Q-42 -28 -50 -42Q-60 -64 -42 -130Z', GLOW, w);
      line(ctx, 'M66 -116V-84', INK, w * 0.7);
      ink(ctx, oval(66, -78, 8), YELLOW, w * 0.7);
      const shade = 'M-90 -122C-90 -178 -50 -202 0 -202C50 -202 90 -178 90 -122Q44 -108 0 -108Q-44 -108 -90 -122Z';
      ink(ctx, shade, PINK, w);
      // Nếp gấp và hình trăng sao trổ thủng cho sáng lọt ra.
      line(ctx, 'M-30 -113Q-36 -164 -10 -198M30 -113Q36 -164 10 -198', INK, w * 0.5);
      ink(ctx, 'M8 -172A17 17 0 1 0 8 -142A13 13 0 1 1 8 -172Z', GLOW, 0);
      for (const x of [-55, 55]) ink(ctx, `M${x} -158Q${x + 2} -146 ${x + 13} -144Q${x + 2} -142 ${x} -130Q${x - 2} -142 ${x - 13} -144Q${x - 2} -146 ${x} -158Z`, GLOW, 0);
    },
    glow(ctx) {
      for (const r of [98, 76]) ink(ctx, oval(0, -82, r), 'rgba(255, 226, 122, .35)', 0);
    },
  },
];

function eye(ctx, x, y, r, mood, look, lid, w) {
  if (mood === 'happy') {
    line(ctx, `M${x - r * 0.85} ${y + r * 0.35}Q${x} ${y - r * 1.25} ${x + r * 0.85} ${y + r * 0.35}`, INK, w * 1.5);
    return;
  }
  if (mood === 'worried') r *= 1.1;
  const cut = mood === 'oops' ? 0.05 : lid ? -0.3 : null; // mí mắt, tính theo r từ giữa mắt
  ink(ctx, oval(x, y, r), PAPER, w);
  const pr = r * (mood === 'worried' ? 0.36 : 0.5);
  const free = r - pr - w * 0.4;
  const py = y + look[1] * free + (cut === null ? 0 : r * 0.28);
  ink(ctx, oval(x + look[0] * free, py, pr), INK, 0);
  if (cut === null) {
    ink(ctx, oval(x + look[0] * free - pr * 0.35, py - pr * 0.4, pr * 0.32), PAPER, 0);
    return;
  }
  const a = Math.asin(cut);
  const p = new Path2D();
  p.arc(x, y, r, Math.PI - a, TAU + a);
  p.closePath();
  ink(ctx, p, lid ?? PAPER, w);
}

function drawFace(ctx, h, mood, look) {
  const [x, y] = h.face;
  const m = y + (h.mouth ?? 36);
  const lid = h.sleepy ? HAZE : h.skin;
  h.eyes.forEach((r, i) => {
    const ex = x + (i ? h.gap : -h.gap);
    eye(ctx, ex, y, r, mood, look, mood === 'oops' || (h.sleepy && mood === 'calm') ? lid : null, 6);
    const side = i ? 1 : -1;
    if (mood === 'worried') line(ctx, `M${ex + side * 15} ${y - r - 5}L${ex - side * 9} ${y - r - 14}`, INK, 7);
  });
  if (mood === 'happy') {
    ink(ctx, `M${x - 21} ${m - 9}H${x + 21}Q${x + 18} ${m + 17} ${x} ${m + 17}Q${x - 18} ${m + 17} ${x - 21} ${m - 9}Z`, '#6B1020', 6);
    ink(ctx, oval(x, m + 9, 10, 5), PINK, 0);
  } else if (mood === 'worried') {
    ink(ctx, `M${x - 18} ${m + 7}Q${x - 14} ${m - 8} ${x} ${m - 7}Q${x + 14} ${m - 8} ${x + 18} ${m + 7}Q${x + 9} ${m + 1} ${x} ${m + 6}Q${x - 9} ${m + 1} ${x - 18} ${m + 7}Z`, PAPER, 6);
  } else if (mood === 'oops') {
    line(ctx, `M${x - 16} ${m + 2}Q${x - 8} ${m - 7} ${x} ${m}T${x + 16} ${m - 2}`, INK, 7);
  } else {
    line(ctx, `M${x - 15} ${m - 4}Q${x + 2} ${m + 13} ${x + 17} ${m - 7}`, INK, 7);
  }
}

// Bàn tay tính từ vai, x dương là ra ngoài.
const HANDS = { calm: [24, 30], worried: [22, -34], happy: [32, -48], oops: [12, 36], locked: [24, 30] };

// pose: { look: [-1..1, -1..1], arms: [[x, y], [x, y]], walk: pha bước, sit }
function figure(ctx, h, mood, { look = [0, 0], arms, walk, sit } = {}) {
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.save();
  if (sit) ctx.translate(0, 26);
  if (!flat) h.glow?.(ctx);
  if (!sit) for (const side of [-1, 1]) {
    const swing = walk === undefined ? 0 : Math.sin(walk + (side * Math.PI) / 2);
    const lift = walk === undefined ? 0 : Math.max(0, Math.cos(walk + (side * Math.PI) / 2)) * 16;
    const fx = side * h.hip + swing * 24;
    if (!h.floats) cord(ctx, `M${side * h.hip * 0.8} -42L${fx} ${-10 - lift}`, h.skin, 8, 6);
    ink(ctx, `M${fx - 16} ${-lift}Q${fx - 20} ${-22 - lift} ${fx} ${-20 - lift}Q${fx + 22} ${-18 - lift} ${fx + 22} ${-lift}Z`, h.shoe, 7);
  }
  h.body(ctx, 9);
  h.nose?.(ctx, 8);
  if (!flat) drawFace(ctx, h, mood, look);
  if (sit) for (const side of [-1, 1]) {
    cord(ctx, `M${side * 22} -40Q${side * 40} -50 ${side * 54} -40`, h.skin, 8, 6);
    ink(ctx, oval(side * 58, -42, 15, 21, side * 0.25), h.shoe, 7);
  }
  [-1, 1].forEach((side, i) => {
    const [dx, dy] = arms?.[i] ?? HANDS[mood];
    const [x0, y0] = [side * h.arm[0], h.arm[1]];
    const [x1, y1] = [x0 + side * dx, y0 + dy];
    cord(ctx, `M${x0} ${y0}Q${x0 + side * (dx * 0.6 + 12)} ${y0 + dy * 0.25 + 8} ${x1} ${y1}`, h.skin, 8, 6);
    ink(ctx, oval(x1, y1, 10), h.skin, 6);
  });
  if (mood === 'worried') {
    const [x, y] = [h.face[0] + h.gap + 34, h.face[1] - 34];
    ink(ctx, `M${x} ${y - 16}Q${x + 15} ${y + 8} ${x} ${y + 9}Q${x - 15} ${y + 8} ${x} ${y - 16}Z`, WATER, 5);
  }
  ctx.restore();
}

// mood 'locked': bóng đen có viền sáng, cho nhân vật chưa mở.
export function drawHero(ctx, who, mood, pose) {
  const h = CAST[who];
  if (mood !== 'locked') { figure(ctx, h, mood, pose); return; }
  try {
    for (flat of [[METAL, 14], [INK, 0]]) figure(ctx, h, mood, pose);
  } finally {
    flat = null;
  }
}

const hero = (ctx, v, [x, y, sx, sy, rot], mood, pose) =>
  place(ctx, [x, y, sx, sy, rot], () => drawHero(ctx, v.hero, mood, pose));

// --- Đồ vật dùng trong cảnh ---

const pillow = (ctx, x, y, rot, fill, k = 1) => place(ctx, [x, y, 1, k, rot], () => {
  ink(ctx, 'M-82 -42Q0 -58 82 -42Q94 0 82 42Q0 58 -82 42Q-94 0 -82 -42Z', fill, 9);
  line(ctx, 'M-52 -14Q-44 0 -52 14M52 -14Q44 0 52 14', INK, 5);
});

const feather = (ctx, x, y, rot, k = 1) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M0 0Q-26 -34 4 -78Q28 -36 0 0Z', PAPER, 7);
  line(ctx, 'M0 16Q2 -20 4 -46', INK, 5);
});

function bank(ctx, edge, y, side) {
  place(ctx, [edge, y, side, 1], () => {
    ink(ctx, 'M520 20H4Q26 110 6 190Q30 300 10 420L16 600H520Z', EARTH, 10);
    for (const [x, d] of [[70, 110], [150, 210], [64, 290], [220, 120]]) ink(ctx, oval(x, d, 20, 13), BROWN, 0);
    ink(ctx, 'M520 0H6Q-14 6 -8 28Q0 44 22 34Q40 58 66 36Q92 60 118 36Q146 60 172 36Q200 60 226 36Q256 60 284 36L520 40Z', GREEN, 10);
  });
}

function planks(ctx, x0, y0, x1, y1) {
  cord(ctx, `M${x0} ${y0}L${x1} ${y1}`, WOOD, 24);
  const n = Math.floor((x1 - x0) / 50);
  for (let i = 1; i < n; i++) {
    const [x, y] = [mix(x0, x1, i / n), mix(y0, y1, i / n)];
    line(ctx, `M${x} ${y - 11}V${y + 11}`, INK, 6);
  }
}

const popcorn = (ctx, x, y, k = 1, rot = 0) => place(ctx, [x, y, k, k, rot], () => {
  blob(ctx, [[-17, 4, 17], [15, 8, 16], [2, -15, 18]], CREAM, 7);
  ink(ctx, 'M-8 6Q2 -4 10 4', null, 5);
  ink(ctx, oval(0, 12, 8, 6), ORANGE, 0);
});

function floatRing(ctx, look) {
  const [base, mark, n] = [[RED, PAPER, 4], [YELLOW, BLUE, 0], [GREEN, PAPER, 8], [PINK, PAPER, 6]][look];
  const ring = oval(0, 0, 90);
  ring.moveTo(42, 0);
  ring.arc(0, 0, 42, 0, TAU, true);
  ink(ctx, ring, base, 0);
  ctx.lineCap = 'butt';
  for (let i = 0; i < n; i++) {
    const p = new Path2D();
    p.arc(0, 0, 66, (i * TAU) / n, ((i + 0.5) * TAU) / n);
    line(ctx, p, mark, 48);
  }
  ctx.lineCap = 'round';
  if (!n) for (let i = 0; i < 7; i++) ink(ctx, oval(66 * Math.cos((i * TAU) / 7), 66 * Math.sin((i * TAU) / 7), 11), mark, 0);
  ink(ctx, ring, null, 9);
}

// Cá mập giả phao. face: 'sly' | 'caught' | 'cool'.
function shark(ctx, look, face) {
  ink(ctx, 'M62 14L132 -34Q118 6 134 46Z', SLATE, 9);
  floatRing(ctx, look);
  ink(ctx, 'M-34 -44Q-4 -78 14 -136Q46 -92 40 -40Z', SLATE, 10);
  ink(ctx, 'M-60 24C-64 -34 -34 -62 0 -62C34 -62 64 -34 60 24C46 70 -46 70 -60 24Z', SLATE, 10);
  if (face === 'caught') {
    ink(ctx, oval(0, 34, 15, 12), '#6B1020', 6);
    for (const x of [-24, 24]) eye(ctx, x, -14, 18, 'worried', [0, -0.4], null, 6);
    return;
  }
  ink(ctx, 'M-48 8Q0 26 48 8Q42 54 0 56Q-42 54 -48 8Z', PAPER, 7);
  line(ctx, 'M-45 22L-31 38L-18 24L-6 42L6 24L18 41L31 24L45 22', INK, 6);
  if (face === 'sly') for (const x of [-24, 24]) eye(ctx, x, -20, 17, 'calm', [-0.9, 0.1], null, 6);
  else {
    ink(ctx, 'M-54 -38H54Q54 -2 28 -4Q8 -6 4 -26H-4Q-8 -6 -28 -4Q-54 -2 -54 -38Z', INK, 7);
    line(ctx, 'M-42 -28L-32 -18M14 -28L24 -18', PAPER, 6);
  }
}

const iceCream = (ctx, x, y, k, rot = 0) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M-24 -50H24L0 8Z', WOOD, 8);
  blob(ctx, [[-14, -62, 20], [15, -62, 20]], PINK, 8);
  ink(ctx, oval(0, -88, 22), CREAM, 8);
  ink(ctx, oval(4, -112, 8), RED, 6);
});

const HULL = 'M30 440C40 640 60 880 240 880H760C940 880 960 640 970 440Z';

const goldfish = (ctx, x, y, k, rot = 0) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M30 0Q62 -40 78 -28Q66 0 78 28Q62 40 30 0Z', ORANGE, 8);
  ink(ctx, 'M-8 -24Q6 -50 24 -22Z', YELLOW, 8);
  ink(ctx, oval(0, 0, 44, 28), ORANGE, 8);
  eye(ctx, -18, -6, 12, 'calm', [0, 0], null, 5);
  ink(ctx, oval(-41, 8, 6, 7), PAPER, 5);
});

const SYMBOLS = [RED, BLUE, GREEN, YELLOW];
function symbol(ctx, k, x, y, r) {
  const star = Array.from({ length: 10 }, (_, i) => {
    const d = i % 2 ? r * 0.52 : r * 1.12;
    return `${x + d * Math.sin((i * TAU) / 10)} ${y - d * Math.cos((i * TAU) / 10)}`;
  });
  ink(ctx, [
    oval(x, y, r * 0.92),
    box(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, 5),
    `M${x} ${y - r}L${x + r * 1.05} ${y + r * 0.8}H${x - r * 1.05}Z`,
    `M${star.join('L')}Z`,
  ][k], SYMBOLS[k], 9);
}

const toast = (ctx, x, y, rot = 0, k = 1, butter = false) => place(ctx, [x, y, k, k, rot], () => {
  const slice = 'M-56 58V-14Q-84 -30 -66 -56Q-54 -70 0 -70Q54 -70 66 -56Q84 -30 56 -14V58Q0 68 -56 58Z';
  ink(ctx, slice, '#C77A32', 9);
  place(ctx, [0, -3, 0.74], () => ink(ctx, slice, CREAM, 0));
  if (butter) ink(ctx, box(-20, -26, 40, 34, 7), YELLOW, 7);
});

// Bồ câu đeo mặt nạ, bay sang phải. flap: -1..1, look: hướng mắt.
function pigeon(ctx, flap, mood = 'calm') {
  ink(ctx, 'M-46 6L-112 -8L-100 14L-112 34L-44 34Z', SLATE, 9);
  ink(ctx, 'M-60 14C-56 -34 10 -44 40 -20C60 10 30 52 -10 50C-40 50 -58 40 -60 14Z', SLATE, 10);
  ink(ctx, oval(50, -40, 36), SLATE, 10);
  ink(ctx, 'M14 -22Q46 6 70 -10Q72 14 50 20Q22 18 8 -4Z', GREEN, 0);
  ink(ctx, 'M80 -36L108 -20L78 -14Q72 -24 80 -36Z', BROWN, 7);
  ink(ctx, oval(82, -34, 9, 7), PAPER, 5);
  ink(ctx, 'M16 -56Q48 -72 86 -54L84 -32Q50 -26 15 -32Z', INK, 0);
  line(ctx, 'M18 -46L-4 -60M18 -42L-6 -40', INK, 8);
  eye(ctx, 40, -44, 13, mood, [0.4, 0.2], null, 3);
  eye(ctx, 68, -44, 13, mood, [0.4, 0.2], null, 3);
  place(ctx, [-8, -4, 1, flap], () => {
    ink(ctx, 'M-30 8Q-66 -70 -40 -104Q-22 -92 -20 -84Q-6 -104 8 -88Q26 -60 26 6Q0 24 -30 8Z', METAL, 9);
    line(ctx, 'M-20 -66L-14 -34M2 -66L4 -34', INK, 6);
  });
}

function loaf(ctx, x, y, k = 1, rot = 0) {
  place(ctx, [x, y, k, k, rot], () => {
    ink(ctx, 'M-124 34Q-150 -56 -70 -66H70Q150 -56 124 34Q0 62 -124 34Z', '#D98A3D', 11);
    line(ctx, 'M-66 -40L-46 0M-8 -42L10 0M50 -40L68 0', CREAM, 14);
  });
}

const sun = (ctx, x, y) => ink(ctx, oval(x, y, 62), YELLOW, 0);

// Gạch chéo bên trong một hình, để vùng cần nhìn không chỉ khác nhau ở màu.
function hatch(ctx, shape, [x0, y0, x1, y1], color = INK, w = 7, gap = 36) {
  const h = y1 - y0;
  let d = '';
  for (let x = x0 - h; x < x1; x += gap) d += `M${x} ${y1}L${x + h} ${y0}`;
  ctx.save();
  ctx.clip(path(shape));
  line(ctx, d, color, w);
  ctx.restore();
}

// Găng tay chỉ xuống, đầu ngón ở (0, 0).
const glove = (ctx, x, y, k = 1, rot = 0) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M-15 -14Q-14 2 0 2Q14 2 15 -14V-62Q58 -58 58 -92V-138H-40V-112Q-62 -88 -44 -70Q-30 -64 -15 -78Z', PAPER, 9);
  line(ctx, 'M15 -62V-84M36 -62V-84', INK, 6);
  ink(ctx, box(-48, -166, 114, 34, 10), RED, 9);
});

// Chữ số vẽ bằng nét, cao 60, tâm ở (0, 0): khỏi phụ thuộc phông của máy.
const DIGITS = [
  'M-13 -18L4 -30V30M-14 30H21',
  'M-18 -14Q-16 -32 2 -31Q20 -29 17 -10Q14 4 -18 30H20',
  'M-17 -29H16L-3 -6Q19 -5 18 13Q14 32 -4 31Q-16 30 -20 20',
  'M9 31V-30L-21 13H23',
  'M16 -30H-12L-15 -4Q-2 -12 10 -6Q22 2 17 17Q10 33 -6 31Q-16 29 -20 22',
];

// Bóng bay, nút buộc ở (0, 0).
const balloon = (ctx, x, y, k, rot = 0) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M-16 6L0 -16L16 6Z', PINK, 9);
  const skin = 'M0 -14C-70 -50 -112 -110 -108 -166C-104 -232 -56 -266 0 -266C56 -266 104 -232 108 -166C112 -110 70 -50 0 -14Z';
  ink(ctx, skin, PINK, 0);
  ink(ctx, 'M0 -14C-34 -60 -46 -110 -44 -160Q-40 -240 0 -266Q40 -240 44 -160C46 -110 34 -60 0 -14Z', YELLOW, 0);
  line(ctx, 'M-74 -176Q-70 -212 -46 -228', PAPER, 13);
  ink(ctx, skin, null, 10);
});

const STRIPE = '#2C6B54';
const melon = (ctx, x, y, r, rot) => place(ctx, [x, y, r / 62, r / 62, rot], () => {
  ink(ctx, oval(0, 0, 62), '#6CC06A', 0);
  line(ctx, 'M-34 -46Q-52 0 -34 46M0 -56Q-12 0 0 56M34 -46Q52 0 34 46', STRIPE, 13);
  ink(ctx, oval(0, 0, 62), null, 11);
  line(ctx, 'M-22 -8h12M12 -8h12', INK, 8);
});

const melonSlice = (ctx, x, y, k, rot = 0) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M-62 -10A62 62 0 0 0 62 -10Z', '#6CC06A', 9);
  ink(ctx, 'M-46 -10A46 46 0 0 0 46 -10Z', '#E8503A', 5);
  for (const [sx, sy] of [[-22, 6], [0, 18], [22, 6]]) ink(ctx, oval(sx, sy, 4, 6), INK, 0);
});

const frog = (ctx, x, y, k = 1) => place(ctx, [x, y, k], () => {
  ink(ctx, 'M-44 4Q-66 -20 -34 -26M44 4Q66 -20 34 -26', GREEN, 9);
  ink(ctx, 'M-46 4Q-52 -46 0 -48Q52 -46 46 4Q0 16 -46 4Z', GREEN, 9);
  for (const d of [-22, 22]) eye(ctx, d, -48, 15, 'calm', [0, 0.1], null, 7);
  line(ctx, 'M-22 -20Q0 -6 22 -20', INK, 6);
});

const PLATES = [PAPER, BLUE, YELLOW, PAPER, RED, GREEN];
const plate = (ctx, x, y, i, rot = 0, k = 1) => place(ctx, [x, y, k, k, rot], () => {
  ink(ctx, 'M-104 -14H104Q92 12 46 14H-46Q-92 12 -104 -14Z', PLATES[i], 9);
  line(ctx, 'M-72 -1H72', i % 3 ? PAPER : BLUE, 5);
});

// Vịt nhìn sang phải, chân ở (0, 0). step: pha bước, null khi đang bơi.
const duckling = (ctx, x, y, dir, k = 1, step = 0) => place(ctx, [x, y, dir * k, k], () => {
  if (step !== null) for (const d of [-1, 1]) {
    const f = 10 * Math.sin(step + d * 1.57);
    cord(ctx, `M${d * 14} -22L${d * 14 + f} -4H${d * 14 + f + 14}`, ORANGE, 7, 5);
  }
  ink(ctx, 'M-62 -70Q-40 -58 -20 -62H18Q52 -62 48 -34Q42 -12 0 -12Q-52 -12 -62 -70Z', PAPER, 9);
  ink(ctx, oval(28, -88, 32), PAPER, 9);
  ink(ctx, 'M54 -98Q88 -92 88 -80Q74 -70 52 -76Z', ORANGE, 7);
  ink(ctx, oval(34, -96, 6, 8), INK, 0);
  ink(ctx, 'M2 -66Q28 -48 56 -62L52 -48Q28 -38 4 -52Z', BLUE, 7);
  line(ctx, 'M-32 -44Q-14 -22 10 -36', INK, 7);
});

// `now`: lúc trong trò, dừng ở mốc có kết quả (`t` chạy tiếp, `after = t - mốc`).
// `a`: ms của hoạt cảnh kết quả, 0-1200. `beat`: giây cho chuyển động trang trí, 0 khi giảm chuyển động.
const scene = (draw) => (ctx, s, v) => {
  const now = clamp(v.t - v.after, 0, v.limit);
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  draw(ctx, s, {
    ...v,
    now,
    u: now / v.limit,
    a: !v.done ? 0 : v.still ? END : Math.min(v.after, END),
    beat: v.still ? 0 : now / 1000,
    win: v.done === 'win',
    fail: v.done === 'fail',
  });
  ctx.restore();
};

const tense = (v) => (v.u > 0.45 ? 'worried' : 'calm');

const drawn = {
  bridge(ctx, s, v) {
    const { xl, xr, yl, yr } = s;
    const { a } = v;
    const mid = (xl + xr) / 2;
    const slope = (x) => yl + (yr - yl) * clamp((x - xl) / (xr - xl));
    ground(ctx, SKY);
    sun(ctx, 860, 130);
    puff(ctx, 170 + 8 * v.beat, 130, 1.3);
    puff(ctx, 620 + 5 * v.beat, 210, 0.9);
    ctx.fillStyle = HAZE;
    ctx.fillRect(xl - 40, Math.max(yl, yr) + 110, xr - xl + 80, 700);

    const fell = v.fail && a > 560;
    const drop = v.fail ? seg(a, 560, 760) ** 2 : 0;
    const squash = v.fail ? 1 - 0.35 * arc(seg(a, 740, 960)) : 1;
    pillow(ctx, mid - 100, 905, -0.12, PINK, squash);
    pillow(ctx, mid + 100, 900, 0.14, YELLOW, squash);
    if (!v.win && s.path.length) place(ctx, [0, drop * 600], () => stroke(ctx, s.path));
    if (s.plank && !v.win) place(ctx, [0, drop * 600], () => planks(ctx, xl, yl, mix(xl, xr, s.plank), mix(yl, yr, s.plank)));

    const bounce = v.still || v.done ? 0 : Math.abs(Math.sin(v.beat * 6)) * 14;
    if (fell) {
      const up = soft(seg(a, 850, 1080));
      const y = a < 760 ? mix(yl, 1080, drop) : mix(1080, 962, up);
      const top = 1.2 * -196;
      hero(ctx, v, [mid, y, 1.2], a < 850 ? 'worried' : 'oops', { arms: a < 760 ? [[30, -50], [30, -50]] : [[34, -8], [34, -8]] });
      if (a > 850) feather(ctx, mid + 8, y + top + 12, 0.35, 1.1);
    }
    pillow(ctx, mid + 6, 985, 0.05, RED, squash);
    pillow(ctx, mid - 150, 985, 0.1, BLUE, squash);
    pillow(ctx, mid + 160, 990, -0.1, GREEN, squash);
    bank(ctx, xl, yl, -1);
    bank(ctx, xr, yr, 1);
    if (fell && a > 760) {
      const f = soft(seg(a, 760, 1200));
      for (const [x, y, r] of [[-130, -220, -0.8], [120, -260, 0.9], [-70, -330, 0.4], [165, -130, 1.5]]) {
        feather(ctx, mid + x * f, 900 + y * f, r * (3 - 2 * f), 0.8);
      }
    }

    const flag = Math.min(xr + 215, 950);
    cord(ctx, `M${flag} ${yr}V${yr - 190}`, WOOD, 8, 6);
    ink(ctx, `M${flag} ${yr - 190}Q${flag - 50} ${yr - 206} ${flag - 104} ${yr - 184}L${flag - 84} ${yr - 150}L${flag - 104} ${yr - 118}Q${flag - 50} ${yr - 134} ${flag} ${yr - 116}Z`, RED, 9);

    if (!v.done && !s.path.length && !s.plank) guide(ctx, `M${xl + 24} ${yl}L${xr - 20} ${yr}`);
    if (v.win) {
      const k = soft(seg(a, 0, 220));
      if (k < 1) stroke(ctx, s.path.map((p, i) => (i % 2 ? mix(p, slope(s.path[i - 1]), k) : p)));
      if (k > 0.6 || !s.path.length) planks(ctx, xl - 24, yl, xr + 24, yr);
      const w = seg(a, 180, 920);
      const x = mix(xl - 120, xr + 66, w);
      const y = slope(x) - (x > xl - 30 && x < xr + 30 ? 14 : 0) - 34 * arc(seg(a, 940, 1160));
      cheer(ctx, x, y - 130, 160, seg(a, 940, 1140));
      hero(ctx, v, [x, y, 1.2], 'happy', w < 1 ? { walk: w * 16, arms: [[26, 6], [26, 6]] } : {});
    } else if (!fell) {
      const w = seg(a, 0, 320);
      const x = mix(xl - 120, mid, w);
      hero(ctx, v, [x, yl - bounce, 1.2], v.fail && w === 1 ? 'worried' : tense(v), {
        look: v.fail && w === 1 ? [0, 0.6] : [0.9, 0.2], walk: v.fail && w < 1 ? w * 9 : undefined,
        arms: v.fail ? undefined : [[24, 30], [34, -6]],
      });
    }
  },

  umbrella(ctx, s, v) {
    const { hx } = s;
    const { a } = v;
    const tilt = (s.slant * 35 * Math.PI) / 180;
    const [dx, dy] = [Math.sin(tilt), -Math.cos(tilt)];
    ground(ctx, NIGHT);
    for (const [x, y, r] of [[80, 90, 6], [240, 210, 4], [410, 60, 5], [560, 170, 4], [690, 70, 6], [930, 240, 5], [70, 420, 5], [900, 470, 4], [330, 380, 4], [780, 330, 5]]) {
      ink(ctx, oval(x, y, r), CREAM, 0);
    }
    ink(ctx, 'M-20 850Q250 780 520 846T1020 820V1020H-20Z', '#3E8C6C', 10);
    for (const x of [90, 330, 640, 900]) line(ctx, `M${x} 950l-10 -26M${x + 14} 950l0 -32M${x + 28} 950l12 -24`, '#2C6B54', 8);

    // Điểm xa nhất mà thiên thạch còn trong khung.
    const far = Math.min(690, s.slant ? ((s.slant > 0 ? 1000 - hx : hx) - 60) / Math.abs(dx) : 690);
    const rock = (i, dist) => {
      const side = (i - 1) * 105;
      const d = dist + (i % 2 ? 0 : 60);
      return [hx - dy * side + dx * d, 780 + dy * d + dx * side];
    };
    const meteor = ([x, y], i) => {
      place(ctx, [x, y, 1, 1, tilt], () => {
        ink(ctx, 'M-34 -10Q-30 -150 0 -300Q30 -150 34 -10Z', YELLOW, 0);
        ink(ctx, 'M-20 -10Q-16 -100 0 -190Q16 -100 20 -10Z', ORANGE, 0);
        if (!v.still) for (const d of [0, 1, 2]) {
          const f = (v.beat * 1.6 + d / 3 + i * 0.2) % 1;
          ink(ctx, oval((d - 1) * 34, -60 - f * 190, 8 * (1 - f) + 2), CREAM, 0);
        }
      });
      place(ctx, [x, y, 1, 1, i + v.beat * 2], () => {
        ink(ctx, 'M-14 -44L22 -40L46 -14L40 20L14 44L-22 38L-46 14L-40 -20Z', ORANGE, 11);
        ink(ctx, oval(-14, -12, 13, 10), '#A84A00', 0);
        ink(ctx, oval(17, 16, 9, 7), '#A84A00', 0);
        ink(ctx, oval(20, -18, 5), '#A84A00', 0);
      });
    };
    const dist = mix(far, 190, v.u);

    if (v.win) {
      const open = pop(seg(a, 0, 240));
      place(ctx, [hx, 780, 1, 1, tilt], () => {
        cord(ctx, 'M0 20V-300', WOOD, 10, 7);
        place(ctx, [0, -190, Math.max(0.05, open)], () => {
          const top = 'M-210 40C-196 -128 196 -128 210 40Q175 6 140 40Q105 6 70 40Q35 6 0 40Q-35 6 -70 40Q-105 6 -140 40Q-175 6 -210 40Z';
          ink(ctx, top, RED, 0);
          ink(ctx, 'M-140 40C-130 -50 -60 -86 0 -86C-34 -60 -66 -10 -70 40Q-105 6 -140 40Z', PAPER, 0);
          ink(ctx, 'M0 40Q30 -30 0 -86C60 -86 96 -40 70 40Q35 6 0 40Z', PAPER, 0);
          ink(ctx, top, null, 11);
        });
      });
      if (a < 330) [0, 1, 2].forEach((i) => meteor(rock(i, mix(dist, 330, seg(a, 0, 330))), i));
      else {
        [0, 1, 2].forEach((i) => { if (a < 520) burst(ctx, ...rock(i, 330), 40 + 70 * seg(a, 330, 520), CREAM); });
        const f = seg(a, 330, 1000);
        for (let i = 0; i < 10; i++) {
          const [x0, y0] = rock(i % 3, 330);
          const x1 = hx + (i % 2 ? 1 : -1) * (130 + 34 * i);
          popcorn(ctx, mix(x0, x1, f), mix(y0, 905 + (i % 3) * 26, f * f) - 110 * arc(f), 1.1, i + 3 * f);
        }
      }
      hero(ctx, v, [hx, 890 - 24 * arc(seg(a, 600, 860))], 'happy');
      return;
    }

    const hit = seg(a, 0, 200);
    const buried = v.fail && a > 200;
    hero(ctx, v, [hx, 890], v.fail ? (a < 700 ? 'worried' : 'oops') : tense(v), {
      look: v.fail ? [0, 0] : [0.7 * s.slant, -0.9], arms: v.fail ? [[30, -20], [30, -20]] : undefined,
    });
    if (!v.fail) {
      // Năm khúc ứng với năm tia; khúc đã cắt qua thì vàng đặc.
      s.hits.forEach((on, i) => {
        const mid = tilt + ((i * 20 - 40) * Math.PI) / 180;
        const p = new Path2D();
        p.arc(hx, 780, 235, mid - Math.PI / 2 - 0.11, mid - Math.PI / 2 + 0.11);
        cord(ctx, p, on ? YELLOW : PAPER, on ? 18 : 10, 6);
      });
    }
    if (!buried) [0, 1, 2].forEach((i) => meteor(rock(i, mix(dist, 40, hit)), i));
    if (!v.fail) stroke(ctx, s.path, PINK);
    if (buried) {
      const eyes = 890 + CAST[v.hero].face[1];
      let n = 0;
      for (let row = 0; row < 7; row++) {
        const y = 935 - row * 38;
        const half = 235 - row * 27;
        const count = Math.round(half / 24);
        for (let i = 0; i <= count; i++) {
          const x = mix(-half, half, i / count) + (row % 2 ? 8 : -8);
          n++;
          if (Math.hypot(x / 92, (y - eyes) / 66) < 1) continue;
          const f = seg(a, 230 + row * 80 + (n % 5) * 24, 430 + row * 80 + (n % 5) * 24);
          if (f) popcorn(ctx, hx + x, mix(y - 330, y, f * f), 1.35, n * 1.7);
        }
      }
      if (a < 460) for (const i of [0, 1, 2]) burst(ctx, ...rock(i, 40), 50 + 110 * seg(a, 200, 460), CREAM);
    }
  },

  shark(ctx, s, v) {
    const { a } = v;
    ground(ctx, WATER);
    for (let i = 0; i < 9; i++) {
      const [x, y] = [90 + ((i * 370) % 900), 270 + i * 82];
      line(ctx, `M${x - 40} ${y}q20 -18 40 0t40 0`, FOAM, 9);
    }
    ink(ctx, 'M-20 -20H1020V176H-20Z', CREAM, 10);
    line(ctx, 'M-20 150H1020', '#E3C98F', 12);
    for (let x = 60; x < 1000; x += 125) line(ctx, `M${x} 0V140`, '#EBD9A8', 6);

    // Bản khó có nhiều cá mập: con vẽ kết quả là con chưa bị bắt (nếu thua).
    const target = s.items.findIndex((o) => o.shark && !(v.fail && o.caught));
    const spot = (o, i) => [o.x, o.y + (v.still ? 0 : 15 * Math.sin(v.beat * 2.4 + i * 1.9))];
    s.items.forEach((o, i) => {
      if (i === target && v.done) return;
      const [x, y] = spot(o, i);
      place(ctx, [x, y, 1, 1, i], () => { if (!o.shark) floatRing(ctx, o.look); });
      if (o.shark) place(ctx, [x, y], () => shark(ctx, o.look, o.caught ? 'caught' : 'sly'));
    });

    const has = !v.fail || a < 480; // kem còn trên tay
    const mood = v.win ? 'happy' : v.fail ? (a < 700 ? 'worried' : 'oops') : tense(v);
    hero(ctx, v, [120, 186, 0.86], mood, { look: [0.6, 0.7], arms: [undefined, has ? [40, -6] : [44, 4]] });
    const h = CAST[v.hero];
    const [ix, iy] = [120 + 0.86 * (h.arm[0] + 40), 186 + 0.86 * (h.arm[1] - 6)];
    if (has) iceCream(ctx, ix, iy, 0.85, 0.12);

    if (v.done) {
      const o = s.items[target];
      const [x, y] = spot(o, target);
      if (v.win) {
        const k = soft(seg(a, 0, 350));
        if (s.path.length && !s.close) {
          // Nét khoanh siết lại thành dây quanh cá.
          const pts = s.path.map((p, i) => {
            const j = i - (i % 2);
            const [px, py] = [s.path[j] - o.x, s.path[j + 1] - o.y];
            const f = mix(1, 125 / Math.max(1, Math.hypot(px, py)), k);
            return i % 2 ? y + py * f : x + px * f;
          });
          const loop = polyline(pts);
          loop.closePath();
          cord(ctx, loop, YELLOW, 18);
        }
        place(ctx, [x, y, 1 + 0.12 * arc(seg(a, 200, 500))], () => {
          shark(ctx, o.look, 'caught');
          const up = pop(seg(a, 400, 700));
          if (up > 0) place(ctx, [-72, 30, up], () => {
            cord(ctx, 'M0 0L-26 -128', WOOD, 8, 6);
            ink(ctx, 'M-26 -128Q-64 -146 -104 -118L-92 -66Q-52 -92 -14 -72Z', PAPER, 9);
          });
        });
      } else {
        stroke(ctx, a < 250 ? s.path : []);
        const near = soft(seg(a, 0, 420));
        const away = soft(seg(a, 560, 1150));
        const px = mix(mix(x, 300, near), 580, away);
        const py = mix(mix(y, 290, near), 560, away);
        if (away) for (const d of [0, 1, 2]) line(ctx, `M${px - 200 - d * 60} ${py - 50 + d * 24}q-30 34 0 ${76 - d * 12}`, PAPER, 11);
        place(ctx, [px, py, mix(1, 1.75, away)], () => {
          shark(ctx, o.look, a < 420 ? 'sly' : 'cool');
          if (!has) {
            ink(ctx, 'M-58 34Q-104 36 -118 -6Q-88 -16 -50 8Z', SLATE, 9);
            iceCream(ctx, -108, 2, 0.85, -0.15);
          }
        });
      }
    } else {
      stroke(ctx, s.path);
      if (v.keys) chosen(ctx, ...spot(s.items[s.pick], s.pick), 125);
    }
  },

  boat(ctx, s, v) {
    const { a } = v;
    const sink = v.fail ? 45 * soft(seg(a, 0, 260)) : 0;
    const apart = v.fail ? soft(seg(a, 300, 650)) : 0;
    const sway = v.still || v.fail ? 0 : 0.012 * Math.sin(v.beat * 3);
    ground(ctx, SKY);
    sun(ctx, 140, 130);
    puff(ctx, 800 + 6 * v.beat, 150, 1.3);
    puff(ctx, 330 + 4 * v.beat, 90, 0.8);
    const sea = mix(590, 868, apart);
    ink(ctx, `M-20 ${sea}q42 -26 85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0V1020H-20Z`, WATER, 9);
    ink(ctx, 'M-20 938Q240 914 520 934T1020 924V1020H-20Z', CREAM, 10);
    ink(ctx, 'M850 952l14 -26l14 26l28 4l-20 20l4 28l-26 -14l-26 14l4 -28l-20 -20Z', RED, 7);

    const level = v.win ? mix(mix(866, 500, v.u), 850, soft(seg(a, 100, 900))) : mix(866, 500, v.u);
    const whole = () => {
      ink(ctx, HULL, WOOD, 0);
      ctx.save();
      ctx.clip(new Path2D(HULL));
      for (const y of [530, 640, 750]) line(ctx, `M0 ${y}H1000`, '#CF9A62', 8);
      ink(ctx, `M-20 ${level}q42 -22 85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0V900H-20Z`, WATER, 8);
      ctx.restore();
      line(ctx, HULL, INK, 40);
      line(ctx, HULL, '#A8622F', 22);
    };
    if (apart < 1 || v.fail) {
      if (!apart) place(ctx, [500, 700 + sink, 1, 1, sway], () => {
        ctx.translate(-500, -700);
        const [x, y] = [500, 452];
        const mood = v.win ? 'happy' : v.fail ? 'worried' : tense(v);
        if (v.win) cheer(ctx, x, y - 130, 170, seg(a, 500, 800));
        hero(ctx, v, [x, y - 30 * arc(seg(v.win ? a : 0, 300, 700)), 1.25], mood, { look: [0, 0.8] });
        whole();
      });
      else for (const side of [-1, 1]) {
        // Hai nửa thuyền đổ sang hai bên.
        place(ctx, [500 + side * mix(0, 250, apart), 905, 0.86, 0.86, side * 0.5 * apart], () => {
          ctx.beginPath();
          if (side < 0) ctx.rect(-540, -600, 540, 640); else ctx.rect(0, -600, 540, 640);
          ctx.clip();
          ctx.translate(-500, -880);
          ink(ctx, HULL, WOOD, 0);
          for (const y of [530, 640, 750]) line(ctx, `M60 ${y}H940`, '#CF9A62', 8);
          line(ctx, HULL, INK, 40);
          line(ctx, HULL, '#A8622F', 22);
          line(ctx, 'M500 430L486 520L514 600L488 700L512 790L500 890', INK, 16);
        });
      }
    }

    if (!apart) s.holes.forEach((h, i) => {
      if (v.now < h.from) return;
      const y = h.y + sink;
      place(ctx, [h.x, y, v.still ? 1 : pop(clamp(0.4 + (v.now - h.from) / 200))], () => {
        ink(ctx, 'M-44 -8L-34 -38L-6 -46L26 -42L46 -14L42 22L22 44L-14 46L-40 26Z', INK, 9);
        if (h.plugged === null) {
          // Tia nước vọt ra một bên rồi đổ xuống, tóe ở chân.
          const f = v.still ? 0 : Math.sin(v.beat * 20 + i * 2);
          place(ctx, [0, 0, h.x < 500 ? 1 : -1, 1], () => {
            ink(ctx, `M-16 -16C26 -48 ${88 + 3 * f} -28 88 44V80H${46 + 2 * f}C48 40 28 18 -8 18Q-28 2 -16 -16Z`, JET, 9);
            line(ctx, `M10 -10Q58 -16 ${64 + 2 * f} 50`, FOAM, 8);
            blob(ctx, [[40, 88, 15 + 2 * f], [66, 80, 19 - 2 * f], [92, 88, 15 + 2 * f]], FOAM, 7);
            for (let d = 0; d < 3; d++) {
              const p = v.still ? 0.5 : (v.beat * 2.4 + d / 3) % 1;
              ink(ctx, oval(66 + (d - 1) * 58 * p, 74 - 80 * arc(p), 8), FOAM, 6);
            }
          });
        } else {
          ink(ctx, oval(0, 0, 40), '#D98A3D', 9);
          ink(ctx, oval(0, -4, 25), WOOD, 6);
          line(ctx, 'M-9 -10L9 4M9 -10L-9 4', INK, 6);
        }
      });
    });
    if (v.keys && !v.done) chosen(ctx, s.holes[s.pick].x, s.holes[s.pick].y, 88);

    if (apart) {
      const f = seg(a, 300, 520);
      const k = mix(1.25, 1.9, f);
      const y = mix(497, 925, f * f) - 26 * arc(seg(a, 520, 700));
      if (a < 760) for (const x of [-1, 1]) for (const d of [0, 1, 2]) {
        const p = seg(a, 480, 760);
        ink(ctx, oval(500 + x * (120 + d * 60 + 150 * p), 860 - (240 - d * 50) * arc(p), 22 - d * 4), FOAM, 8);
      }
      hero(ctx, v, [500, y, k], a < 940 ? 'worried' : 'oops', { sit: f === 1, look: [0, a < 940 ? -0.8 : 0], arms: f === 1 ? [[50, 24], [50, 24]] : [[30, -50], [30, -50]] });
      ink(ctx, `M-20 ${sea + 34}q42 -22 85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0V1020H-20Z`, WATER, 8);
      ink(ctx, 'M-20 972Q240 950 520 968T1020 960V1040H-20Z', CREAM, 10);
      const g = seg(a, 620, 960);
      if (g) goldfish(ctx, mix(1040, 506, g), mix(700, 925 + 26 * k - 200 * k - 16, g) - 260 * arc(g), 1.35, mix(4, 0, g));
    }
  },

  wire(ctx, s, v) {
    const { a } = v;
    ground(ctx, '#F7DFB5');
    for (let y = 110; y < 860; y += 150) line(ctx, `M-10 ${y}H1010`, '#EBCB95', 7);
    ink(ctx, 'M-20 880H1020V1020H-20Z', EARTH, 10);
    line(ctx, 'M60 950H330M480 965H900', '#96613A', 8);

    const [x, y] = s.wire ?? [180, 500];
    const shake = v.still || v.done ? 0 : Math.sin(v.now / 22) * 5 * v.u;
    const [tx, ty] = [470 + shake, 880];
    const rise = v.done ? 0 : 110 * v.u;
    const topY = 205 * -1.25; // đỉnh đầu nhân vật so với chân
    const [bx, by] = [150, 905];

    s.sockets.forEach((k, i) => {
      const sy = 250 + 250 * i;
      ink(ctx, box(728, sy - 92, 184, 184, 30), METAL, 10);
      ink(ctx, box(746, sy - 74, 148, 148, 20), PAPER, 7);
      symbol(ctx, k, 820, sy - 14, 44);
      line(ctx, `M800 ${sy + 48}V${sy + 60}M840 ${sy + 48}V${sy + 60}`, INK, 12);
      if (v.keys && !v.done && s.pick === i) chosen(ctx, 820, sy, 112);
    });

    // Dây chui ra từ sau máy, phích luôn ở trên cùng.
    const plugX = x - (v.done && s.wire ? 118 : 0);
    cord(ctx, `M${tx} ${ty - 70}C${tx + 220 * clamp((x - tx) / 290, -1, 1)} ${ty - 30} ${plugX - 190} ${y + 130} ${plugX - 60} ${y}`, ORANGE, 14, 7);
    if (!v.done) toast(ctx, tx, 690 - rise);
    ink(ctx, box(tx - 150, ty - 222, 300, 200, 56), METAL, 11);
    ink(ctx, box(tx - 104, ty - 226, 208, 20, 10), INK, 0);
    ink(ctx, 'M' + (tx - 130) + ' ' + (ty - 40) + 'h260v26q0 14 -16 14h-228q-16 0 -16 -14Z', SLATE, 10);
    ink(ctx, oval(tx + 70, ty - 100, 26), PAPER, 8);
    line(ctx, `M${tx + 70} ${ty - 100}l${18 * Math.sin(v.u * 4)} ${-18 * Math.cos(v.u * 4)}`, RED, 8);
    line(ctx, `M${tx - 100} ${ty - 150}Q${tx - 104} ${ty - 180} ${tx - 74} ${ty - 188}`, PAPER, 12);
    if (!v.done && v.u > 0.5) for (const d of [-1, 1]) {
      line(ctx, `M${tx + d * 116} ${ty - 250}q${d * 18} -20 0 -40t0 -40`, INK, 8);
    }

    const happy = v.win && a > 60;
    const mood = happy ? 'happy' : v.fail ? (a < 620 ? 'worried' : 'oops') : tense(v);
    const squash = v.fail ? 1 - 0.16 * arc(seg(a, 640, 860)) : 1;
    hero(ctx, v, [bx, by, 1.25, 1.25 * squash], mood, {
      look: v.fail && a < 620 ? [0.3, -1] : v.done ? [0, 0] : [0.9, -0.3],
      arms: v.win ? [undefined, [36, -26]] : undefined,
    });

    if (!v.done && !s.wire) [0, 1].forEach((i) => {
      const lift = v.still ? 0 : 10 * Math.max(0, Math.sin(v.beat * 7 - i));
      cord(ctx, `M${316 + i * 46 + lift} ${474}l26 26l-26 26`, YELLOW, 12, 7);
    });
    const plug = () => {
      ink(ctx, box(50, -34, 50, 18, 5), METAL, 8);
      ink(ctx, box(50, 16, 50, 18, 5), METAL, 8);
      ink(ctx, oval(0, 0, 68), PAPER, 13);
      symbol(ctx, s.want, 0, 0, 38);
    };
    place(ctx, [plugX, y, v.done && s.wire ? 0.8 : 1], plug);

    if (v.win) {
      const f = seg(a, 80, 620);
      const h = CAST[v.hero];
      const [hx, hy] = [bx + 1.25 * (h.arm[0] + 36), by + 1.25 * (h.arm[1] - 26)];
      toast(ctx, mix(tx, hx + 16, f), mix(620, hy - 44, f) - 330 * arc(f), mix(-6, 0.12, f), mix(1, 0.8, f));
      cheer(ctx, bx, by - 140, 165, seg(a, 640, 900));
    }
    if (v.fail) {
      const f = seg(a, 0, 660);
      const rest = by + topY * squash - 20;
      if (a < 420) for (const d of [-1, 0, 1]) puff(ctx, tx + d * 90, 610 - 90 * seg(a, 0, 420), 0.5 * (1 - seg(a, 100, 420)) + 0.2);
      // Lát bánh nằm bẹp trên đầu như mũ nồi, cục bơ rơi theo sau.
      place(ctx, [mix(tx, bx + 4, f), mix(620, rest, f) - 540 * arc(f), 1.25, mix(1.1, 0.6, soft(seg(a, 500, 680))), mix(9.42, 0.1, f)], () => toast(ctx, 0, 0));
      if (a > 700) {
        const b = seg(a, 700, 880) ** 2;
        place(ctx, [bx + 8, mix(200, rest - 40, b), 1, 1, 0.1], () => {
          ink(ctx, 'M-34 -20H32Q40 -20 40 -10V10Q40 20 30 20Q24 22 22 32Q14 44 5 32Q2 20 -8 20H-30Q-40 20 -40 10V-10Q-40 -20 -34 -20Z', YELLOW, 9);
        });
      }
    }
  },

  window(ctx, s, v) {
    const { a } = v;
    ground(ctx, SKY);
    puff(ctx, 60 - 12 * v.beat, 110, 1.2);
    puff(ctx, 930 + 12 * v.beat, 90, 1.3);
    const land = v.fail ? soft(seg(a, 0, 450)) : 0;
    const bump = v.fail ? 22 * arc(seg(a, 420, 700)) - 130 * land : 0;

    place(ctx, [0, bump], () => {
      ink(ctx, 'M-40 620Q-60 180 500 160Q1060 180 1040 620Q1040 1100 500 1100Q-40 1100 -40 620Z', PAPER, 14);
      line(ctx, 'M20 800Q100 960 270 1010M980 800Q900 960 730 1010', RED, 34);
      // Kính, phi công ngồi sau.
      const pane = box(130, 230, 740, 540, 90);
      ink(ctx, pane, '#E4F5FA', 0);
      ctx.save();
      ctx.clip(pane);
      {
        const mood = v.win ? 'happy' : v.fail ? (a < 760 ? 'worried' : 'oops') : tense(v);
        if (v.win) cheer(ctx, 500, 590, 290, seg(a, 500, 800));
        const lean = v.still || v.done ? 0 : 26 * Math.sin(v.beat * 2.2);
        hero(ctx, v, [500 + lean, 775 - 24 * arc(seg(v.win ? a : 0, 200, 600)), 2.3], mood, { look: s.sponge ? [clamp((s.sponge[0] - 500) / 300, -1, 1), 0] : [0, 0] });
      }
      ink(ctx, 'M100 690H900V800H100Z', SLATE, 10);
      if (v.win) {
        const g = mix(-300, 1200, soft(seg(a, 200, 800)));
        ink(ctx, `M${g} 200h90l-220 600h-90Z`, 'rgba(255, 255, 255, .75)', 0);
      }
      line(ctx, 'M190 330L250 280M190 390L310 290', PAPER, 14);
      ctx.restore();

      // Mứt: các ô bẩn dính liền thành mảng.
      const slide = v.win ? seg(a, 0, 420) : v.fail ? seg(a, 420, 760) : 0; // đáp xóc thì mứt cũng tuột
      if (slide < 1) {
        const [jam, shine, seeds] = [[], [], []];
        s.dirty.forEach((d, i) => {
          if (!d) return;
          const col = i % 7;
          const [x, y] = [200 + 100 * col, 300 + 100 * Math.floor(i / 7) + slide * slide * 560];
          const right = col < 6 && s.dirty[i + 1];
          jam.push([x, y, 58 + (i % 3) * 3]);
          if (right) jam.push([x + 50, y + 4 * ((i % 3) - 1), 50]);
          if (s.dirty[i + 7]) jam.push([x, y + 50, 50]);
          else jam.push([x - 14 + 9 * (i % 4), y + 58, 20], [x - 14 + 9 * (i % 4), y + 72 + 5 * (i % 3), 15]); // giọt chảy
          if (right && s.dirty[i + 7] && s.dirty[i + 8]) jam.push([x + 50, y + 50, 40]);
          if ((i * 5) % 7 < 3) shine.push([x, y]);
          seeds.push([x + 20 - 13 * (i % 4), y + 14 - 11 * (i % 3)]);
        });
        ctx.save();
        ctx.clip(pane);
        blob(ctx, jam, RED, 9);
        for (const [x, y] of shine) line(ctx, `M${x - 34} ${y - 10}q2 -24 28 -28`, PINK, 11);
        for (const [x, y] of seeds) ink(ctx, oval(x, y, 5, 8, 0.4), YELLOW, 0);
        ctx.restore();
      }
      ink(ctx, pane, null, 40);
      line(ctx, pane, METAL, 22);
      // Mũi máy bay.
      ink(ctx, oval(500, 905, 135, 112), RED, 13);
      line(ctx, 'M420 860Q440 826 476 818', PINK, 13);

      if (v.fail) {
        // Dây phơi quét tới từ trên, tất và quần mắc lại.
        const drop = (1 - land) * -900;
        const swing = 0.12 * Math.sin(seg(a, 450, 1200) * 9) * (1 - seg(a, 450, 1200));
        place(ctx, [0, drop], () => {
          line(ctx, 'M-30 640Q260 880 500 812Q740 880 1030 600', INK, 13);
          place(ctx, [500, 800, 1, 1, swing], () => {
            const sock = 'M-150 -10Q0 -56 150 -10L156 96Q200 104 262 116Q330 140 316 196Q290 236 200 226L-90 226Q-172 200 -160 110Z';
            ink(ctx, sock, YELLOW, 0);
            ctx.save();
            ctx.clip(new Path2D(sock));
            for (const y of [40, 104]) line(ctx, `M-190 ${y}Q0 ${y - 40} 190 ${y}`, BLUE, 28);
            ink(ctx, oval(290, 190, 90), BLUE, 9);
            ink(ctx, oval(-140, 190, 76), BLUE, 9);
            ctx.restore();
            ink(ctx, sock, null, 12);
          });
          place(ctx, [838, 706, 1, 1, -0.24 + swing], () => {
            ink(ctx, 'M-120 -14Q0 -30 120 -14L142 176L22 186L0 90L-22 186L-142 176Z', PAPER, 12);
            for (const [x, y] of [[-84, 40], [-20, 30], [48, 44], [92, 96], [-98, 116], [-56, 146], [66, 148], [98, 22]]) ink(ctx, oval(x, y, 15), PINK, 6);
            line(ctx, 'M-120 -14Q0 -30 120 -14', RED, 13);
          });
          for (const [x, y] of [[390, 800], [610, 800], [742, 726], [930, 676]]) ink(ctx, box(x - 10, y - 40, 20, 62, 6), WOOD, 8);
        });
      }
    });

    if (!v.done) {
      const [x, y] = s.sponge ?? (v.keys ? [300, s.r ? 300 : 400] : [800, 880]); // bản khó bắt đầu ở hàng trên cùng
      const wag = v.still || s.sponge ? 0 : 16 * Math.sin(v.beat * 8);
      if (!s.sponge && !v.keys) cord(ctx, 'M690 856l-26 24l26 24M916 856l26 24l-26 24', YELLOW, 12, 7);
      // Bằng phím, bản khó chỉ lau một hàng ba ô: khung vẽ đúng hàng đó.
      if (v.keys && s.r) cord(ctx, box(x - 150, y - 50, 300, 100, 20), YELLOW, 14);
      else if (v.keys) chosen(ctx, x, y, 150);
      place(ctx, [x + wag, y], () => {
        ink(ctx, box(-86, -58, 172, 116, 30), YELLOW, 13);
        ink(ctx, 'M-80 14H80V28Q80 52 56 52H-56Q-80 52 -80 28Z', GREEN, 0);
        ink(ctx, box(-86, -58, 172, 116, 30), null, 13);
        for (const [cx, cy, r] of [[-46, -26, 10], [4, -14, 8], [44, -30, 11]]) ink(ctx, oval(cx, cy, r), ORANGE, 0);
        blob(ctx, [[-70, -54, 20], [-42, -66, 16], [76, 46, 18]], PAPER, 6);
      });
    }
  },

  bee(ctx, s, v) {
    const { x, y } = s;
    const { a } = v;
    const side = s.fromLeft ? -1 : 1; // phía ong đến
    const h = CAST[v.hero];
    const huff = v.fail ? soft(seg(a, 0, 240)) * (1 - seg(a, 240, 300)) : 0;
    const blow = v.fail ? seg(a, 260, 640) : 0;
    const jolt = v.fail ? arc(seg(a, 260, 560)) : 0;
    ground(ctx, SKY);
    puff(ctx, 90, 140, 1.4);
    puff(ctx, 930, 220, 1.2);

    const K = 4.7;
    place(ctx, [x, y + 20 * jolt - 20 * huff, K], () => {
      ctx.translate(-h.face[0], -h.face[1] - (h.close ?? 22));
      h.body(ctx, 12 / K);
    });

    // Vị trí ong: bay tới, dạo trên mũi, rồi tùy kết quả.
    const [down, up] = [s.land ?? 0.35, s.leave ?? 0.8]; // bản khó đổi mốc đáp và bay đi
    const land = seg(v.u, 0, down);
    const stroll = v.still ? 0 : 0.55 * Math.sin(seg(v.u, down, up) * TAU * 1.25);
    const angle = v.u < down ? 0 : stroll;
    const on = [x + 138 * Math.sin(angle), y - 138 * Math.cos(angle)];
    const start = [x + side * 430, y - 330];
    let [bx, by] = [mix(start[0], on[0], land), mix(start[1], on[1], land) - (v.still ? 0 : 34 * Math.sin(land * 15) * (1 - land))];
    let rot = angle;

    const mood = v.win ? 'happy' : v.fail ? (a < 700 ? 'worried' : 'oops') : 'worried';
    const watch = [clamp((bx - x) / 300, -1, 1), clamp((by - y + 160) / 200, -1, 1)];
    const lid = v.hero === 3 ? HAZE : h.skin;
    for (const d of [-1, 1]) {
      const [ex, ey] = [x + d * 98, y - 176];
      if (v.fail && a < 640 && a > 60) {
        line(ctx, `M${ex - d * 46} ${ey}L${ex + d * 40} ${ey - 34}M${ex - d * 46} ${ey}L${ex + d * 40} ${ey + 30}`, INK, 17);
      } else {
        // Hai mắt chụm vào nhìn con ong.
        const look = v.done ? [side * 0.8, -0.1] : [clamp(watch[0] - d * 0.45 * land, -1, 1), watch[1]];
        eye(ctx, ex, ey, mood === 'worried' ? 58 : 64, mood, look, mood === 'oops' ? lid : null, 13);
        if (mood === 'worried') line(ctx, `M${ex + d * 52} ${ey - 88}L${ex - d * 30} ${ey - 118}`, INK, 17);
      }
    }

    // Miệng rồi ria giả.
    const my = y + 200;
    if (v.win) {
      ink(ctx, `M${x - 84} ${my}H${x + 84}Q${x + 72} ${my + 90} ${x} ${my + 90}Q${x - 72} ${my + 90} ${x - 84} ${my}Z`, '#6B1020', 13);
      ink(ctx, oval(x, my + 66, 38, 18), PINK, 0);
    } else if (v.fail && a > 240 && a < 700) {
      ink(ctx, oval(x, my + 26, 70 - 30 * seg(a, 560, 700), 84 * (1 - 0.7 * seg(a, 560, 700))), '#6B1020', 13);
    } else if (v.fail) {
      line(ctx, `M${x - 56} ${my + 12}Q${x - 28} ${my - 18} ${x} ${my + 4}T${x + 56} ${my - 6}`, INK, 16);
    } else {
      line(ctx, `M${x - 34} ${my + 34}Q${x} ${my + 22} ${x + 34} ${my + 34}`, INK, 14);
    }
    const mx = mix(x, clamp(x - side * 330, 185, 815), soft(blow));
    const mustacheY = mix(y + 146, 850, blow) - 260 * arc(blow);
    place(ctx, [mx, mustacheY, 1, 1, -side * mix(0, TAU + 0.5, soft(blow))], () =>
      ink(ctx, 'M0 -18Q60 -52 112 -8Q140 18 176 -14Q170 60 104 62Q40 62 0 22Q-40 62 -104 62Q-170 60 -176 -14Q-140 18 -112 -8Q-60 -52 0 -18Z', BROWN, 11));

    // Mũi: chỗ phải nhấn.
    const held = s.held && !v.done;
    const swell = 1 + 0.16 * huff - 0.1 * jolt;
    if (!v.done && !held) {
      const r = 150 + (v.still ? 0 : 12 * Math.sin(v.beat * 8));
      const ring = new Path2D();
      for (const c of [0, Math.PI]) {
        ring.moveTo(x + r * Math.cos(c - 0.6), y + r * Math.sin(c - 0.6));
        ring.arc(x, y, r, c - 0.6, c + 0.6);
      }
      cord(ctx, ring, YELLOW, 16);
    }
    const nose = (s.r ?? 110) / 110; // bản khó: mũi nhỏ đúng bằng vùng nhận
    place(ctx, [x, y, (held ? 1.05 : swell) * nose, (held ? 0.94 : swell) * nose], () => {
      ink(ctx, oval(0, 0, 110), v.fail && a > 300 ? '#E8503A' : PINK, 14);
      ink(ctx, oval(-40, -46, 26, 17, -0.6), PAPER, 0);
    });
    if (held) cord(ctx, oval(x, y, 74), YELLOW, 14);

    if (jolt) for (const d of [-2, -1, 0, 1, 2]) {
      const c = Math.PI / 2 + d * 0.42;
      const [r0, r1] = [250 + 120 * blow, 350 + 190 * blow];
      cord(ctx, `M${x + r0 * Math.cos(c)} ${y + 90 + r0 * Math.sin(c)}L${x + r1 * Math.cos(c)} ${y + 90 + r1 * Math.sin(c)}`, FOAM, 16);
    }

    // Ong: thoát thì vẫy chào, hắt xì thì che ô lườm.
    let size = 1.25;
    if (v.done) {
      const f = soft(v.win ? seg(a, 0, 700) : seg(a, 280, 800));
      const goal = v.win ? [clamp(x + side * 330, 170, 830), 170] : [clamp(x + side * 330, 170, 830), 860];
      [bx, by] = [mix(bx, goal[0], f), mix(by, goal[1], f) - 70 * arc(f)];
      rot = v.fail ? mix(angle, TAU * side, f) : mix(rot, -0.15 * side, f);
      size = mix(1.25, 1.8, f);
    }
    place(ctx, [bx, by, -side * size, size, rot], () => {
      const wing = v.still || (v.done && a === END) ? 1 : 0.7 + 0.3 * Math.sin((v.now + a) / 14);
      if (v.fail && a > 760) {
        const o = pop(seg(a, 760, 960));
        cord(ctx, 'M66 34V-120', WOOD, 6, 5);
        cord(ctx, 'M22 26Q46 46 64 26', YELLOW, 5, 5);
        place(ctx, [66, -96, o], () => ink(ctx, 'M-92 14C-84 -66 84 -66 92 14Q62 -8 32 14Q0 -8 -32 14Q-62 -8 -92 14Z', BLUE, 9));
      }
      for (const [r, d] of [[-0.5, -16], [0.15, 6]]) place(ctx, [d, -24, 1, wing, r], () => ink(ctx, oval(0, -32, 20, 34), FOAM, 7));
      const belly = oval(0, 0, 50, 35);
      ink(ctx, 'M-48 -6L-70 2L-48 10Z', INK, 5);
      ink(ctx, belly, YELLOW, 0);
      ctx.save();
      ctx.clip(belly);
      line(ctx, 'M-26 -40V40M-2 -40V40', INK, 13);
      ctx.restore();
      ink(ctx, belly, null, 9);
      line(ctx, 'M24 -30Q26 -54 40 -56M38 -24Q48 -44 60 -42', INK, 6);
      eye(ctx, 28, -6, 14, v.win ? 'happy' : v.fail && a > 700 ? 'oops' : 'calm', [0.3, 0.2], v.fail && a > 700 ? YELLOW : null, 5);
      if (v.fail && a > 700) line(ctx, 'M12 -26L42 -18M30 18Q38 10 46 14', INK, 6);
      else line(ctx, 'M26 14Q36 20 44 10', INK, 5);
      if (v.win) cord(ctx, 'M10 28Q24 50 44 44', YELLOW, 5, 5);
    });
  },

  pigeons(ctx, s, v) {
    const { a } = v;
    const flight = s.flight ?? Math.round(v.limit * 0.4); // như FLIGHT trong shared/escape.js
    ground(ctx, GRASS);
    for (const [x, y] of [[120, 130], [420, 90], [860, 330], [90, 420], [640, 250], [930, 80]]) line(ctx, `M${x} ${y}l-10 -24M${x + 14} ${y}v-30M${x + 28} ${y}l12 -22`, '#7DBB62', 8);
    place(ctx, [500, 760, 1, 1, 0.06], () => {
      const cloth = box(-430, -290, 860, 620, 20);
      ink(ctx, cloth, PAPER, 0);
      for (const x of [-430, -250, -50, 150, 350]) ink(ctx, box(x, -290, Math.abs(x) > 300 ? 80 : 100, 620), 'rgba(242, 140, 192, .35)', 0);
      for (const y of [-250, -50, 150]) ink(ctx, box(-430, y, 860, 100), 'rgba(242, 140, 192, .35)', 0);
      ink(ctx, cloth, null, 10);
    });

    const mood = v.win ? 'happy' : v.fail ? (a < 760 ? 'worried' : 'oops') : tense(v);
    if (v.win) cheer(ctx, 500, 370, 170, seg(a, 300, 600));
    hero(ctx, v, [500, 512 - 30 * arc(seg(v.win ? a : 0, 200, 560)), 1.2], mood, {
      look: v.fail ? (a < 760 ? [0, -0.9] : [0, 0]) : [0, 0.7],
    });
    ink(ctx, oval(500, 760, 243), PAPER, 12);
    ink(ctx, oval(500, 760, 184), '#DCE9F2', 7);

    const lift = v.fail ? soft(seg(a, 300, 950)) : 0;
    const bread = [mix(500, 680, lift), mix(752, 200, lift)];
    if (v.fail && a > 520) {
      const k = pop(seg(a, 520, 760));
      place(ctx, [440, 760, k, k, -0.1], () => {
        ink(ctx, 'M-62 -96L-46 -84L-30 -96L-14 -84L2 -96L18 -84L34 -96L50 -84L62 -96V90L46 78L30 90L14 78L-2 90L-18 78L-34 90L-50 78L-62 90Z', PAPER, 9);
        line(ctx, 'M-36 -52H34M-36 -20H16M-36 12H34M-36 46H-8M18 46H36', INK, 9);
      });
      place(ctx, [588, 790, k], () => {
        ink(ctx, oval(0, 0, 54), YELLOW, 11);
        ink(ctx, oval(0, 0, 36), null, 6);
        ink(ctx, 'M0 -20L18 0L0 20L-18 0Z', ORANGE, 6);
      });
    }
    if (!v.fail) loaf(ctx, ...bread, v.win ? 1 + 0.1 * arc(seg(a, 200, 500)) : 1);

    const slots = [[-165, -36], [165, -36], [-55, -88], [55, -88], [-110, 6], [110, 6]];
    s.birds.forEach((b, i) => {
      if (v.now < b.from && !v.fail) return;
      const f = clamp(((b.gone ?? v.now) - b.from) / flight);
      let [x, y] = [mix(b.x0, b.x1, f), mix(b.y0, b.y1, f)];
      let dir = b.x0 < 500 ? 1 : -1;
      let size = 1.02;
      let scared = false;
      if (v.fail) {
        // Cả đàn kéo đến, mỗi con quắp một góc bánh.
        const g = soft(seg(a, 0, 320));
        x = mix(x, bread[0] + slots[i][0], g);
        y = mix(y, bread[1] + slots[i][1], g);
        if (g > 0.6) dir = 1; // cả đàn cùng bay về bên phải
        size = mix(1.02, 0.74, g);
      } else if (b.gone !== null) {
        const g = (v.now - b.gone + a) / 420;
        if (g >= 1 || v.still) return;
        scared = true;
        for (const d of [-1, 1]) feather(ctx, x + d * 70 * g, y + 60 * g * g, d * (1 + g), 0.7);
        x += (b.x0 - 500) * g * 1.3;
        y += (b.y0 - 760) * g * 1.3;
        dir = -dir;
      }
      const flap = v.still || (v.done && a === END) ? 1 : Math.sin((v.now + a) / 55 + i * 2);
      place(ctx, [x, y, dir * size, size], () => pigeon(ctx, Math.abs(flap) < 0.25 ? 0.25 : flap, scared ? 'worried' : 'calm'));
      if (v.keys && !v.done && s.pick === i && b.gone === null) chosen(ctx, x, y - 10, 135);
    });
    if (v.fail) loaf(ctx, bread[0], bread[1] + 30, 1);
  },

  pump(ctx, s, v) {
    const { a } = v;
    const [cx, cy, r0, r1] = [500, 500, 215, 365];
    const at = (f) => Math.PI * (1 + f);
    const wedge = (f0, f1) => {
      const p = new Path2D();
      p.arc(cx, cy, r1, at(f0), at(f1));
      p.arc(cx, cy, r0, at(f1), at(f0), true);
      p.closePath();
      return p;
    };
    const spoke = (f, from, to) => {
      const [c, d] = [Math.cos(at(f)), Math.sin(at(f))];
      return `M${cx + from * c} ${cy + from * d}L${cx + to * c} ${cy + to * d}`;
    };
    ground(ctx, SKY);
    puff(ctx, 90 + 6 * v.beat, 90, 1);
    puff(ctx, 930 + 5 * v.beat, 120, 1.1);
    ink(ctx, 'M-20 800Q260 760 520 796T1020 780V1020H-20Z', GRASS, 10);

    // Mặt đồng hồ: vùng cần dừng vừa tô, vừa gạch chéo, vừa có mũi tên chỉ vào.
    ink(ctx, box(cx - 70, cy, 140, 330, 20), SLATE, 11);
    ink(ctx, wedge(0, 1), PAPER, 0);
    const zone = wedge(s.from, s.to);
    ink(ctx, zone, '#5CCB8F', 0);
    hatch(ctx, zone, [130, 130, 870, 500], INK, 7, 34);
    for (let i = 1; i < 10; i++) line(ctx, spoke(i / 10, r1 - 34, r1), INK, 6);
    ink(ctx, zone, null, 12);
    ink(ctx, wedge(0, 1), null, 14);
    const mid = (s.from + s.to) / 2;
    const nudge = v.still || v.done ? 0 : 8 * Math.sin(v.beat * 7);
    place(ctx, [cx + (418 + nudge) * Math.cos(at(mid)), cy + (418 + nudge) * Math.sin(at(mid)), 1, 1, at(mid) + Math.PI / 2], () =>
      ink(ctx, 'M-34 -26L0 34L34 -26Q0 -12 -34 -26Z', YELLOW, 10));
    cord(ctx, spoke(s.needle, 0, 318), RED, 16, 8);
    ink(ctx, oval(cx, cy, 46), METAL, 12);
    ink(ctx, oval(cx, cy, 13), INK, 0);

    const h = CAST[v.hero];
    const size = 0.6 + 0.42 * s.needle;
    const press = v.still || v.done ? 0.3 : 0.5 + 0.5 * Math.sin(v.beat * 9);
    const handle = 716 + 46 * press;
    const fly = v.fail && a > 120;
    if (!v.done || (v.fail && !fly)) cord(ctx, 'M370 884C470 960 560 850 640 912S770 940 790 884', ORANGE, 12, 7);
    else cord(ctx, 'M370 884C450 960 520 880 590 930q30 20 60 0', ORANGE, 12, 7);
    cord(ctx, `M370 ${handle}V800`, METAL, 12, 7);
    ink(ctx, box(338, 786, 64, 112, 12), RED, 10);
    ink(ctx, box(306, 890, 128, 22, 8), SLATE, 9);
    cord(ctx, `M326 ${handle}H414`, WOOD, 14, 7);

    if (v.win) {
      const f = soft(seg(a, 0, 450));
      const [hx, hy] = [600, 925];
      const [nx, ny] = [mix(200, hx, f), hy - 40 * arc(f)];
      const hand = [nx + 1.2 * (h.arm[0] + 32), ny + 1.2 * (h.arm[1] - 48)];
      const [bx, by] = [mix(790, 800, f), mix(890, 690, f)];
      cheer(ctx, bx, by - 170, 190, seg(a, 450, 700));
      cord(ctx, `M${hand[0]} ${hand[1]}Q${bx - 10} ${hand[1] + 40} ${bx} ${by}`, PAPER, 5, 5);
      balloon(ctx, bx, by, mix(size, 1.08, pop(seg(a, 0, 300))), 0.08 * f);
      hero(ctx, v, [nx, ny, 1.2], 'happy');
    } else if (!fly) {
      balloon(ctx, 790, 890, size);
      const reach = (326 - 200) / 1.2 - h.arm[0];
      hero(ctx, v, [200, 915, 1.2], v.fail ? 'worried' : tense(v), {
        look: [0.6, -0.8], arms: [undefined, [reach, (handle - 915) / 1.2 - h.arm[1]]],
      });
    } else {
      // Bóng xì hơi kéo nhân vật bay lòng vòng rồi treo lơ lửng.
      const g = seg(a, 120, 1080);
      const way = (f) => {
        const th = TAU * 1.5 * f;
        return [mix(790, 560, f) - 300 * Math.sin(th) * (1 - f), mix(890, 440, soft(f)) - 130 * (1 - Math.cos(th)) * (1 - f)];
      };
      const trail = Array.from({ length: 41 }, (_, i) => way((g * i) / 40)).flat();
      ctx.setLineDash([4, 30]);
      cord(ctx, polyline(trail), PAPER, 10, 6);
      ctx.setLineDash([]);
      const [bx, by] = way(g);
      const k = mix(size, 0.7, g);
      const swing = 0.5 * Math.cos(TAU * 1.5 * g) * (1 - g) + 0.14;
      const catchUp = soft(seg(a, 120, 300));
      const body = [bx - 1.1 * (h.arm[0] + 6), by + 170 - 1.1 * h.arm[1]];
      const [hx, hy] = [mix(200, body[0], catchUp), mix(915, body[1], catchUp)];
      cord(ctx, `M${bx} ${by}Q${bx + 22} ${by + 50} ${mix(330, bx, catchUp)} ${mix(780, by + 112, catchUp)}`, PAPER, 5, 5);
      balloon(ctx, bx, by, k, swing);
      if (g < 1) for (const d of [0, 1, 2]) puff(ctx, bx + 30 + d * 34, by + 24 + d * 16, 0.34 - d * 0.08);
      hero(ctx, v, [hx, hy, 1.1], a < 820 ? 'worried' : 'oops', { arms: [[30, -30], [6, -52]], walk: g < 1 ? g * 24 : 1.1 });
    }
  },

  raft(ctx, s, v) {
    const { a } = v;
    const full = clamp(s.count, 0, s.need);
    const bob = v.still || v.done ? 0 : 5 * Math.sin(v.beat * 3);
    ground(ctx, SKY);
    sun(ctx, 120, 130);
    puff(ctx, 340 + 6 * v.beat, 120, 1.1);
    puff(ctx, 900 + 5 * v.beat, 190, 1.2);
    ctx.fillStyle = HAZE;
    ctx.fill(new Path2D('M-20 650Q160 560 330 640Q560 540 760 640Q900 580 1020 640V720H-20Z'));
    ink(ctx, 'M-20 690q42 -22 85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0V1020H-20Z', WATER, 9);

    const jump = v.done ? seg(a, 0, 380) : 0;
    const limp = v.fail ? soft(seg(a, 300, 560)) : 0;
    const drift = v.win ? -30 * soft(seg(a, 400, 1200)) : 0;
    const [rx, ry] = [628 + drift, 800 + bob];
    const w = 600 / s.need;
    // Mỗi lần nhấn phồng một ngăn: đếm được còn mấy ngăn.
    if (limp < 1) for (let i = 0; i < s.need; i++) {
      const on = v.win || i < full;
      const tall = on ? mix(172, 30, limp) : 30;
      const x = rx - 300 + i * w;
      ink(ctx, box(x, ry - tall, w, tall + 10, Math.min(w / 2, tall / 2)), i % 2 ? PAPER : RED, 10);
      if (on && !limp) line(ctx, `M${x + 20} ${ry - tall + 46}q2 -18 14 -22`, i % 2 ? HAZE : PINK, 9);
      if (!on) line(ctx, `M${x + 22} ${ry - 12}l12 7l12 -9`, INK, 5);
    }

    const h = CAST[v.hero];
    if (!v.done) {
      // Ống thổi từ miệng xuống van.
      const mouth = [130 + 1.15 * (h.face[0] + 8), 716 + 1.15 * (h.face[1] + (h.mouth ?? 36))];
      const tube = `M${mouth[0]} ${mouth[1]}C${mouth[0] + 130} ${mouth[1] - 40} 250 ${ry} 326 ${ry - 8}`;
      ink(ctx, 'M-20 712H262V752H-20Z', WOOD, 10);
      for (const x of [60, 210]) ink(ctx, box(x, 752, 34, 300), EARTH, 9);
      hero(ctx, v, [130, 716, 1.15], tense(v), { look: [0.8, 0.5] });
      cord(ctx, tube, YELLOW, 12, 7);
      const tap = v.still ? 0 : Math.max(0, Math.sin(v.beat * 13));
      for (const [r, n] of [[52, 1], [92, 0.6]]) if (v.still || tap < 0.5) cord(ctx, oval(620, 440, r * 1.25, r * 0.55), YELLOW, 10 * n, 6);
      glove(ctx, 620, 440 - 60 * tap, 1.3);
    } else {
      ink(ctx, 'M-20 712H262V752H-20Z', WOOD, 10);
      for (const x of [60, 210]) ink(ctx, box(x, 752, 34, 300), EARTH, 9);
      const sit = jump === 1;
      const seat = v.win ? ry - 168 : mix(ry - 150, ry + 26, limp);
      const y = mix(716, seat, jump) - 200 * arc(jump);
      const mood = v.win ? 'happy' : a < 720 ? 'worried' : 'oops';
      if (limp) {
        // Phao xẹp thành cái bánh tráng mỏng dính.
        const [px, py] = [rx, ry + 14];
        ink(ctx, `M${px - 320} ${py}Q${px - 330} ${py - 44} ${px - 200} ${py - 40}Q${px - 90} ${py - 62} ${px} ${py - 46}Q${px + 120} ${py - 64} ${px + 210} ${py - 38}Q${px + 330} ${py - 40} ${px + 318} ${py + 4}Q${px + 290} ${py + 48} ${px + 150} ${py + 40}Q${px + 40} ${py + 64} ${px - 90} ${py + 46}Q${px - 290} ${py + 52} ${px - 320} ${py}Z`, CREAM, 11);
        for (let i = 0; i < 26; i++) {
          const t = i * 2.4;
          const r = Math.sqrt((i + 0.5) / 26);
          ink(ctx, oval(px + 285 * r * Math.cos(t), py + 32 * r * Math.sin(t), 6, 4), i % 3 ? BROWN : ORANGE, 0);
        }
      }
      if (v.win) cheer(ctx, rx, seat - 130, 185, seg(a, 420, 680));
      hero(ctx, v, [mix(130, rx, jump), y, 1.2, 1.2 * (1 - 0.14 * arc(seg(a, 380, 560)))], mood, {
        sit, arms: sit && v.fail ? [[46, 30], [46, 30]] : undefined,
      });
      if (v.fail && a > 300 && a < 760) for (const d of [-1, 1]) for (const i of [0, 1, 2]) {
        const f = seg(a, 300 + i * 70, 620 + i * 70);
        puff(ctx, rx + d * (300 + 130 * f), ry - 30 - 40 * i * f, 0.55 * arc(f) + 0.01);
      }
    }
    const front = ry + (v.fail ? 34 : 8);
    ink(ctx, `M-20 ${front}q42 -22 85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0V1020H-20Z`, WATER, 9);
    for (const [x, y] of [[180, 900], [470, 950], [760, 890]]) line(ctx, `M${x - 40} ${y}q20 -18 40 0t40 0`, FOAM, 9);
  },

  jump(ctx, s, v) {
    const { a } = v;
    const [X, Y, R] = [300, 760, 62];
    ground(ctx, SKY);
    sun(ctx, 850, 140);
    puff(ctx, 200 + 6 * v.beat, 140, 1.2);
    puff(ctx, 560 + 5 * v.beat, 230, 0.9);
    ink(ctx, 'M-20 700Q230 560 480 670T1020 600V800H-20Z', GRASS, 9);
    ink(ctx, `M-20 ${Y}H1020V1020H-20Z`, CREAM, 11);
    line(ctx, 'M60 850h120M330 920h150M620 850h110M840 940h90', '#E3C98F', 10);

    const lift = v.fail ? mix(s.height, 0, seg(a, 0, 120)) : v.win ? mix(s.height, 0, soft(seg(a, 0, 220))) : s.height;
    const y = Y - 270 * lift;
    ink(ctx, oval(X, Y + 22, mix(84, 50, lift), 13), '#D3B77E', 0);

    // Quả vừa chạm chân là quả gần nhân vật nhất.
    const hit = v.fail ? s.melons.reduce((b, x, i) => (Math.abs(x - X) < Math.abs(s.melons[b] - X) ? i : b), 0) : -1;
    s.melons.forEach((mx, i) => {
      if (i === hit && a > 90) return;
      const x = v.win ? mx - a * 0.7 : mx;
      if (x > -80 && x < 1080) melon(ctx, x, Y - R, R, (x - X) / R);
    });

    if (!v.done) {
      const next = s.hits.findIndex((ms) => ms > v.now);
      const close = next >= 0 && s.hits[next] - v.now < v.limit * 0.13;
      if (close && !s.height) for (const d of [0, 1]) {
        cord(ctx, `M${X - 44} ${Y - 290 - d * 48}l44 -40l44 40`, YELLOW, 14, 8);
      }
      const up = s.height > 0;
      hero(ctx, v, [X, y, 1.2], up ? 'happy' : tense(v), {
        look: [0.9, 0.4], walk: up || v.still ? undefined : v.beat * 13, arms: up ? [[34, -34], [34, -34]] : undefined,
      });
      if (up) line(ctx, `M${X - 50} ${y + 26}v34M${X} ${y + 34}v40M${X + 50} ${y + 26}v34`, PAPER, 10);
      return;
    }
    const h = CAST[v.hero];
    if (v.win) {
      const hop = 60 * arc(seg(a, 500, 800));
      cheer(ctx, X, Y - 150 - hop, 190, seg(a, 420, 700));
      hero(ctx, v, [X, y - hop, 1.2], 'happy');
      const k = pop(seg(a, 260, 520));
      if (a > 300) melonSlice(ctx, X + 1.2 * (h.arm[0] + 34) + 42, y - hop + 1.2 * (h.arm[1] - 48) - 22, Math.max(0.1, k), 0.15);
      return;
    }
    const squash = 1 - 0.18 * arc(seg(a, 640, 860));
    if (a > 90) for (const [dx, dy, r] of [[-190, 34, 0.4], [170, 60, -0.3], [-90, 110, 2.9], [250, 20, 0.2]]) {
      const f = seg(a, 90, 640);
      melonSlice(ctx, X + dx * f, mix(Y - 60, Y + dy, f * f) - 190 * arc(f), 0.62, r * (3 - 2 * f));
    }
    hero(ctx, v, [X, y - 46 * arc(seg(a, 60, 380)), 1.2, 1.2 * squash], a < 700 ? 'worried' : 'oops', {
      look: a < 700 ? [0, -0.9] : [0, 0],
    });
    if (a > 90 && a < 330) burst(ctx, X + 30, Y - 70, 50 + 80 * seg(a, 90, 330), '#E8503A');
    if (a > 90) {
      // Nửa vỏ dưa bay lên rồi úp xuống đầu.
      const f = seg(a, 90, 680);
      const top = Y - 1.2 * 196 * squash;
      place(ctx, [X + 90 * arc(f), mix(Y - 70, top + 34, f) - 330 * arc(f), 1.3, 1.3, mix(-TAU, 0.08, f)], () => {
        const rind = 'M-76 14Q-78 -66 0 -70Q78 -66 76 14L54 0L34 16L12 0L-10 16L-32 0L-54 16Z';
        ink(ctx, rind, '#6CC06A', 0);
        line(ctx, 'M-46 -6Q-48 -40 -28 -58M0 -6V-62M46 -6Q48 -40 28 -58', STRIPE, 12);
        ink(ctx, rind, null, 9);
        line(ctx, 'M-66 10L-54 1L-32 1L-10 14L12 1L34 14L54 1L68 9', '#E8503A', 5);
      });
    }
  },

  stones(ctx, s, v) {
    const { a } = v;
    ground(ctx, WATER);
    for (let i = 0; i < 9; i++) {
      const [x, y] = [90 + ((i * 370) % 900), 90 + i * 92];
      line(ctx, `M${x - 40} ${y}q20 -18 40 0t40 0`, FOAM, 9);
    }
    ink(ctx, 'M-20 950Q240 916 500 944T1020 930V1020H-20Z', GRASS, 10);
    const R = 88;
    const last = s.stones.length - 1;
    const on = Math.min(s.next, last + 1) - 1; // phiến đang đứng, -1 là còn trên bờ
    const spot = (i) => (i < 0 ? [500, 985] : [s.stones[i].x, s.stones[i].y + 6]);
    const from = spot(v.win ? on - 1 : on);
    const k = v.win ? soft(seg(a, 0, 260)) : 0;
    const to = spot(on);
    const [x, y] = [mix(from[0], to[0], k), mix(from[1], to[1], k) - 90 * arc(k)];

    // Hụt chân: rơi xuống nước ngay trước phiến đang đứng, không che số của phiến khác.
    const fall = v.fail ? seg(a, 60, 380) : 0;
    const wet = [from[0], Math.min(from[1] + 165, 875)];

    s.stones.forEach((o, i) => {
      place(ctx, [o.x, o.y], () => {
        ink(ctx, oval(0, 20, R + 18, R * 0.82), FOAM, 0);
        ink(ctx, oval(0, 16, R, R * 0.76), SLATE, 11);
        ink(ctx, oval(0, 0, R, R * 0.76), i <= on ? '#8FBF9B' : METAL, 11);
        if (i <= on) line(ctx, 'M-44 -34q14 -14 28 -14M20 46q18 -4 28 -16', PAPER, 8);
      });
    });
    if (!v.fail) hero(ctx, v, [x, y, 0.74], v.win ? 'happy' : tense(v), { look: [0, 0.4] });
    s.stones.forEach((o, i) => {
      if (i <= on) return;
      place(ctx, [o.x, o.y, 1.25], () => {
        line(ctx, DIGITS[i], PAPER, 23);
        line(ctx, DIGITS[i], INK, 11);
      });
    });
    if (v.win) cheer(ctx, x, y - 90, 130, seg(a, 260, 560));
    if (v.keys && !v.done && s.stones[s.pick]) chosen(ctx, s.stones[s.pick].x, s.stones[s.pick].y + 4, 112);
    if (!v.fail) return;

    if (fall < 1) {
      hero(ctx, v, [mix(from[0], wet[0], fall), mix(from[1], wet[1], fall * fall) - 120 * arc(fall), 0.9, 0.9, 0.5 * Math.sin(fall * 9)], 'worried', { arms: [[34, -40], [34, -40]] });
      return;
    }
    const [wx, wy] = wet;
    const rise = soft(seg(a, 440, 720));
    const feet = wy + 40 + 110 * (1 - rise);
    ink(ctx, oval(wx, wy + 14, 150, 44), FOAM, 9);
    ctx.save();
    ctx.beginPath();
    ctx.rect(-20, -20, 1040, wy + 34);
    ctx.clip();
    hero(ctx, v, [wx, feet, 1.15], a < 640 ? 'worried' : 'oops', { arms: [[40, 26], [40, 26]] });
    ctx.restore();
    ink(ctx, `M${wx - 118} ${wy + 6}q30 26 59 6t59 0t59 0t59 -6Q${wx + 110} ${wy + 50} ${wx} ${wy + 52}Q${wx - 110} ${wy + 50} ${wx - 118} ${wy + 6}Z`, WATER, 8);
    if (a > 640) for (const [dx, dy] of [[-104, -150], [108, -120], [-120, -70], [118, -190]]) {
      ink(ctx, `M${wx + dx} ${wy + dy - 16}q15 24 0 25q-15 -1 0 -25Z`, JET, 6);
    }
    if (a < 640) for (const d of [-2, -1, 1, 2]) {
      const p = seg(a, 380, 640);
      ink(ctx, oval(wx + d * (40 + 60 * p), wy - 170 * arc(p), 18), FOAM, 8);
    }
    const f = seg(a, 700, 960);
    if (f) frog(ctx, mix(wx + 260, wx, f), mix(wy + 30, feet - 1.15 * 196 + 6, f) - 170 * arc(f), 1);
  },

  plates(ctx, s, v) {
    const { a } = v;
    ground(ctx, '#F7DFB5');
    for (let x = 70; x < 1000; x += 170) line(ctx, `M${x} -10V880`, '#EBCB95', 8);
    ink(ctx, 'M-20 890H1020V1020H-20Z', EARTH, 10);
    // Đồng hồ đĩa sắp đổ: thanh đầy dần, có vạch và chồng đĩa nghiêng ở cuối.
    const meter = box(270, 60, 400, 46, 23);
    ink(ctx, meter, PAPER, 0);
    ctx.save();
    ctx.clip(meter);
    const fill = box(270, 60, 400 * clamp(s.off), 46);
    ink(ctx, fill, ORANGE, 0);
    ctx.restore();
    if (s.off > 0) {
      ctx.save();
      ctx.clip(meter);
      hatch(ctx, fill, [270, 60, 670, 106], INK, 6, 30);
      ctx.restore();
    }
    ink(ctx, meter, null, 10);
    for (const i of [0, 1, 2]) plate(ctx, 752 + i * 12, 100 - i * 24, i, 0.1 + i * 0.14, 0.42);

    const h = CAST[v.hero];
    const K = 1.15;
    const floor = 945;
    const hx = clamp(s.hand, 0, 1000);
    const wob = v.still || v.done ? 0 : Math.sin(v.beat * 9) * (2 + 14 * s.off);
    const top = 420;
    if (!v.done) {
      // Vùng đặt tay: dải gạch chéo dưới chồng đĩa, rộng đúng mức cho phép.
      const band = box(s.x - 180, 676, 360, 48, 24);
      ink(ctx, band, '#5CCB8F', 0);
      hatch(ctx, band, [s.x - 180, 676, s.x + 180, 724], INK, 6, 30);
      ink(ctx, band, null, 9);
      ctx.setLineDash([14, 26]);
      line(ctx, `M${s.x - 170} 470V664M${s.x + 170} 470V664`, INK, 7);
      ctx.setLineDash([]);
    }
    const both = [-1, 1].map((d) => [32 - h.arm[0], (700 - floor) / K - h.arm[1]]);
    const pole = (x) => cord(ctx, `M${hx} 700Q${mix(hx, x, 0.2)} ${top + 110} ${x} ${top + 22}`, WOOD, 13, 7);

    if (v.fail) {
      const g = seg(a, 0, 1100);
      const mood = a < 620 ? 'worried' : 'oops';
      cord(ctx, `M${hx + 100 * seg(a, 100, 400)} ${mix(560, 930, seg(a, 100, 400) ** 2)}h150`, WOOD, 13, 7);
      // Đĩa nhựa: rơi xuống rồi nảy tưng tưng, một cái úp lên đầu.
      PLATES.forEach((_, i) => {
        const start = [s.x + (i - 2) * 8, top - i * 27];
        if (i === 5) {
        hero(ctx, v, [hx, floor, K], mood, { arms: a < 260 ? both : undefined, look: a < 620 ? [0, -0.8] : [0, 0] });
          const f = seg(a, 0, 640);
          const head = floor - K * 200;
          plate(ctx, mix(start[0], hx, f), mix(start[1], head, f) - 150 * arc(f), i, mix(-TAU, 0.12, f));
          return;
        }
        const goal = clamp(hx + [-330, -190, 200, 330, 60][i], 110, 890);
        const f = clamp(g * 1.15 - i * 0.03);
        const height = f < 0.36 ? 1 - (f / 0.36) ** 2 : f < 0.72 ? 0.46 * arc((f - 0.36) / 0.36) : 0.16 * arc((f - 0.72) / 0.28);
        const rest = 955 - (i % 2) * 40;
        const end = [0.12, -0.5, 0.45, -0.14, 0.05][i];
        const x = mix(start[0], goal, f);
        const py = mix(rest, start[1], height);
        plate(ctx, x, py, i, end * f + (1 - f) * TAU * (i % 2 ? 1 : -1));
        if (f > 0.34 && a < END) line(ctx, `M${x - 80} ${rest + 18}q-20 -8 -26 -24M${x + 80} ${rest + 18}q20 -8 26 -24`, INK, 7);
      });
      return;
    }
    const k = v.win ? soft(seg(a, 0, 400)) : 0;
    const x = mix(s.x, hx, k);
    const base = mix(top, 684, k);
    if (v.win) cheer(ctx, hx, base - 80, 190, seg(a, 420, 700));
    if (k < 0.5) pole(x);
    const lean = (x - hx) / 150;
    hero(ctx, v, [hx, floor, K], v.win ? 'happy' : tense(v), { arms: v.win ? both.map(([dx, dy]) => [dx + 34 * k, dy]) : both, look: [clamp(lean, -1, 1), -0.8] });
    PLATES.forEach((_, i) => plate(ctx, x + (lean * 5 * (1 - k) + wob) * i, base - i * 27, i, v.win ? 0 : wob * 0.004 * i));
    if (!v.done) ink(ctx, oval(hx, 700, 17), YELLOW, 9);
  },

  dodge(ctx, s, v) {
    const { a } = v;
    const X = [200, 500, 800];
    const FLOOR = 890;
    ground(ctx, '#E9D9F2');
    for (const x of [350, 650]) line(ctx, `M${x} -10V800`, '#C9B3DA', 9);
    ink(ctx, 'M-20 800H1020V1020H-20Z', WOOD, 10);
    X.forEach((x) => ink(ctx, oval(x, FLOOR, 136, 46), CREAM, 9));

    const next = v.done ? -1 : s.waves.findIndex((w) => w.at > v.now);
    if (next >= 0) {
      // Bóng gối lớn dần trên sàn, gạch chéo; làn trống để nguyên.
      const w = s.waves[next];
      const k = clamp(w.y / 700);
      if (w.y > -150) w.lanes.forEach((bad, i) => {
        if (!bad) return;
        const shade = oval(X[i], FLOOR, mix(74, 132, k), mix(25, 44, k));
        ink(ctx, shade, '#8B78A6', 0);
        hatch(ctx, shade, [X[i] - 136, FLOOR - 46, X[i] + 136, FLOOR + 46], INK, 7, 30);
        ink(ctx, shade, null, 8);
        cord(ctx, `M${X[i] - 34} 950l34 30l34 -30`, ORANGE, 12, 7);
      });
    }

    const x = X[s.lane];
    const hop = v.win ? 50 * arc(seg(a, 260, 560)) : 0;
    const buried = v.fail ? soft(seg(a, 120, 620)) : 0;
    if (!v.done) chosen(ctx, x, FLOOR - 98, 142);
    if (v.win) {
      const k = pop(seg(a, 0, 300));
      if (k > 0) for (const [dx, dy, c, r] of [[-90, 22, BLUE, 0.1], [90, 26, YELLOW, -0.1], [0, -34, PINK, 0.04]]) pillow(ctx, x + dx, FLOOR + dy, r, c, Math.max(0.05, k));
      cheer(ctx, x, FLOOR - 210 - hop, 175, seg(a, 420, 700));
    }
    hero(ctx, v, [x, FLOOR + 8 - (v.win ? 80 * soft(seg(a, 0, 260)) : 0) - hop, 1.12, 1.12 * (1 - 0.2 * arc(seg(v.fail ? a : 0, 60, 300)))], v.win ? 'happy' : v.fail ? (a < 700 ? 'worried' : 'oops') : tense(v), {
      look: v.done ? [0, 0] : [0, -0.8], arms: v.fail ? [[34, -20], [34, -20]] : undefined,
    });

    s.waves.forEach((w, n) => {
      const gone = w.at > v.now ? -1 : v.now + a - w.at; // ms sau khi gối tới nơi; -1: đợt chưa tới, thua thì rút lên
      if (gone > (v.still ? 0 : 260) || (v.win && a >= END)) return;
      const k = clamp(gone / 260);
      if (w.y > -120) w.lanes.forEach((bad, i) => {
        if (bad) pillow(ctx, X[i], Math.min(w.y, 700) + 190 * k - (gone < 0 ? a : 0), (i + n) % 2 ? 0.1 : -0.1, [PINK, YELLOW, BLUE][(i + n) % 3], 1.25 - 0.9 * k);
      });
    });

    if (v.fail) {
      // Gối bục, lông vũ rơi thành đống tới mắt.
      if (a < 340) burst(ctx, x, 670, 60 + 60 * seg(a, 0, 340), PAPER);
      const eyes = FLOOR + 8 + 1.12 * CAST[v.hero].face[1];
      let n = 0;
      for (let row = 0; row < 5; row++) for (let i = 0; i <= 8 - row; i++) {
        n++;
        const half = 235 - row * 34;
        const px = x + mix(-half, half, i / (8 - row));
        const py = FLOOR + 84 - row * 40;
        if (Math.hypot((px - x) / 100, (py - 45 - eyes) / 84) < 1) continue;
        const f = seg(a, 140 + row * 90 + (n % 4) * 40, 460 + row * 90 + (n % 4) * 40);
        if (f) feather(ctx, px + 50 * Math.sin(f * 6 + n) * (1 - f), mix(py - 420, py, f), (n % 5 - 2) * 0.5 + (1 - f) * 3, 1.15);
      }
      if (buried) for (const [dx, dy, r] of [[-230, -390, 0.7], [210, -430, -0.6], [-120, -520, 1.4], [120, -330, 0.3]]) feather(ctx, x + dx * buried, FLOOR + mix(-200, dy, buried), r * (2 - buried), 0.8);
      if (a > 420) feather(ctx, x + 6, mix(200, FLOOR - 1.12 * 192, soft(seg(a, 420, 900))), 0.4, 1);
    }
  },

  faucet(ctx, s, v) {
    const { a } = v;
    const { x, y, dir } = s;
    const f = v.win ? 1 : clamp(s.turn / 540);
    ground(ctx, '#D8EBEF');
    let tiles = '';
    for (let i = 1; i < 8; i++) tiles += `M-10 ${i * 125}H1010M${i * 125} -10V1010`;
    line(ctx, tiles, '#BCD9E0', 7);

    // Ống và dòng nước nằm sau tay vặn; vặn tới đâu nước nhỏ tới đó.
    const spout = y + 215;
    cord(ctx, `M${x} -20V${spout - 70}`, METAL, 78, 11);
    line(ctx, `M${x - 20} -20V${spout - 60}`, PAPER, 10);
    const level = v.win ? mix(mix(965, 915, v.u), 975, soft(seg(a, 0, 600))) : mix(965, 915, v.u);
    if (!v.win) {
      const w = mix(76, 16, f);
      const wave = v.still ? 0 : 5 * Math.sin(v.beat * 18);
      ink(ctx, `M${x - w / 2} ${spout - 10}Q${x - w / 2 - 6 + wave} ${spout + 100} ${x - w / 2} ${level + 20}H${x + w / 2}Q${x + w / 2 + 6 + wave} ${spout + 100} ${x + w / 2} ${spout - 10}Z`, JET, 9);
      if (w > 34) line(ctx, `M${x - w / 6} ${spout + 20}V${level - 10}`, FOAM, 9);
    }
    ink(ctx, box(x - 66, spout - 42, 132, 46, 12), SLATE, 10);

    const side = x > 500 ? -1 : 1;
    const hx = side > 0 ? 885 : 115;
    const water = (top) => ink(ctx, `M-20 ${top}q42 -22 85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0t85 0V1020H-20Z`, WATER, 9);
    const hop = v.win ? 40 * arc(seg(a, 300, 620)) : 0;
    if (v.win) cheer(ctx, hx, 850 - hop, 150, seg(a, 420, 700));
    if (!v.fail) hero(ctx, v, [hx, 975 - hop, 0.95], v.win ? 'happy' : tense(v), { look: [-side * 0.8, -0.8] });
    water(level);
    if (!v.win) blob(ctx, [[x - 60, level, 22], [x - 26, level - 10, 28], [x + 20, level - 8, 30], [x + 58, level, 22]], FOAM, 7);

    // Vòng chỉ chiều: phần đã vặn thì dày và vàng, mũi tên lớn ở cuối.
    const R = 232;
    const ang = (k) => -Math.PI / 2 + dir * mix(0.32, 5.55, k);
    const ring = (k0, k1) => {
      const p = new Path2D();
      p.arc(x, y, R, ang(k0), ang(k1), dir < 0);
      return p;
    };
    const tip = (k, size, fill) => place(ctx, [x + R * Math.cos(ang(k)), y + R * Math.sin(ang(k)), size, size, ang(k) + (dir * Math.PI) / 2], () =>
      ink(ctx, 'M-22 -44L52 0L-22 44Q-6 0 -22 -44Z', fill, 10));
    if (!v.done) {
      cord(ctx, ring(0, 1), PAPER, 16, 9);
      if (f > 0) cord(ctx, ring(0, f), YELLOW, 24, 9);
      const run = v.still ? 0 : (v.beat * 0.35) % 0.3;
      for (const k of [0.08, 0.38, 0.68]) tip(k + run, 0.62, ORANGE);
      tip(1, 1.1, ORANGE);
    }
    const spin = (s.angle / 180) * Math.PI + (v.win ? dir * 0.5 * soft(seg(a, 0, 200)) : 0);
    place(ctx, [x, y, 1, 1, spin], () => {
      cord(ctx, 'M0 -120V120M-104 -60L104 60M-104 60L104 -60', RED, 24, 9);
      const rim = oval(0, 0, 132);
      cord(ctx, rim, RED, 32, 10);
      line(ctx, 'M-84 -96Q-56 -122 -20 -128', PINK, 9);
      ink(ctx, oval(0, 0, 40), YELLOW, 10);
      if (!v.done) glove(ctx, 0, -104, 0.72);
    });
    if (v.win) {
      const d = v.still ? 1 : seg(a, 250, 700);
      if (d < 1) ink(ctx, `M${x} ${mix(spout + 8, level - 30, d * d)}q22 38 0 40q-22 -2 0 -40Z`, JET, 8);
    }

    if (v.fail) {
      // Căn phòng thành bồn tắm bọt.
      const up = soft(seg(a, 0, 420));
      const top = mix(level, 800, up);
      const by = mix(1300, 880, pop(seg(a, 200, 560)));
      const mood = a < 640 ? 'worried' : 'oops';
      if (a < 420) hero(ctx, v, [mix(hx, 500, up), mix(975, 860, up) - 160 * arc(up), 1.1], 'worried', { arms: [[30, -40], [30, -40]] });
      water(top);
      if (a >= 420) hero(ctx, v, [500, by - 40, 1.5], mood, { arms: [[52, 4], [52, 4]] });
      if (a > 200) {
        place(ctx, [500, by], () => {
          for (const d of [-1, 1]) ink(ctx, oval(d * 190, 92, 34, 26), YELLOW, 10);
          ink(ctx, 'M-330 -90H330Q316 84 200 92H-200Q-316 84 -330 -90Z', PAPER, 12);
          line(ctx, 'M-270 -30Q-250 40 -190 56', HAZE, 13);
        });
        const g = pop(seg(a, 420, 760));
        if (g > 0.05) {
          const foam = [[-330, -92, 44], [-262, -118, 52], [-186, -100, 44], [-116, -112, 46], [-40, -92, 40], [36, -96, 42], [112, -110, 46], [190, -122, 54], [268, -104, 48], [334, -88, 42], [-352, -20, 32], [330, -26, 34]];
          blob(ctx, foam.map(([fx, fy, r]) => [500 + fx, by + fy, r * g]), PAPER, 9);
          for (const [fx, fy] of foam) line(ctx, `M${500 + fx - 18} ${by + fy - 6}q4 -16 18 -18`, HAZE, 7);
          // Mũ bọt.
          const head = by - 40 - 1.5 * 200;
          blob(ctx, [[-46, 6, 30], [0, -10, 40], [46, 4, 32], [10, -48, 28]].map(([fx, fy, r]) => [500 + fx, head + fy, r * g]), PAPER, 9);
          duckling(ctx, 712, by - 128, -1, 0.72 * g, null);
        }
        for (const [bx, dy, r] of [[150, 480, 30], [250, 610, 20], [820, 560, 34], [740, 690, 18], [900, 420, 22]]) {
          const k = soft(seg(a, 420, 1150));
          if (k < 0.02) continue;
          ink(ctx, oval(bx + 24 * Math.sin(k * 6), by - 130 - (dy - 130) * k, r * pop(seg(a, 420, 640))), 'rgba(255, 255, 255, .55)', 7);
        }
      }
    }
  },

  maze(ctx, s, v) {
    const { a } = v;
    const pts = s.line;
    const end = pts[pts.length - 1];
    const lane = polyline(pts.flat());
    ground(ctx, '#3E8C6C');
    for (let i = 0; i < 60; i++) {
      const [x, y] = [30 + (i % 8) * 134 + (Math.floor(i / 8) % 2) * 60, 40 + Math.floor(i / 8) * 132];
      line(ctx, `M${x - 22} ${y}q22 -26 44 0`, STRIPE, 9);
    }
    // Lối đi rộng đúng bằng vùng được kéo (nửa bề rộng 85).
    line(ctx, lane, INK, 192);
    line(ctx, lane, CREAM, 170);

    // Ao ở cuối đường.
    const wave = v.still ? 0 : 4 * Math.sin(v.beat * 3);
    ink(ctx, oval(...end, 98 + wave, 78 + wave), WATER, 11);
    line(ctx, `M${end[0] - 58} ${end[1] + 24}q16 -14 32 0t32 0M${end[0] + 8} ${end[1] - 36}q14 -12 28 0`, FOAM, 8);
    const reed = end[0] > 500 ? 1 : -1;
    for (const [d, t] of [[72, 120], [98, 88]]) {
      const rx = end[0] + reed * d;
      line(ctx, `M${rx} ${end[1] + 26}V${end[1] + 26 - t}`, INK, 13);
      line(ctx, `M${rx} ${end[1] + 26}V${end[1] + 26 - t}`, GREEN, 5);
      ink(ctx, box(rx - 11, end[1] - t, 22, 48, 11), BROWN, 6);
    }

    const [dx, dy] = s.duck;
    const step = Math.min(s.step, pts.length - 2);
    // Qua mốc sớm hơn góc một chút, nên vịt có thể còn ở đoạn trước góc.
    const axis = step && pts[step][0] === pts[step - 1][0] ? 1 : 0;
    const before = step > 0 && Math.abs(s.duck[axis] - pts[step][axis]) > 1;
    const goal = pts[before ? step : step + 1];
    const toward = Math.abs(goal[0] - dx) > 8 ? Math.sign(goal[0] - dx) : end[0] >= dx ? 1 : -1;
    const h = CAST[v.hero];
    const K = 0.62;
    // Nhân vật giữ dây ở đầu đường, lùi ra sau vịt một chút.
    const back = [Math.sign(pts[0][0] - pts[1][0]), Math.sign(pts[0][1] - pts[1][1])];
    const home = [clamp(pts[0][0] + back[0] * 140, 60, 940), clamp(pts[0][1] + back[1] * 140 + 50, 150, 985)];
    const leash = (from) => cord(ctx, polyline([...from, ...pts.slice(0, before ? step : step + 1).flat(), dx, dy]), RED, 7, 5);

    if (!v.done) {
      // Mũi tên dọc phần đường còn lại.
      const left = [[dx, dy], ...pts.slice(before ? step : step + 1)];
      for (let i = 0; i + 1 < left.length; i++) {
        const [[x0, y0], [x1, y1]] = [left[i], left[i + 1]];
        const len = Math.hypot(x1 - x0, y1 - y0);
        const rot = Math.atan2(y1 - y0, x1 - x0);
        const stop = i + 2 === left.length ? len - 110 : len - 40;
        for (let d = i ? 70 : 105; d <= stop; d += 82) place(ctx, [mix(x0, x1, d / len), mix(y0, y1, d / len), 1, 1, rot], () =>
          cord(ctx, 'M-12 -22L12 0L-12 22', i ? PAPER : YELLOW, 10, 7));
      }
      const hand = [home[0] + K * (h.arm[0] + 24), home[1] + K * (h.arm[1] + 30)];
      leash(hand);
      hero(ctx, v, [...home, K], tense(v), { look: [clamp((dx - home[0]) / 200, -1, 1), clamp((dy - home[1]) / 200, -1, 1)] });
      duckling(ctx, dx, dy + 44, toward, 0.86, v.still ? 0 : v.beat * 9);
      return;
    }
    if (v.win) {
      const f = soft(seg(a, 0, 360));
      const swim = [mix(dx, end[0], f), mix(dy, end[1], f) + 34 - 60 * arc(f)];
      duckling(ctx, ...swim, toward, 0.86, null);
      if (f === 1) {
        ink(ctx, `M${end[0] - 62} ${end[1] + 22}q20 16 40 2t40 0t42 -2Q${end[0] + 50} ${end[1] + 48} ${end[0]} ${end[1] + 48}Q${end[0] - 50} ${end[1] + 48} ${end[0] - 62} ${end[1] + 22}Z`, WATER, 7);
        cheer(ctx, end[0], end[1] - 50, 100, seg(a, 360, 640));
      }
      // Nhân vật chạy theo lối đi tới đứng cạnh ao.
      const g = seg(a, 120, 900) * 3.5;
      const i = Math.min(3, Math.floor(g));
      const [p0, p1] = [pts[i], pts[i + 1]];
      hero(ctx, v, [mix(p0[0], p1[0], g - i), mix(p0[1], p1[1], g - i) + 50, K], 'happy', a < 900 ? { walk: g * 7 } : {});
      return;
    }
    // Vịt thành người dắt: vừa đi vừa kéo nhân vật bằng dây buộc bụng.
    const f = soft(seg(a, 60, 420));
    const go = seg(a, 420, 1150);
    const size = mix(0.86, 2.1, f);
    const px = mix(mix(dx, 330, f), 690, go);
    const py = mix(dy + 44, 760, f);
    const hx = mix(mix(home[0], 150, f), 330, go);
    const hy = mix(home[1], 770, f) - 60 * arc(f);
    const waist = [hx, hy - 1.35 * 60];
    if (f === 1) ink(ctx, oval((px + hx) / 2, 772, 330, 30), 'rgba(0, 0, 0, .18)', 0);
    hero(ctx, v, [hx, hy, mix(K, 1.35, f), mix(K, 1.35, f), 0.14 * f], a < 640 ? 'worried' : 'oops', { arms: [[34, -6], [34, -6]], walk: go < 1 ? go * 20 : 0.6 });
    if (f > 0.5) cord(ctx, `M${waist[0] - 62} ${waist[1] - 8}q62 26 124 4Q${mix(waist[0], px, 0.7)} ${waist[1] + 34} ${px - 70} ${py - 62 * 2.1 + 10}`, RED, 10, 7);
    duckling(ctx, px, py, 1, size, go < 1 ? go * 22 : 0.8);
  },
};

export const SCENES = Object.fromEntries(Object.entries(drawn).map(([id, draw]) => [id, scene(draw)]));
