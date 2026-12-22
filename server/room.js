// Một phòng: sảnh riêng, đếm ngược, vòng vẽ, reveal, rematch. Không có socket hay HTTP.
//
// deps: { store, prompts, now, setTimeout, clearTimeout, random, randomBytes, và:
//   send(id, msg)      gửi tới socket hiện tại của người chơi
//   onExit(id, since)  người này không còn thuộc phòng; có `since` thì đưa lại vào hàng đợi với mốc chờ đó
//   onClose()          phòng đã hết người và không còn timer; luôn đến sau onExit cuối cùng
//   onError(err) }     lỗi store; phòng vẫn chạy tiếp
// Tạo phòng:  ghép ngẫu nhiên { players: [{id, since}] }, một mình { players: [{id}], half } với half từ
//   store.chooseHalf, phòng riêng { players: [{id}], code }. Người chơi ban đầu coi như đang kết nối.
import {
  COUNTDOWN_MS, DRAW_MS, LATE_MS, LOBBY_TTL_MS, OFFLINE_DONE_WAIT_MS, REMATCH_MS, REVEAL_KEEP_MS,
} from '../shared/config.js';
import { cleanOps, setOp } from '../shared/ops.js';

const MAX_PLAYERS = 4;

export function createRoom(deps, { players, code = null, half: savedHalf = null }) {
  const { store, prompts, now, send, onExit, onClose, onError, random, randomBytes } = deps;
  // Người còn thuộc phòng, theo thứ tự vào: id -> { id, since, online, offlineAt, left, seat, voted }
  const members = new Map();
  const half = savedHalf && { ...savedHalf };
  const usedPrompts = new Set();
  let state;
  let timer; // mốc kế tiếp của trạng thái hiện tại
  let doneTimer; // đợi người mất kết nối khi xét `done`
  let expiresAt; // sảnh riêng
  let startsAt, endsAt;
  let roundId = null; // khác null: phòng đã chơi ít nhất một vòng
  let layout, prompt;
  let seats = []; // theo seat: { player, ops, done, final, kind }; player null là nửa đã lưu
  let saved = false;
  let revealUntil;
  let voteDeadline = null;

  const all = () => [...members.values()];
  const online = () => all().filter((p) => p.online);
  const tell = (p, msg) => { if (p.online) send(p.id, msg); };
  const tellAll = (msg) => all().forEach((p) => tell(p, msg));
  const arm = (fn, ms) => {
    deps.clearTimeout(timer);
    timer = deps.setTimeout(fn, Math.max(0, ms));
  };
  const tryStore = (fn, fallback) => {
    try { return fn(); } catch (e) { onError(e); return fallback; }
  };
  // Không hỏi được store thì coi như có chặn.
  const isBlocked = (a, b) => tryStore(() => store.isBlocked(a, b), true);

  const add = ({ id, since }) => members.set(id, { id, since, online: true, left: false, voted: false });

  // Đưa một người ra khỏi phòng. Có `since` thì họ về hàng đợi, không phải về trang đầu.
  function drop(p, reason, since) {
    members.delete(p.id);
    p.left = true;
    if (since === undefined) tell(p, { t: 'idle', reason });
    onExit(p.id, since);
    if (members.size) return;
    deps.clearTimeout(timer);
    deps.clearTimeout(doneTimer);
    state = 'closed';
    onClose();
  }
  const expire = () => all().forEach((p) => drop(p, 'expired'));

  // --- Sảnh riêng ---

  // Chủ phòng là người vào sớm nhất đang kết nối.
  const host = () => online()[0];
  const tellLobby = (p) =>
    tell(p, { t: 'lobby', code, count: online().length, isHost: p === host(), expiresAt });

  function openLobby() {
    state = 'lobby';
    arm(expire, expiresAt - now());
    all().forEach(tellLobby);
  }

  function lobbyChanged() {
    all().forEach(tellLobby);
    if (online().length === MAX_PLAYERS) countdown();
  }

  // --- Đếm ngược và chốt danh sách ---

  const matched = () => ({ t: 'matched', count: members.size, startsAt });

  function countdown() {
    state = 'starting';
    startsAt = now() + COUNTDOWN_MS;
    arm(lock, COUNTDOWN_MS);
    tellAll(matched());
  }

  function lock() {
    const here = online();
    if (here.length < 2 && code && !roundId) return openLobby();
    all().filter((p) => !p.online).forEach((p) => drop(p));
    if (here.length >= 2) return startRound(here);
    for (const p of here) {
      if (roundId) drop(p, 'rematch_failed');
      else drop(p, null, p.since);
    }
  }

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
    const order = [...here];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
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
    seats.forEach((s, i) => { if (s.player) Object.assign(s.player, { seat: i, voted: false }); });
    roundId = randomBytes(16).toString('base64url');
    saved = false;
    startsAt = now();
    endsAt = startsAt + DRAW_MS;
    state = 'drawing';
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
    if (state !== 'drawing' || !active().some((s) => s.done)) return;
    const pending = active().filter((s) => !s.done).map((s) => s.player);
    if (pending.some((p) => p.online)) return;
    const wait = Math.max(0, ...pending.map((p) => p.offlineAt + OFFLINE_DONE_WAIT_MS - now()));
    if (wait) doneTimer = deps.setTimeout(checkDone, wait);
    else reveal();
  }

  function closeDrawing() {
    state = 'closing';
    arm(reveal, endsAt + LATE_MS + 1 - now()); // +1: nét đến đúng mốc vẫn được nhận
    checkFinal();
  }

  function checkFinal() {
    if (state === 'closing' && active().every((s) => s.final)) reveal();
  }

  function draw(p, m) {
    if ((state !== 'drawing' && state !== 'closing') || now() > endsAt + LATE_MS) return;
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
    state = 'reveal';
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
    revealUntil = now() + REVEAL_KEEP_MS;
    arm(expire, REVEAL_KEEP_MS);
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
    if (!pic) return drop(p, 'expired');
    const { promptId, ...rest } = pic;
    tell(p, { t: 'reveal', ...rest, prompt: promptText() });
  }

  // --- Rematch ---

  const votes = () => all().filter((p) => p.voted);
  const rematchMessage = () => ({ t: 'rematch', votes: votes().length, of: members.size, deadline: voteDeadline });

  function vote(p) {
    if (p.voted) return;
    p.voted = true;
    if (voteDeadline === null) {
      voteDeadline = now() + REMATCH_MS;
      arm(settleVote, REMATCH_MS); // thay timer hết hạn reveal, endVote đặt lại
    }
    voteChanged();
  }

  function voteChanged() {
    if (voteDeadline === null) return;
    if (votes().length === members.size) return settleVote();
    tellAll(rematchMessage());
    if (!votes().length) endVote();
  }

  function endVote() {
    voteDeadline = null;
    arm(expire, revealUntil - now());
  }

  function settleVote() {
    // Có thể vừa chặn nhau trong lúc xem reveal: ai dính chặn với người vào trước thì không chơi tiếp.
    const group = [];
    for (const p of votes()) if (!group.some((q) => isBlocked(p.id, q.id))) group.push(p);
    if (group.length < 2) {
      votes().forEach((p) => drop(p, 'rematch_failed'));
      if (!members.size) return;
      tellAll(rematchMessage());
      return endVote();
    }
    voteDeadline = null;
    all().filter((p) => !group.includes(p)).forEach((p) => drop(p, p.voted ? 'rematch_failed' : 'rematch_missed'));
    countdown();
  }

  // --- Vào, ra ---

  function leave(p) {
    drop(p, 'cancelled');
    if (state === 'lobby') lobbyChanged();
    else if (state === 'starting') {
      if (members.size < 2) lock();
      else tellAll(matched());
    } else if (state === 'drawing' || state === 'closing') {
      tellAll(peers());
      checkDone();
      checkFinal();
    } else if (state === 'reveal') voteChanged();
  }

  // Gửi lại toàn bộ trạng thái cho một người.
  function resend(p) {
    if (state === 'lobby') tellLobby(p);
    else if (state === 'starting') tell(p, matched());
    else if (state === 'reveal') {
      tellReveal(p);
      if (voteDeadline !== null) tell(p, rematchMessage());
    } else {
      tell(p, { ...roundMessage(p), ops: seats[p.seat].ops });
      tell(p, peers());
    }
  }

  function connection(id, isOnline) {
    const p = members.get(id);
    if (!p) return;
    const changed = p.online !== isOnline;
    p.online = isOnline;
    if (!isOnline && changed) p.offlineAt = now();
    if (isOnline) resend(p);
    if (!changed) return;
    if (state === 'lobby') lobbyChanged();
    else if (state === 'drawing' || state === 'closing') {
      tellAll(peers());
      checkDone();
    }
  }

  players.forEach(add);
  if (half) {
    half.partner = half.kind; // giữ nhãn lúc vẽ kể cả khi nửa bị gỡ giữa vòng
    startRound(all());
  } else if (code) {
    expiresAt = now() + LOBBY_TTL_MS;
    openLobby();
  } else countdown();

  return {
    // Một giá trị trong STATES cho `welcome`; 'closed' khi phòng đã hết.
    get state() { return state; },

    // Socket (mới) của một thành viên đã sẵn sàng: gửi lại trạng thái. Gọi sau khi gửi `welcome`.
    attach: (id) => connection(id, true),
    // Socket HIỆN TẠI của thành viên đã đóng. Không gọi cho socket đã bị tab mới thay.
    detach: (id) => connection(id, false),

    // Vào phòng riêng bằng mã. false: trả room_unavailable, không nói lý do.
    join(id) {
      if (members.has(id)) {
        connection(id, true);
        return true;
      }
      if (state !== 'lobby' || all().some((p) => isBlocked(id, p.id))) return false;
      if (members.size === MAX_PLAYERS) { // nhường chỗ của người đang mất kết nối
        const gone = all().find((p) => !p.online);
        if (!gone) return false;
        drop(gone);
      }
      add({ id });
      lobbyChanged();
      return true;
    },

    // m đã qua parseClient. Sai round hoặc quá muộn thì bỏ, không báo lỗi.
    message(id, m) {
      const p = members.get(id);
      if (!p) return;
      const wrongState = () => tell(p, { t: 'error', code: 'wrong_state' });
      if (m.t === 'room.leave' || m.t === 'queue.leave') return leave(p);
      if (m.t === 'room.start') {
        if (state === 'lobby' && p === host() && online().length >= 2) countdown();
        else wrongState();
        return;
      }
      if (m.round === undefined) return wrongState();
      if (m.round !== roundId) return;
      if (m.t === 'rematch') {
        if (half) wrongState();
        else if (state === 'reveal') vote(p);
      } else if (m.t === 'done') {
        if (state !== 'drawing' || seats[p.seat].done === m.value) return;
        seats[p.seat].done = m.value;
        tellAll(peers());
        checkDone();
      } else draw(p, m);
    },

    // Kết quả của store.removePiece; gọi cho mọi phòng, phòng không liên quan tự bỏ qua.
    pieceRemoved({ pictureIds, savedHalfId }) {
      const usesHalf = half !== null && half.savedHalfId === savedHalfId;
      if (usesHalf) {
        Object.assign(half, { kind: 'removed', ops: [] });
        seats.forEach((s) => { if (!s.player) s.ops = []; });
      }
      if (state === 'reveal' && (usesHalf || pictureIds.includes(roundId))) all().forEach(tellReveal);
    },
  };
}
