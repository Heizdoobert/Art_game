// Phòng ghép tranh: vòng vẽ và reveal. Sảnh, đếm ngược, rematch nằm ở party.js. Không có socket hay HTTP.
//
// deps: như party.js, thêm { prompts, random, randomBytes }.
// Tạo phòng:  ghép ngẫu nhiên { players: [{id, since}] }, một mình { players: [{id}], half } với half từ
//   store.chooseHalf, phòng riêng { players: [{id}], code }.
import { DRAW_MS, LATE_MS, OFFLINE_DONE_WAIT_MS } from '../shared/config.js';
import { cleanOps, setOp } from '../shared/ops.js';
import { createParty, shuffle } from './party.js';

export function createRoom(deps, { players, code, half: savedHalf = null }) {
  const { store, prompts, now, random, randomBytes } = deps;
  const half = savedHalf && { ...savedHalf };
  const usedPrompts = new Set();
  let doneTimer; // đợi người mất kết nối khi xét `done`
  let startsAt, endsAt;
  let roundId = null;
  let layout, prompt;
  let seats = []; // theo seat: { player, ops, done, final, kind }; player null là nửa đã lưu
  let saved = false;

  const party = createParty(deps, { players, code }, {
    mode: 'puzzle', max: 4, last: 'reveal', start: startRound, resend, changed, act,
    closed: () => deps.clearTimeout(doneTimer),
  });
  const { all, tell, tellAll, arm, tryStore } = party;

  // --- Vòng vẽ ---

  function pickPrompt() {
    if (half) return prompts.find((x) => x.id === half.promptId);
    const fit = prompts.filter((x) => x.layouts.includes(layout));
    const fresh = fit.filter((x) => !usedPrompts.has(x.id));
    const from = fresh.length ? fresh : fit;
    return from[Math.floor(random() * from.length)];
  }

  function pickSeats(here) {
    if (half) return half.side === 0 ? [null, here[0]] : [here[0], null];
    const order = shuffle(here, random);
    // Rematch: không ai giữ nguyên seat cũ. Seat cũ không trùng nhau nên đổi với người kế bên là đủ.
    order.forEach((_, i) => {
      const j = (i + 1) % order.length;
      if (order[i].seat === i) [order[i], order[j]] = [order[j], order[i]];
    });
    return order;
  }

  function startRound(here) {
    layout = half ? 2 : here.length;
    prompt = pickPrompt();
    usedPrompts.add(prompt.id);
    seats = pickSeats(here).map((player) => ({ player, ops: player ? [] : half.ops, done: false, final: false }));
    seats.forEach((s, i) => { if (s.player) s.player.seat = i; });
    roundId = randomBytes(16).toString('base64url');
    saved = false;
    startsAt = now();
    endsAt = startsAt + DRAW_MS;
    party.state = 'drawing';
    arm(closeDrawing, DRAW_MS);
    all().forEach((p) => tell(p, roundMessage(p)));
    tellAll(peers());
  }

  const promptText = () => ({ vi: prompt.vi, en: prompt.en });
  const roundMessage = (p) => ({
    t: 'round', round: roundId, layout, seat: p.seat, prompt: promptText(), startsAt, endsAt,
    partner: half ? half.partner : 'live',
  });

  const status = ({ player, done }) =>
    player.left ? 'left' : !player.online ? 'offline' : done ? 'done' : 'drawing';
  const peers = () => ({
    t: 'peers',
    seats: seats.flatMap((s, seat) => (s.player ? [{ seat, status: status(s) }] : [])),
  });

  // Mảnh của những người chưa chủ động rời.
  const active = () => seats.filter((s) => s.player && !s.player.left);

  // Reveal sớm khi mọi người đang kết nối đều xong; người mất kết nối được đợi có hạn.
  function checkDone() {
    deps.clearTimeout(doneTimer);
    if (party.state !== 'drawing' || !active().some((s) => s.done)) return;
    const pending = active().filter((s) => !s.done).map((s) => s.player);
    if (pending.some((p) => p.online)) return;
    const wait = Math.max(0, ...pending.map((p) => p.offlineAt + OFFLINE_DONE_WAIT_MS - now()));
    if (wait) doneTimer = deps.setTimeout(checkDone, wait);
    else reveal();
  }

  function closeDrawing() {
    party.state = 'closing';
    arm(reveal, endsAt + LATE_MS + 1 - now()); // +1: nét đến đúng mốc vẫn được nhận
    checkFinal();
  }

  function checkFinal() {
    if (party.state === 'closing' && active().every((s) => s.final)) reveal();
  }

  function draw(p, m) {
    if ((party.state !== 'drawing' && party.state !== 'closing') || now() > endsAt + LATE_MS) return;
    const s = seats[p.seat];
    if (m.t === 'draw.final') {
      s.final = true;
      return checkFinal();
    }
    s.final = false;
    if (m.t === 'draw.sync') s.ops = cleanOps(m.ops, layout);
    else if (m.t === 'draw.trim' && m.n <= s.ops.length) s.ops.length = m.n;
    else if (m.t === 'draw.trim' || !setOp(s.ops, m.i, m.op, layout)) tell(p, { t: 'error', code: 'bad_op' });
  }

  // --- Reveal ---

  function reveal() {
    deps.clearTimeout(doneTimer);
    party.rest();
    // Chốt nhãn ngay lúc này: rời khi đang xem reveal không đổi mảnh thành 'left'.
    seats.forEach((s) => { if (s.player) s.kind = s.player.left ? 'left' : 'live'; });
    saved = tryStore(() => {
      store.savePicture({
        id: roundId,
        layout,
        promptId: prompt.id,
        pieces: seats.map(({ player, kind, ops }) => (player
          ? { playerId: player.id, kind, ops }
          : { savedHalfId: half.savedHalfId, ops })),
      }, now());
      return true;
    }, false);
    if (saved) seats = []; // từ đây đọc từ store, nên nét đã gỡ không còn bản nào trong RAM
    all().forEach(tellReveal);
  }

  // Lưu hỏng thì vẫn cho xem từ RAM, chỉ là không có link và không lưu được nửa.
  const unsavedPicture = (p) => ({
    round: roundId,
    layout,
    seat: p.seat,
    half: 'none',
    pieces: seats.map(({ player, kind, ops }, seat) => ({ seat, kind: player ? kind : half.kind, ops })),
  });

  function tellReveal(p) {
    if (!p.online) return;
    // includeHidden: người trong phòng đã thấy tranh, bị báo cáo thì chỉ ẩn với bên ngoài.
    const pic = saved ? tryStore(() => store.getPicture(roundId, p.id, { includeHidden: true }), null) : unsavedPicture(p);
    if (!pic) return party.drop(p, 'expired');
    const { promptId, ...rest } = pic;
    tell(p, { t: 'reveal', ...rest, prompt: promptText() });
  }

  // --- Vào, ra, message ---

  function changed() {
    if (party.state !== 'drawing' && party.state !== 'closing') return;
    tellAll(peers());
    checkDone();
    checkFinal();
  }

  function resend(p) {
    if (party.state === 'reveal') return tellReveal(p);
    tell(p, { ...roundMessage(p), ops: seats[p.seat].ops });
    tell(p, peers());
  }

  function act(p, m) {
    if (m.round !== roundId) return;
    if (/^(guess|escape)\./.test(m.t)) return false;
    if (m.t === 'rematch') {
      if (half) return false;
      party.vote(p);
    } else if (m.t === 'done') {
      if (party.state !== 'drawing' || seats[p.seat].done === m.value) return;
      seats[p.seat].done = m.value;
      tellAll(peers());
      checkDone();
    } else draw(p, m);
  }

  if (half) {
    half.partner = half.kind; // giữ nhãn lúc vẽ kể cả khi nửa bị gỡ giữa vòng
    startRound(all());
  } else party.open();

  return Object.assign(party.room, {
    // Kết quả của store.removePiece; gọi cho mọi phòng, phòng không liên quan tự bỏ qua.
    pieceRemoved({ pictureIds, savedHalfId }) {
      const usesHalf = half !== null && half.savedHalfId === savedHalfId;
      if (usesHalf) {
        Object.assign(half, { kind: 'removed', ops: [] });
        seats.forEach((s) => { if (!s.player) s.ops = []; });
      }
      if (party.state === 'reveal' && (usesHalf || pictureIds.includes(roundId))) all().forEach(tellReveal);
    },
  });
}
