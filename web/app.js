// Điều khiển màn hình theo message của server.
import { GAME_NAME, LOCAL_GAMES, MAX_NAME_LENGTH, MAX_OPS, MAX_POINTS, MODES, SAVED_HALF_AFTER_MS } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { COLORS, BRUSHES } from '../shared/palette.js';
import { isRoomCode, isRoundId, parseClient } from '../shared/protocol.js';
import { createBlocks } from './blocks.js';
import { createPad } from './draw.js';
import { createDuel } from './duel.js';
import { createEscape } from './escape.js';
import { createFarm } from './farm.js';
import { createGuess } from './guess.js';
import { createRelay } from './relay.js';
import { say, t, lang, setLang, translate } from './i18n.js';
import { HOME, ONLINE, SOLO, api, createNet } from './net.js';
import { createPeople } from './people.js';
import { createPictureView } from './picture.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const secondsUntil = (at) => Math.max(0, Math.ceil((at - net.now()) / 1000));

// Người chơi đang muốn gì; dùng khi nối lại. null | {queue} | {create} | {code}
let intent = null;
let asked = null; // việc yêu cầu khi mở trang (liên kết phòng, nút bên trang Pages), chưa gửi
let mode = 'guess'; // chế độ chọn ở trang đầu
let roomMode = 'puzzle'; // chế độ của phòng đang chờ
const modeField = (m) => (m === 'puzzle' ? {} : { mode: m }); // thiếu `mode` là ghép tranh
let screen = 'loading';
let search = null; // message `searching`
let matched = null;
let lobby = null;
let round = null; // message `round`
let pad = null;
let padRound = null;
let locked = false;
let finalTimer = null;
let ownStatus = 'drawing';
let leftCount = 0;
let tenSaid = false;
let rematch = null;
let voted = false;
let inRoom = false; // đang còn thuộc phòng ở màn reveal

// --- Biệt danh: chỉ cho phòng Vẽ & đoán riêng, nhớ ở máy này ---

let nick = '';
const isNick = (name) => parseClient(JSON.stringify({ t: 'room.create', name })) !== null;
const nickField = () => (nick ? { name: nick } : {});

function setNick(name) {
  nick = name;
  for (const el of document.querySelectorAll('.nick')) el.value = name;
  try { localStorage.setItem('nick', name); } catch { /* chế độ riêng tư */ }
}

// Lấy tên vừa gõ. false: tên không dùng được, đã báo.
function takeNick(input) {
  const name = input.value.trim().normalize('NFC');
  input.removeAttribute('aria-invalid');
  if (name === nick) return true;
  const ok = !name || isNick(name);
  input.setAttribute('aria-invalid', String(!ok));
  if (ok) setNick(name);
  else {
    notify('badName', { tone: 'error', params: { n: MAX_NAME_LENGTH } });
    input.focus();
  }
  return ok;
}

// --- Thông báo ---

function announce(text) {
  const live = $('#live');
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 50);
}

let noticeTimer;
function notify(key, { tone = 'info', link = null, linkText = 'lastPicture', params, ms = 0 } = {}) {
  const box = $('.notice');
  box.hidden = false;
  box.dataset.tone = tone;
  box.dataset.code = key;
  say($('.notice-text'), key, params);
  const a = $('.notice-link');
  a.hidden = !link;
  if (link) {
    a.href = link;
    say(a, linkText);
  }
  announce(t(key, params));
  clearTimeout(noticeTimer);
  if (ms) noticeTimer = setTimeout(clearNotice, ms);
}

const clearNotice = () => { $('.notice').hidden = true; };

// Màn chơi tại máy, không dính tới server.
const LOCAL = ['arcade', 'blocks', 'duel', 'elevels'];
const playingLocal = () => escape.isSolo || LOCAL.includes(screen);

function show(name) {
  if (screen === name) return;
  screen = name;
  // Việc bấm lúc mất mạng không được gửi khi nối lại rồi kéo người chơi ra khỏi trò.
  if (LOCAL.includes(name)) intent = null;
  if (name !== 'blocks') blocks.stop();
  if (name !== 'duel') duel.stop();
  if (name !== 'farm' && !['draw', 'gpick', 'gwatch', 'gresult', 'eplay'].includes(name)) $('#leave').close();
  document.body.dataset.screen = name;
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.dataset.screen !== name;
  if (name !== 'draw') destroyPad();
  if (name !== 'draw' && !name.startsWith('g') && name !== 'farm') guess.reset();
  if (name !== 'farm' && !name.startsWith('e')) escape.reset();
  if (name === 'farm') {
    // Farm has its own reset logic
  }
  const heading = $(`.screen-${name} h1`);
  heading?.focus({ preventScroll: true });
  $(`.screen-${name}`).scrollTop = 0;
}

function setPath(path) {
  if (!SOLO && location.pathname !== path) history.replaceState(null, '', path + location.search);
}

function goHome(key, options) {
  intent = null;
  inRoom = false;
  setPath('/');
  show('home');
  if (key) notify(key, options);
  const next = afterSolo;
  afterSolo = null;
  next?.();
}

function seats(list, count, me = 0, total = 4, names = []) {
  list.dataset.total = total;
  list.replaceChildren(...Array.from({ length: total }, (_, i) => {
    const li = make('li');
    Object.assign(li.dataset, { seat: i, state: i >= count ? 'empty' : i === me ? 'you' : 'filled' });
    li.append(make('i', { className: 'avatar' }), make('span'));
    li.firstChild.setAttribute('aria-hidden', 'true');
    if (names[i]) Object.assign(li.lastChild, { textContent: names[i], title: names[i] });
    else say(li.lastChild, i >= count ? 'waiting' : i === me ? 'you' : 'player');
    return li;
  }));
}

// --- Vòng vẽ ---

function destroyPad() {
  clearTimeout(finalTimer);
  pad?.destroy();
  pad = null;
  padRound = null;
}

function checkLimit() {
  const ops = pad.getOps();
  const points = ops.reduce((n, op) => n + (op.p ? op.p.length / 2 : 0), 0);
  const full = ops.length >= MAX_OPS || points >= MAX_POINTS;
  const el = $('.limit');
  if (el.hidden === !full) return;
  el.hidden = !full;
  if (full) announce(t('limit'));
}

function buildTools() {
  const radio = (parent, name, value, key, params, checked) => {
    const label = make('label', { className: name === 'color' ? 'swatch' : 'brush' });
    label.dataset[name] = value;
    const input = make('input', { type: 'radio', name, value, checked });
    say(input, key, params, 'i18nLabel');
    label.append(input, make('i', { className: 'chip' }));
    label.lastChild.setAttribute('aria-hidden', 'true');
    parent.append(label);
    return label;
  };
  COLORS.forEach((hex, c) => {
    if (!c) return;
    radio($('.palette'), 'color', c, `color.${c}`, null, c === 1).style.setProperty('--c', hex);
  });
  const eraser = radio($('.eraser-slot'), 'color', 0, 'eraser');
  eraser.classList.replace('swatch', 'tool');
  eraser.dataset.tool = 'eraser';
  const word = make('span');
  say(word, 'eraser');
  eraser.append(word);
  BRUSHES.forEach((size, w) => radio($('.brushes'), 'brush', w, 'brush', { n: w + 1 }, w === 1).style.setProperty('--size', `${6 + w * 6}px`));
  $('.tools').addEventListener('change', (e) => {
    if (e.target.name === 'color') pad?.setColor(Number(e.target.value));
    if (e.target.name === 'brush') pad?.setBrush(Number(e.target.value));
  });
}

// Khung vẽ cho một vòng; còn giữ đúng vòng đó thì bản trong bộ nhớ là bản đúng.
function mountPad(id, layout, ops) {
  if (pad && padRound === id) {
    pad.sync();
    return true;
  }
  destroyPad();
  locked = false;
  padRound = id;
  pad = createPad($('#pad'), {
    layout,
    onSend: (msg) => {
      net.send({ ...msg, round: padRound });
      queueMicrotask(() => pad && checkLimit());
    },
  });
  pad.load(ops ?? []);
  pad.setColor(Number($('input[name=color]:checked').value));
  pad.setBrush(Number($('input[name=brush]:checked').value));
  checkLimit();
  return false;
}

function lockPad() {
  if (!pad || locked) return;
  locked = true;
  pad.lock(); // gửi nét đang dở trước
  net.send({ t: 'draw.final', round: padRound });
  announce(t('timeUp'));
  renderPhase();
}

function renderPhase() {
  const phase = locked ? 'closing' : ownStatus === 'done' ? 'done' : 'drawing';
  $('.screen-draw').dataset.phase = phase;
  say($('#wait'), phase === 'closing' ? 'closing' : phase === 'done' ? 'waitOthers' : '');
  const done = $('#done');
  done.disabled = locked;
  done.setAttribute('aria-pressed', String(ownStatus === 'done'));
  say(done, ownStatus === 'done' ? 'notDone' : 'done');
  for (const b of document.querySelectorAll('.tools button, .tools input')) b.disabled = locked;
}

function renderPrompt() {
  if (!round) return;
  const el = $('#prompt');
  el.textContent = round.prompt[lang];
  el.classList.toggle('long', el.textContent.length > 36);
}

// Cạnh nối với mảnh khác, để vẽ đường gạch đứt.
function joins(layout, seat) {
  const board = LAYOUTS[layout];
  const r = board.pieces[seat];
  return [r.y > 0 && 't', r.x + r.w < board.w && 'r', r.y + r.h < board.h && 'b', r.x > 0 && 'l'].filter(Boolean).join(' ');
}

function onRound(m) {
  round = m;
  inRoom = true;
  intent = null;
  const { layout, seat } = m;
  const held = pad && padRound === m.round;
  if (!held) {
    destroyPad();
    locked = false;
    ownStatus = 'drawing';
    leftCount = 0;
    tenSaid = false;
    rematch = null;
    voted = false;
    clearNotice();
  }
  show('draw');
  const root = $('.screen-draw');
  delete root.dataset.game;
  Object.assign(root.dataset, { layout, seat, partner: m.partner });
  const rect = LAYOUTS[layout].pieces[seat];
  const cv = $('.cv');
  Object.assign(cv.dataset, { layout, seat, join: joins(layout, seat) });
  cv.style.setProperty('--ratio', rect.w / rect.h);
  renderPrompt();
  $('#draw-tag').hidden = m.partner === 'live';
  if (m.partner !== 'live') say($('#draw-tag'), m.partner === 'seed' ? 'withSeed' : 'withSaved');
  say($('.map-pos'), 'yourPiece', { pos: `@pos.${layout}.${seat}` });
  const map = $('.map');
  map.dataset.layout = layout;
  map.replaceChildren(...LAYOUTS[layout].pieces.map((_, i) => {
    const cell = make('i');
    cell.dataset.seat = i;
    if (i === seat) cell.dataset.me = '';
    else if (m.partner !== 'live') cell.dataset.status = m.partner;
    return cell;
  }));
  mountPad(m.round, layout, m.ops);
  if (held) {
    if (locked) net.send({ t: 'draw.final', round: m.round });
  } else announce(t('roundStart', { prompt: m.prompt[lang], pos: `@pos.${layout}.${seat}` }));
  renderPhase();
  clearTimeout(finalTimer);
  if (!locked) finalTimer = setTimeout(lockPad, Math.max(0, m.endsAt - net.now()));
  tick();
}

function onPeers({ seats: list }) {
  if (!round || screen !== 'draw') return;
  const left = list.filter((p) => p.status === 'left').length;
  if (left > leftCount) notify('someoneLeft');
  leftCount = left;
  ownStatus = list.find((p) => p.seat === round.seat)?.status ?? ownStatus;
  $('.peers').replaceChildren(...list.map((p) => {
    const li = make('li');
    Object.assign(li.dataset, { seat: p.seat, status: p.status });
    if (p.seat === round.seat) li.dataset.me = '';
    const who = make('b');
    say(who, p.seat === round.seat ? 'you' : `pos.${round.layout}.${p.seat}`);
    const what = make('span');
    say(what, `status.${p.status}`);
    li.append(who, ' ', what);
    return li;
  }));
  for (const p of list) {
    const cell = $(`.map [data-seat="${p.seat}"]`);
    if (cell) cell.dataset.status = p.status;
  }
  renderPhase();
}

// --- Reveal ---

const picture = createPictureView({ notify });

function renderRematch() {
  const link = $('.screen-reveal').dataset.mode === 'link';
  $('#play-link').hidden = !link;
  $('#next').hidden = link;
  // Vòng với nửa đã lưu không có rematch.
  $('#rematch').hidden = link || !inRoom || !round || round.partner !== 'live';
  $('#rematch').disabled = voted;
  say($('#rematch'), voted ? 'voted' : 'rematch');
  $('#rv-votes').hidden = !rematch || !inRoom;
  if (rematch) say($('#rv-votes'), 'votes', { votes: rematch.votes, of: rematch.of, s: secondsUntil(rematch.deadline) });
}

function onReveal(m) {
  // Chỉ diễn hiệu ứng khi vừa vẽ xong, không diễn khi tải lại trang.
  const animate = screen === 'draw';
  // Tải lại trang ở màn reveal: không có `round`, partner suy từ loại mảnh.
  if (round?.round !== m.round) {
    round = { round: m.round, partner: m.pieces.some((p) => p.kind === 'saved' || p.kind === 'seed') ? 'saved' : 'live' };
    voted = false;
    rematch = null;
  }
  inRoom = true;
  intent = null;
  const entering = screen !== 'reveal';
  if (entering) clearNotice();
  show('reveal');
  Object.assign($('.screen-reveal').dataset, { mode: 'room', layout: m.layout, partner: round.partner });
  picture.show(m, { animate });
  renderRematch();
  if (entering) announce(t('picture', { prompt: m.prompt[lang] }));
}

const showFailed = (code) => showMessage(`error.${code}`, 'home', () => location.assign(HOME + location.search));

async function openLink(id) {
  let m;
  try { m = await api('GET', id); } catch (code) { return showFailed(code); }
  show('reveal');
  Object.assign($('.screen-reveal').dataset, { mode: 'link', layout: m.layout });
  picture.show(m, { linked: true });
  renderRematch();
}

function showMessage(key, action, onAction) {
  say($('#message-text'), key);
  say($('#message-action'), action);
  $('#message-action').onclick = onAction;
  show('message');
  announce(t(key));
}

// --- Message từ server ---

// Đang chơi một mình hay chơi tại máy thì chuyện của kết nối chờ đến khi về trang đầu.
let afterSolo = null;
function later(then) {
  if (playingLocal()) afterSolo = then;
  return playingLocal();
}

const handlers = {
  welcome({ state }) {
    $('.net').hidden = true;
    if (playingLocal()) return;
    // Phiếu có thể đã bị xóa trong lúc mất mạng; còn bỏ phiếu thì server gửi `rematch` ngay sau.
    rematch = null;
    voted = false;
    if (state !== 'idle') return; // server gửi tiếp message của trạng thái đó
    asked = null;
    if (intent) request();
    else if (screen === 'reveal') {
      inRoom = false;
      renderRematch();
    } else if (screen === 'gover') guess.noRematch();
    else if (screen === 'eover') escape.noRematch();
    else if (['draw', 'countdown', 'lobby', 'gpick', 'gwatch', 'gresult', 'eplay'].includes(screen)) goHome('lost', { tone: 'error' });
    else if (screen === 'search') goHome();
    else show('home');
  },

  searching(m) {
    if (superseded(m)) return;
    search = m;
    roomMode = m.mode ?? 'puzzle';
    intent = { queue: true, mode: roomMode };
    inRoom = false;
    setPath('/');
    const entering = screen !== 'search';
    show('search');
    say($('#search-title'), roomMode !== 'puzzle' ? 'searchingGuess' : 'searching');
    tick();
    if (entering) announce(`${$('#search-title').textContent}. ${$('#saved-note').textContent}`);
  },

  matched(m) {
    asked = null;
    matched = m;
    intent = null;
    inRoom = true;
    say($('#found'), 'found', { count: m.count });
    seats($('.screen-countdown .seats'), m.count, 0, m.count > 4 ? 8 : 4);
    const entering = screen !== 'countdown';
    if (entering) clearNotice();
    show('countdown');
    tick();
    if (entering) announce(t('found', { count: m.count }));
  },

  lobby(m) {
    if (superseded(m)) return;
    const before = lobby?.count;
    lobby = m;
    intent = { code: m.code };
    inRoom = true;
    const guessing = (m.mode ?? 'puzzle') === 'guess';
    const named = m.names !== undefined;
    setPath(`/r/${m.code}`);
    $('.code').textContent = m.code;
    $('#room-link').value = `${location.origin}/r/${m.code}`;
    seats($('.screen-lobby .seats'), m.count, m.isHost ? 0 : -1, guessing ? 8 : 4, m.names);
    $('#lobby-name').hidden = !named;
    $('#lobby-turns').hidden = !guessing;
    say($('#lobby-count'), guessing ? 'lobbyCountGuess' : 'lobbyCount', { count: m.count });
    say($('#lobby-role'), m.isHost ? (guessing ? 'lobbyHostGuess' : 'lobbyHost') : 'lobbyGuest');
    $('#lobby-role').hidden = m.isHost && m.count === 1;
    $('#lobby-alone').hidden = m.count > 1;
    $('#start').hidden = !m.isHost;
    $('#start').disabled = m.count < 2;
    if (screen !== 'lobby') clearNotice();
    else if (before !== m.count) announce($('#lobby-count').textContent);
    show('lobby');
    tick();
  },

  round(m) {
    asked = null; // đang trong trận thì về trận đó
    onRound(m);
  },
  peers: onPeers,
  reveal: (m) => superseded(m) || onReveal(m),

  'guess.state'(m) {
    if (m.phase === 'over' && superseded(m)) return;
    asked = null;
    round = null;
    intent = null;
    inRoom = true;
    guess.state(m);
  },
  'escape.state'(m) {
    if (m.phase === 'over' && superseded(m)) return;
    asked = null;
    round = null;
    intent = null;
    inRoom = true;
    escape.state(m);
  },
  'escape.players': (m) => escape.players(m),
  'guess.players': (m) => guess.players(m),
  'guess.set': (m) => guess.set(m),
  'guess.trim': (m) => guess.trim(m),
  'guess.sync': (m) => guess.sync(m),
  'guess.hint': (m) => guess.hint(m),
  'guess.said': (m) => (escape.phase ? escape : guess).said(m),
  'guess.feed': (m) => (escape.phase ? escape : guess).feed(m),
  'relay.state': (m) => relay.state(m),
  'relay.players': (m) => relay.players(m),
  'relay.set': (m) => relay.set(m),
  'relay.trim': (m) => relay.trim(m),
  'relay.sync': (m) => relay.sync(m),
  'relay.feed': (m) => relay.feed(m),

  'farm.state': (m) => {
    if (m.phase === 'over' && superseded(m)) return;
    asked = null;
    round = null;
    intent = null;
    inRoom = true;
    farm.state(m);
  },
  'farm.players': (m) => farm.players(m),
  'farm.delta': (m) => farm.delta(m),

  rematch(m) {
    if (guess.phase) return guess.rematch(m);
    if (escape.phase) return escape.rematch(m);
    const first = !rematch;
    rematch = m.votes ? m : null;
    if (!rematch) voted = false;
    renderRematch();
    if (first && rematch) announce(t('votes', { votes: m.votes, of: m.of, s: secondsUntil(m.deadline) }));
  },

  idle({ reason }) {
    if (reason === 'replaced') {
      net.stop();
      intent = null;
      if (later(() => handlers.idle({ reason }))) return;
      return showMessage('idle.replaced', 'useHere', () => {
        show('loading');
        net.open();
      });
    }
    if (playingLocal()) return;
    const key = `idle.${reason}`;
    // Rời phòng cũ để tìm phòng mới (searching sẽ đến ngay sau), hoặc đã tự về trang đầu.
    if (reason === 'cancelled' && ((intent && screen !== 'lobby') || screen === 'home')) return;
    if (screen === 'reveal' && (reason === 'rematch_failed' || reason === 'expired')) {
      inRoom = false;
      rematch = null;
      renderRematch();
      return notify(key);
    }
    if (['gover', 'eover'].includes(screen) && (reason === 'rematch_failed' || reason === 'expired')) {
      inRoom = false;
      (escape.phase ? escape : guess).noRematch();
      return notify(key);
    }
    const link = reason === 'rematch_missed' && !guess.phase && !escape.phase && picture.round ? `/p/${picture.round}${location.search}` : null;
    goHome(key, { link });
  },

  error({ code }) {
    if (code === 'version') {
      net.stop();
      if (later(() => handlers.error({ code }))) return;
      return showMessage('error.version', 'reload', () => location.reload());
    }
    if (playingLocal()) return;
    if (code === 'room_unavailable' || (screen === 'loading' && ['rate_limited', 'wrong_state'].includes(code))) return goHome(`error.${code}`, { tone: 'error' });
    if (code === 'bad_op') pad?.sync();
    if (code === 'rate_limited') setTimeout(() => pad?.sync(), 2000);
    if (guess.refused(code) || escape.refused(code)) return;
    if (screen === 'home') intent = null; // bị từ chối thì đừng tự gửi lại khi nối lại
    // Ngoài khung chat, thứ duy nhất bị từ chối là biệt danh; đang vào phòng thì vào không tên.
    if (code === 'not_allowed' && nick) {
      setNick('');
      if (screen === 'loading' && intent) request();
    }
    notify(`error.${code}`, { tone: 'error' });
  },
};

// Rời phòng. Đang mất mạng thì về trang đầu ngay và báo server khi nối lại, bỏ qua trạng thái của phòng cũ.
let leaving = false;
function leaveServer() {
  leaving = !net.send({ t: 'room.leave' });
  return !leaving;
}
function stillLeaving(m) {
  if (m.t === 'welcome' && m.state !== 'idle') {
    $('.net').hidden = true;
    net.send({ t: 'room.leave' }); // `idle` trả lời là xong
    return true;
  }
  if (m.t !== 'idle' && m.t !== 'welcome' && m.t !== 'error') return true;
  leaving = false;
  if (m.t !== 'idle') return false;
  if (intent) request();
  return true;
}

const net = createNet({
  onMessage: (m) => !(leaving && stillLeaving(m)) && Object.hasOwn(handlers, m.t) && handlers[m.t](m),
  onDown: () => {
    $('.net').hidden = false; // chơi một mình thì CSS ẩn dải này
    if (!playingLocal()) announce(t('reconnecting'));
  },
});

const people = createPeople({ net, screen: () => screen, notify, announce });

const guess = createGuess({
  net,
  people,
  show,
  screen: () => screen,
  notify,
  announce,
  clearNotice,
  mountPad,
  lockPad: () => pad?.lock(),
  goHome,
  askLeave,
  leaveServer,
  copyInvite,
  findNext: () => {
    setPath('/');
    show('loading');
    start({ queue: true, mode: 'guess' });
  },
});

const escape = createEscape({
  net,
  people,
  show,
  screen: () => screen,
  notify,
  announce,
  clearNotice,
  goHome,
  askLeave,
  leaveServer,
  copyInvite,
  findNext: () => {
    setPath('/');
    show('loading');
    start({ queue: true, mode: 'escape' });
  },
});

const relay = createRelay({
  net,
  people,
  show,
  screen: () => screen,
  notify,
  announce,
  clearNotice,
  goHome,
  askLeave,
  leaveServer,
  copyInvite,
  findNext: () => {
    setPath('/');
    show('loading');
    start({ queue: true, mode: 'relay' });
  },
});

const farm = createFarm({
  net,
  people,
  show,
  screen: () => screen,
  notify,
  announce,
  clearNotice,
  goHome,
  askLeave,
  leaveServer,
  copyInvite,
  findNext: () => {
    setPath('/');
    show('loading');
    start({ queue: true, mode: 'farm' });
  },
});

// --- Trò chơi tại máy ---

const local = { show, announce, back: () => show('arcade') };
const blocks = createBlocks({ root: $('.screen-blocks'), ...local });
const duel = createDuel({ root: $('.screen-duel'), ...local });

$('#arcade-open').onclick = () => {
  clearNotice();
  show('arcade');
};
$('#arcade-back').onclick = () => goHome(); // goHome chạy việc đã hoãn trong lúc chơi
for (const id of LOCAL_GAMES) $(`[data-local=${id}]`).onclick = () => (id === 'blocks' ? blocks.open() : duel.open(id));

// --- Đồng hồ ---

function tick() {
  guess.tick();
  escape.tick();
  relay.tick();
  farm.tick();
  if (screen === 'search' && search) {
    say($('#waited'), 'waitedFor', { s: Math.max(0, Math.floor((net.now() - search.since) / 1000)) });
    const { savedAt } = search;
    if (roomMode !== 'puzzle') say($('#saved-note'), 'needTwo');
    else if (savedAt === null) say($('#saved-note'), 'noSaved');
    else {
      const s = Math.min(SAVED_HALF_AFTER_MS / 1000, secondsUntil(savedAt));
      say($('#saved-note'), s ? 'savedSoon' : 'savedNow', { s });
    }
  } else if (screen === 'countdown' && matched) {
    say($('#count'), 'startsIn', { s: Math.max(1, secondsUntil(matched.startsAt)) });
  } else if (screen === 'lobby' && lobby) {
    const s = secondsUntil(lobby.expiresAt);
    say($('#lobby-expires'), 'lobbyExpires', { time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` });
  } else if (screen === 'draw' && round && !guess.phase) {
    const s = secondsUntil(round.endsAt);
    $('.timer-value').textContent = s;
    $('.timer').toggleAttribute('data-low', s <= 10);
    if (s <= 10 && !tenSaid) {
      tenSaid = true;
      if (s) announce(t('tenLeft'));
    }
    if (!s) lockPad();
  } else if (screen === 'reveal' && rematch) renderRematch();
}

// --- Nút bấm ---

// Gửi việc đang muốn làm (`intent`).
function request() {
  if (intent.queue) net.send({ t: 'queue.join', ...modeField(intent.mode) });
  else if (intent.create) net.send({ t: 'room.create', ...modeField(intent.mode), ...(intent.mode !== 'puzzle' && nickField()) });
  else net.send({ t: 'room.join', code: intent.code, ...nickField() });
}

function start(next) {
  clearNotice();
  intent = next;
  request();
}

// Vừa mở trang với một yêu cầu mà server còn giữ mình ở sảnh hay hàng đợi cũ: yêu cầu mới thắng, server tự rời chỗ cũ.
function superseded(m) {
  const next = asked;
  asked = null;
  if (!next || (next.code && next.code === m.code)) return false;
  if (m.t === 'searching' && !next.queue) net.send({ t: 'queue.leave' }); // phòng có thể không vào được
  start(next);
  return true;
}

// Hỏi trước khi rời trận, ngay trong trang.
let onLeave = null;
function askLeave(why, then) {
  onLeave = then;
  say($('#leave-why'), why);
  $('#leave').returnValue = '';
  $('#leave').showModal();
}
$('#leave').onclose = () => { if ($('#leave').returnValue === 'yes') onLeave(); };

async function copyInvite(link) {
  try {
    await navigator.clipboard.writeText(link);
    notify('copied');
  } catch { notify('inviteIs', { params: { link } }); }
}

// Bản Pages ở tên miền khác: mang tên sang bằng phần sau dấu #, phần này không gửi tới server.
const nickHash = (what = '') => (what || nick ? `#${what}${nick && `:${encodeURIComponent(nick)}`}` : '');

$('#play').onclick = () => (SOLO && mode === 'escape' ? escape.solo() : start({ queue: true, mode }));
$('#solo').onclick = () => escape.solo(); // bản có server; bản Pages thay ở phần khởi động
$('#invite').onclick = () => takeNick($('#home-name input')) && start({ create: true, mode });
$('#home-name input').onchange = (e) => takeNick(e.target);
// Trong sảnh: vào lại đúng phòng đó với tên mới là đổi tên. Bỏ trống thì giữ tên đang dùng.
$('#lobby-name input').onchange = (e) => {
  if (!e.target.value.trim()) e.target.value = nick;
  if (takeNick(e.target) && nick && lobby) net.send({ t: 'room.join', code: lobby.code, name: nick });
};
for (const el of document.querySelectorAll('.nick')) {
  el.maxLength = MAX_NAME_LENGTH;
  el.onkeydown = (e) => { if (e.key === 'Enter') el.blur(); };
}
$('#code-form').onsubmit = (e) => {
  e.preventDefault();
  // Dán cả liên kết mời cũng được.
  const code = $('#code-input').value.trim().replace(/[?#].*$/, '').split('/').at(-1).replace(/[\s-]/g, '').toUpperCase();
  const ok = isRoomCode(code);
  $('#code-input').setAttribute('aria-invalid', String(!ok));
  if (!takeNick($('#home-name input'))) return;
  if (!ok) {
    notify('badCode', { tone: 'error' });
    $('#code-input').focus();
  } else if (SOLO) location.assign(`${ONLINE}/r/${code}${location.search}${nickHash()}`);
  else start({ code });
};

function setMode(next) {
  mode = MODES.includes(next) ? next : 'puzzle';
  $(`input[name=mode][value=${mode}]`).checked = true;
  const solo = SOLO && !ONLINE; // không có server thì không có chế độ Vẽ & đoán
  const escaping = mode === 'escape';
  const farming = mode === 'farm';
  say($('#play'), escaping ? (solo ? 'soloEscape' : 'playEscape') : farming ? (solo ? 'playSolo' : 'playFarm') : solo ? 'playSolo' : mode === 'guess' ? 'playGuess' : 'play');
  $('#home-name').hidden = solo || mode === 'puzzle';
  say($('#pitch'), escaping ? 'modeEscapeWhy' : farming ? 'modeFarmWhy' : solo ? 'pitchSolo' : mode === 'guess' ? 'pitchGuess' : 'pitch');
  if (!solo) $('#solo').hidden = !escaping && !farming && (!SOLO || mode === 'guess');
  say($('#solo'), escaping ? 'soloEscape' : farming ? 'soloFarm' : 'soloPlay');
  escape.home(escaping);
}
// Chỉ nhớ khi người chơi tự chọn. Khóa cũ `mode` từng được ghi cả khi không ai chọn, nên bỏ.
$('#modes').onchange = (e) => {
  setMode(e.target.value);
  try { localStorage.setItem('gameMode', mode); } catch { /* chế độ riêng tư */ }
};
$('#cancel').onclick = () => {
  intent = null;
  net.send({ t: 'queue.leave' });
};
$('#start').onclick = () => net.send({ t: 'room.start' });
const leaveRoom = () => {
  intent = null;
  if (!leaveServer()) goHome();
};
$('#leave-lobby').onclick = leaveRoom;
$('#leave-draw').onclick = () => askLeave('leavePuzzle', leaveRoom);
$('#done').onclick = () => net.send({ t: 'done', round: padRound, value: ownStatus !== 'done' });
$('#undo').onclick = () => pad?.undo();
$('#clear').onclick = () => pad?.clear();
$('#rematch').onclick = () => {
  if (!net.send({ t: 'rematch', round: picture.round })) return;
  voted = true;
  renderRematch();
};
$('#next').onclick = () => {
  if (inRoom) leaveServer();
  inRoom = false;
  setPath('/');
  start({ queue: true, mode: 'puzzle' });
};
$('#play-link').onclick = () => location.assign(HOME + location.search);
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#room-link').value);
    notify('copied');
  } catch {
    $('#room-link').select();
    notify('copyFailed', { tone: 'error' });
  }
};
$('.notice-close').onclick = clearNotice;

function renderLang() {
  for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  if (guess.phase) guess.render();
  else if (escape.phase) escape.render();
  else renderPrompt();
  if (screen === 'blocks') blocks.render();
  if (screen === 'duel') duel.render();
  picture.renderPrompt();
}

for (const b of document.querySelectorAll('[data-lang]')) {
  b.onclick = () => {
    setLang(b.dataset.lang);
    renderLang();
  };
}

// --- Khởi động ---

for (const el of document.querySelectorAll('.brand, .game-name')) el.textContent = GAME_NAME;
document.title = GAME_NAME;
// Cho theme dùng màu giấy và mực trong hình trang trí.
COLORS.forEach((hex, c) => document.documentElement.style.setProperty(c ? `--ink-${c}` : '--paper', hex));
buildTools();
if (SOLO) {
  $('#rv-nolink').dataset.i18n = 'noLinkSolo';
}
if (SOLO && ONLINE) {
  $('#solo').onclick = $('#play').onclick;
  for (const what of ['play', 'invite']) {
    $(`#${what}`).onclick = () => takeNick($('#home-name input')) &&
      location.assign(`${ONLINE}/${location.search}${nickHash(what + (mode === 'puzzle' ? '' : `-${mode}`))}`);
  }
} else if (SOLO) {
  for (const id of ['#invite', '.mode:has([value=guess])', '#code-form']) $(id).hidden = true;
}
let saved = null;
try {
  saved = localStorage.getItem('gameMode');
  const name = localStorage.getItem('nick');
  if (name && isNick(name)) setNick(name);
} catch { /* chế độ riêng tư */ }
setMode(SOLO && !ONLINE ? (saved === 'escape' ? saved : 'puzzle') : saved ?? 'guess');
translate();
renderLang();
setInterval(tick, 200);

const [, kind, id, ...rest] = location.pathname.split('/');
if (kind === 'p' && isRoundId(id) && !rest.length) openLink(id); // trang link không mở socket, nên không thay tab đang chơi
else {
  const code = kind === 'r' && !rest.length ? id?.toUpperCase() : '';
  // Từ trang GitHub Pages sang: làm luôn việc người chơi vừa chọn ở đó.
  const wanted = SOLO ? null : /^#(play|invite)?(-guess|-escape)?(?::(.*))?$/.exec(location.hash);
  if (wanted) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const name = decodeURIComponent(wanted[3] ?? '');
      if (name && isNick(name)) setNick(name);
    } catch { /* tên hỏng thì bỏ */ }
  }
  if (wanted?.[1]) {
    setMode(wanted[2]?.slice(1) ?? 'puzzle');
    asked = wanted[1] === 'play' ? { queue: true, mode } : { create: true, mode };
  }
  if (isRoomCode(code)) asked = { code };
  intent = asked;
  if (SOLO || intent || ['/', '/index.html'].includes(location.pathname)) net.open();
  else showFailed('not_found');
}
