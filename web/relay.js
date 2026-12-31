// Chế độ Relay Rush: 2-4 người vẽ luân phiên 4 vòng, 30s/ lượt.
// Màn vẽ dùng lại màn vẽ chung (screen-draw), kết quả dùng màn xếp hạng giống guess.
import { RELAY_TURN_MS, RELAY_ROUNDS, RELAY_LAYOUT } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { say, t } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const secondsLeft = (at) => Math.max(0, Math.ceil((at - net.now()) / 1000));

export function createRelay({ net, people, show, screen, notify, announce, clearNotice, mountPad, lockPad, goHome, askLeave, leaveServer, copyInvite, findNext }) {
  const { chat, person, item, fill } = people;
  let state = null; // `relay.state` mới nhất
  let votes = null;
  let voted = false;
  let canRematch = true;
  let closed = false;
  let padRound = null;
  let ownStatus = 'waiting';

  const me = () => state.players.find((p) => p.seat === state.seat);
  const drawer = () => state.players.find((p) => p.seat === state.current);
  const myTurn = () => state && state.current === state.seat && state.phase === 'draw';

  // --- Gửi lại trạng thái cho các màn ---
  function tellState(p) {
    // Không dùng; server broadcast
  }

  function broadcastState() {
    // Không dùng; server broadcast
  }

  function playerList() {
    return state?.players || [];
  }

  // --- Màn hình ---
  function enterDraw() {
    show('draw');
    const root = $('.screen-draw');
    Object.assign(root.dataset, { game: 'relay', layout: RELAY_LAYOUT, seat: state.seat, phase: 'drawing' });
    const cv = $('.screen-draw .cv');
    const rect = LAYOUTS[RELAY_LAYOUT].pieces[0];
    Object.assign(cv.dataset, { layout: RELAY_LAYOUT, seat: state.seat, join: '' });
    cv.style.setProperty('--ratio', 1);
    // Ẩn sơ đồ mảnh (map-box), hiển thị chỉ timer và trạng thái lượt
    $('#draw-tag').hidden = true;
    mountPad(state.round, RELAY_LAYOUT, state.ops);
    renderPhase();
  }

  function leaveDraw() {
    destroyPad();
  }

  function destroyPad() {
    pad?.destroy();
    pad = null;
    padRound = null;
  }

  // --- Phases ---
  function renderPhase() {
    if (!state) return;
    const isDrawer = myTurn();
    const root = $('.screen-draw');
    const phase = state.phase;
    Object.assign(root.dataset, { phase: phase === 'draw' ? 'drawing' : phase });
    // Nút "Vẽ xong" chỉ hiện cho người đang vẽ
    const doneBtn = $('#done');
    doneBtn.hidden = !isDrawer;
    doneBtn.disabled = false;
    doneBtn.setAttribute('aria-pressed', 'false');
    if (isDrawer) say(doneBtn, 'done'); else say(doneBtn, 'waiting');
    // Chỉ người vẽ được dùng công cụ
    for (const b of document.querySelectorAll('.tools button, .tools input')) b.disabled = !isDrawer;
    // Cập nhật danh sách người chơi
    renderPeers();
  }

  function renderPeers() {
    if (!state) return;
    const list = $('.peers');
    list.replaceChildren(...state.players.map((p) => {
      const li = make('li');
      Object.assign(li.dataset, { seat: p.seat, status: p.status });
      if (p.seat === state.seat) li.dataset.me = '';
      if (p.seat === state.current) li.dataset.current = '';
      const who = make('b');
      say(who, p.seat === state.seat ? 'you' : `pos.${RELAY_LAYOUT}.${p.seat}`);
      const what = make('span');
      if (p.seat === state.seat && state.phase === 'draw') {
        say(what, 'yourTurn');
      } else {
        say(what, `status.${p.status}`);
      }
      // Hiển thị điểm
      if (p.score) {
        const scoreEl = make('small');
        say(scoreEl, 'points', { n: p.score });
        li.append(who, ' ', what, ' ', scoreEl);
      } else {
        li.append(who, ' ', what);
      }
      return li;
    }));
  }

  // --- Timer ---
  let tenSaid = false;
  function tick() {
    if (!state || state.phase === 'over') {
      if (votes) renderRematch();
      return;
    }
    const s = secondsLeft(state.endsAt);
    const timerEl = $('.timer');
    if (timerEl) {
      const val = timerEl.querySelector('.timer-value');
      if (val) val.textContent = s;
      timerEl.toggleAttribute('data-low', s <= 10);
    }
    // Turn indicator
    const turnEl = $('.turn-indicator');
    if (turnEl) {
      const currentPlayer = drawer();
      turnEl.textContent = `${t('turnOf', { turn: state.turn, turns: state.turns })} — ${currentPlayer ? person(currentPlayer.seat) : t('waiting')}`;
    }
    if (s <= 10 && s && !tenSaid) { tenSaid = true; announce(t('tenLeft')); }
    if (!s && myTurn()) lockPad();
  }

  // --- Reveal / Result ---
  const picture = null; // sẽ dùng reveal.js nếu cần, nhưng relay chỉ có một mảnh

  function onState(m) {
    const before = state;
    const newTurn = before?.round !== m.round;
    state = m;
    // Xử lý chuyển màn
    if (!before || before.phase === 'over' && m.phase !== 'over') {
      closed = false;
      votes = null; voted = false; canRematch = true;
      clearNotice();
    }
    if (newTurn) { tenSaid = false; }
    // Màn vẽ
    if (m.phase === 'draw') {
      // Nếu người vẽ là mình -> mountPad
      if (m.drawer === m.seat && !pad) {
        enterDraw();
      } else if (screen() !== 'draw') {
        show('draw');
        enterDraw();
      }
    }
    // Màn kết quả
    if (m.phase === 'result' || m.phase === 'over') {
      show('reveal'); // dùng màn reveal chung hoặc relay-result nếu có
      renderResult();
    }
    // Chat/feed nếu có
    if (state) chat.update(state, screen(), { typing: false, isClosed: closed });
    tick();
  }

  function onPlayers(m) {
    if (!state || m.round !== state.round) return;
    state.players = m.players;
    renderPeers();
    if (state.phase === 'draw') tick();
  }

  function renderResult() {
    if (!state) return;
    // Hiển thị tranh hoàn chỉnh + xếp hạng
    // Dùng màn reveal hoặc relay-over tùy có screen mới
    // Tạm dùng màn reveal
    const ranked = [...state.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
    $('#go-winner').textContent = ranked.length > 1 && ranked[0].score === ranked[1].score
      ? t('tie', { n: ranked[0].score })
      : ranked[0].seat === state.seat ? t('youWin') : t('wins', { who: person(ranked[0].seat) });
    fill($('#go-ranks'), ranked.map((p) => {
      const li = item(p, [p.seat === state.seat ? t('youShort') : '', t('points', { n: p.score }), p.status === 'left' && t('gstatus.left')]);
      li.prepend(make('em', { textContent: ranked.indexOf(p) + 1 }));
      return li;
    }));
    renderRematch();
  }

  function renderRematch() {
    const enough = state.isPrivate || state.players.filter((p) => p.status !== 'left').length >= 2;
    $('#go-rematch').hidden = !canRematch || !enough;
    $('#go-rematch').disabled = voted;
    say($('#go-rematch'), voted ? 'voted' : 'rematch');
    $('#go-votes').hidden = !votes || !canRematch;
    if (votes) say($('#go-votes'), 'votes', { votes: votes.votes, of: votes.of, s: secondsLeft(votes.deadline) });
    // Không cho next nếu không phải phòng riêng
    $('#go-next').hidden = !state.isPrivate;
    $('#go-invite').hidden = !state.isPrivate || closed;
  }

  // --- Message handlers ---
  const roomPath = () => (state.code ? `/r/${state.code}` : location.pathname);
  const leave = () => {
    const back = state?.isPrivate && !closed && roomPath();
    leaveServer();
    if (back) goHome('leftRoom', { link: back + location.search, linkText: 'backToRoom' });
    else goHome();
  };

  for (const b of document.querySelectorAll('.g-leave')) b.onclick = () => askLeave(state?.isPrivate ? 'leavePrivate' : 'leaveStrangers', leave);
  $('#go-invite').onclick = () => copyInvite(location.origin + roomPath());
  $('#go-home').onclick = leave;
  $('#go-next').onclick = () => { leaveServer(); findNext(); };
  $('#go-rematch').onclick = () => {
    if (!net.send({ t: 'rematch', round: state.round })) return;
    voted = true;
    renderRematch();
  };

  return {
    state: onState,
    players: onPlayers,
    set(m) { if (state && m.round === state.round) liveOps = state.ops; }, // handler for relay.set
    trim(m) { if (state && m.round === state.round) { if (m.n <= state.ops.length) state.ops.length = m.n; } },
    sync(m) { if (state && m.round === state.round) state.ops = m.ops; },
    said(m) { if (state) chat.said(m); },
    feed(m) { if (state) chat.feed(m.items); },
    refused: (code) => Boolean(state) && chat.refused(code),
    rematch(m) {
      const first = !votes;
      votes = m.votes ? m : null;
      const cleared = !votes && (voted || !first);
      if (!votes) voted = false;
      renderRematch();
      if (cleared) notify('voteCleared');
      if (first && votes) announce(t('votes', { votes: m.votes, of: m.of, s: secondsLeft(m.deadline) }));
    },
    noRematch() { canRematch = false; votes = null; closed = true; renderResult(); },
    tick,
    reset() {
      if (!state) return;
      state = null;
      people.leave();
      destroyPad();
    },
    get phase() { return state?.phase ?? null; },
  };
}