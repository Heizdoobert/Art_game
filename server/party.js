// Phần chung của các chế độ: thành viên, sảnh riêng, đếm ngược, màn cuối và bỏ phiếu chơi lại.
// Chạy được cả trong trình duyệt (bản GitHub Pages dùng qua room.js).
//
// deps: { store, now, setTimeout, clearTimeout, và:
//   send(id, msg)      gửi tới socket hiện tại của người chơi
//   onExit(id, since)  người này không còn thuộc phòng; có `since` thì đưa lại vào hàng đợi với mốc chờ đó
//   onClose()          phòng đã hết người và không còn timer; luôn đến sau onExit cuối cùng
//   onError(err) }     lỗi store; phòng vẫn chạy tiếp
// options: { players: [{id, since, name}], code }; `name` chỉ có ở phòng riêng. Người chơi ban đầu coi như đang kết nối.
// game: { mode, max, last: tên trạng thái cuối (nơi bỏ phiếu), và:
//   start(here)        đếm ngược xong, còn ít nhất 2 người
//   resend(p)          gửi lại toàn bộ trạng thái đang chơi
//   changed(p)         p rời hoặc đổi kết nối khi đang chơi hay ở màn cuối
//   act(p, m)          message có `round`; trả false thì báo wrong_state
//   closed()           phòng hết người: dọn timer riêng
//   names              true: gửi biệt danh trong `lobby`
//   admit?(id) }       có thì phòng riêng nhận người đến khi đóng: trả người chơi (cũ hoặc mới) để vào giữa trận, hoặc null
import { COUNTDOWN_MS, LOBBY_TTL_MS, REMATCH_MS, REVEAL_KEEP_MS } from '../shared/config.js';

export function createParty(deps, { players, code = null }, game) {
  const { store, now, send, onExit, onClose, onError } = deps;
  // Người còn thuộc phòng, theo thứ tự vào: id -> { id, since, online, offlineAt, left, voted, name, và phần riêng của chế độ }
  const members = new Map();
  let state;
  let timer; // mốc kế tiếp của trạng thái hiện tại
  let expiresAt; // sảnh riêng
  let startsAt;
  let played = false; // đã chơi ít nhất một vòng
  let keepUntil;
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
  const inGame = () => !['lobby', 'starting', 'closed'].includes(state);

  const add = ({ id, since, name }) => members.set(id, { id, since, name, online: true, left: false, voted: false });

  // Đưa một người ra khỏi phòng. Có `since` thì họ về hàng đợi, không phải về trang đầu.
  function drop(p, reason, since) {
    members.delete(p.id);
    p.left = true;
    if (since === undefined) tell(p, { t: 'idle', reason });
    p.online = false;
    p.offlineAt = now();
    onExit(p.id, since);
    if (members.size) return;
    deps.clearTimeout(timer);
    game.closed();
    state = 'closed';
    onClose();
  }
  const expire = () => all().forEach((p) => drop(p, 'expired'));

  // --- Sảnh riêng ---

  // Chủ phòng là người vào sớm nhất đang kết nối.
  const host = () => online()[0];
  const tellLobby = (p) => {
    const on = online();
    const h = on[0];
    tell(p, {
      t: 'lobby', mode: game.mode, code, count: on.length, isHost: p === h, expiresAt,
      ...(game.names && { names: on.map((q) => q.name ?? null) }),
    });
  };

  function openLobby() {
    state = 'lobby';
    arm(expire, expiresAt - now());
    all().forEach(tellLobby);
  }

  function lobbyChanged() {
    all().forEach(tellLobby);
    if (online().length === game.max) countdown();
  }

  // --- Đếm ngược và chốt danh sách ---

  const matched = () => ({ t: 'matched', mode: game.mode, count: members.size, startsAt });

  function countdown() {
    state = 'starting';
    startsAt = now() + COUNTDOWN_MS;
    arm(lock, COUNTDOWN_MS);
    tellAll(matched());
  }

  function lock() {
    const here = online();
    if (here.length < 2 && code && !played) return openLobby();
    all().filter((p) => !p.online).forEach((p) => drop(p));
    if (here.length >= 2) return start(here);
    for (const p of here) {
      if (played) drop(p, 'rematch_failed');
      else drop(p, null, p.since);
    }
  }

  function start(here) {
    played = true;
    here.forEach((p) => { p.voted = false; });
    game.start(here);
  }

  // --- Màn cuối và chơi lại ---

  function rest() {
    state = game.last;
    keepUntil = now() + REVEAL_KEEP_MS;
    arm(expire, REVEAL_KEEP_MS);
  }

  const votes = () => all().filter((p) => p.voted);
  const rematchMessage = () => ({ t: 'rematch', votes: votes().length, of: members.size, deadline: voteDeadline });

  function vote(p) {
    if (state !== game.last || p.voted) return;
    p.voted = true;
    if (voteDeadline === null) {
      voteDeadline = now() + REMATCH_MS;
      arm(settleVote, REMATCH_MS); // thay timer hết hạn của màn cuối, endVote đặt lại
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
    arm(expire, keepUntil - now());
  }

  function settleVote() {
    // Có thể vừa chặn nhau ở màn cuối: ai dính chặn với người vào trước thì không chơi tiếp.
    const group = [];
    const take = (p) => { if (!group.some((q) => q === p || isBlocked(p.id, q.id))) group.push(p); };
    votes().forEach(take);
    if (group.length < 2) { // không đủ phiếu: chỉ xóa phiếu
      all().forEach((p) => { p.voted = false; });
      return voteChanged();
    }
    if (code) online().forEach(take);
    voteDeadline = null;
    all().filter((p) => !group.includes(p)).forEach((p) => drop(p, p.voted ? 'rematch_failed' : 'rematch_missed'));
    countdown();
  }

  // Chặn người ở ghế `seat` của một trận. Cả hai phải ngồi cùng trận đó; người kia có thể đã rời.
  function block(p, group, seat) {
    const other = group[seat];
    if (!other || other.id === p.id || !group.some((q) => q.id === p.id)) return false;
    return tryStore(() => { store.blockPlayer(p.id, other.id); return true; }, false);
  }

  // --- Vào, ra ---

  function leave(p) {
    drop(p, 'cancelled');
    if (state === 'lobby') lobbyChanged();
    else if (state === 'starting') {
      if (members.size < 2) lock();
      else tellAll(matched());
    } else if (inGame()) {
      game.changed(p);
      if (state === game.last) voteChanged();
    }
  }

  // Gửi lại toàn bộ trạng thái cho một người.
  function resend(p) {
    if (state === 'lobby') return tellLobby(p);
    if (state === 'starting') return tell(p, matched());
    game.resend(p);
    if (voteDeadline !== null) tell(p, rematchMessage());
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
    else if (inGame()) game.changed(p);
  }

  players.forEach(add);

  return {
    get state() { return state; },
    set state(v) { state = v; },
    members, all, tell, tellAll, arm, tryStore, drop, rest, vote, block,

    // Gọi một lần, sau khi chế độ đã sẵn sàng.
    open() {
      if (!code) return countdown();
      expiresAt = now() + LOBBY_TTL_MS;
      openLobby();
    },

    // Những gì hub gọi. Chế độ ghi đè `state` nếu tên gửi trong `welcome` khác tên bên trong.
    room: {
      // Một giá trị trong STATES cho `welcome`; 'closed' khi phòng đã hết.
      get state() { return state; },
      // Đang ở màn cuối: sang chỗ khác được mà không cần bấm rời.
      get finished() { return state === game.last; },

      // Socket (mới) của một thành viên đã sẵn sàng: gửi lại trạng thái. Gọi sau khi gửi `welcome`.
      attach: (id) => connection(id, true),
      // Socket HIỆN TẠI của thành viên đã đóng. Không gọi cho socket đã bị tab mới thay.
      detach: (id) => connection(id, false),

      // Vào phòng riêng bằng mã. false: trả room_unavailable, không nói lý do.
      join(id, name) {
        const p = members.get(id);
        if (p) {
          const renamed = game.names && name && name !== p.name;
          if (renamed) p.name = name;
          connection(id, true);
          if (renamed && state === 'lobby') all().forEach(tellLobby);
          else if (renamed && inGame()) game.changed(p);
          return true;
        }
        const open = state === 'lobby' || (code && game.admit && state !== 'closed');
        if (!open || all().some((q) => isBlocked(id, q.id))) return false;
        if (inGame()) {
          const q = game.admit(id);
          if (!q) return false;
          members.set(id, Object.assign(q, { name: name ?? q.name, online: false, left: false, voted: false }));
          connection(id, true);
          if (state === game.last) voteChanged();
          return true;
        }
        if (members.size === game.max) { // nhường chỗ của người đang mất kết nối
          const gone = all().find((q) => !q.online);
          if (!gone) return false;
          drop(gone);
        }
        add({ id, name });
        if (state === 'lobby') lobbyChanged();
        else tellAll(matched());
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
        } else if (m.round === undefined || game.act(p, m) === false) wrongState();
      },
    },
  };
}

// Fisher-Yates, trả mảng mới.
export function shuffle(list, random) {
  const order = [...list];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
