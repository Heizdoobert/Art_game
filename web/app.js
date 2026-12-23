// Điều khiển màn hình theo message của server.
import { GAME_NAME, MAX_OPS, MAX_POINTS, SAVED_HALF_AFTER_MS } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { COLORS, BRUSHES } from '../shared/palette.js';
import { isRoomCode, isRoundId } from '../shared/protocol.js';
import { createPad } from './draw.js';
import { createGuess } from './guess.js';
import { say, t, lang, setLang, translate } from './i18n.js';
import { HOME, ONLINE, SOLO, api, createNet } from './net.js';
import { createPictureView } from './picture.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const secondsUntil = (at) => Math.max(0, Math.ceil((at - net.now()) / 1000));

// Người chơi đang muốn gì; dùng khi nối lại. null | {queue} | {create} | {code}
let intent = null;
let mode = 'puzzle'; // chế độ chọn ở trang đầu
let roomMode = 'puzzle'; // chế độ của phòng đang chờ
const modeField = (m) => (m === 'guess' ? { mode: m } : {}); // thiếu `mode` là ghép tranh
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

// --- Thông báo ---

function announce(text) {
  const live = $('#live');
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 50);
}

function notify(key, { tone = 'info', link = null, params } = {}) {
  const box = $('.notice');
  box.hidden = false;
  box.dataset.tone = tone;
  box.dataset.code = key;
  say($('.notice-text'), key, params);
  const a = $('.notice-link');
  a.hidden = !link;
  if (link) a.href = link;
  announce(t(key, params));
}

const clearNotice = () => { $('.notice').hidden = true; };

function show(name) {
  if (screen === name) return;
  screen = name;
  document.body.dataset.screen = name;
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.dataset.screen !== name;
  if (name !== 'draw') destroyPad();
  if (name !== 'draw' && !name.startsWith('g')) guess.reset();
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
}

function seats(list, count, me = 0, total = 4) {
  list.dataset.total = total;
  list.replaceChildren(...Array.from({ length: total }, (_, i) => {
    const li = make('li');
    Object.assign(li.dataset, { seat: i, state: i >= count ? 'empty' : i === me ? 'you' : 'filled' });
    li.append(make('i', { className: 'avatar' }), make('span'));
    li.firstChild.setAttribute('aria-hidden', 'true');
    say(li.lastChild, i >= count ? 'waiting' : i === me ? 'you' : 'player');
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

const handlers = {
  welcome({ state }) {
    $('.net').hidden = true;
    if (state !== 'idle') return; // server gửi tiếp message của trạng thái đó
    if (intent?.queue) net.send({ t: 'queue.join', ...modeField(intent.mode) });
    else if (intent?.create) net.send({ t: 'room.create', ...modeField(intent.mode) });
    else if (intent?.code) net.send({ t: 'room.join', code: intent.code });
    else if (screen === 'reveal') {
      inRoom = false;
      renderRematch();
    } else if (screen === 'gover') guess.noRematch();
    else if (['draw', 'countdown', 'lobby', 'gpick', 'gwatch', 'gresult'].includes(screen)) goHome('lost', { tone: 'error' });
    else if (screen === 'search') goHome();
    else {
      show('home');
      // Từ trang GitHub Pages sang: bắt đầu luôn việc người chơi vừa chọn ở đó.
      const wanted = /^#(play|invite)(-guess)?$/.exec(location.hash);
      if (!SOLO && wanted) {
        history.replaceState(null, '', location.pathname + location.search);
        setMode(wanted[2] ? 'guess' : 'puzzle');
        $(`#${wanted[1]}`).click();
      }
    }
  },

  searching(m) {
    search = m;
    roomMode = m.mode ?? 'puzzle';
    intent = { queue: true, mode: roomMode };
    inRoom = false;
    setPath('/');
    const entering = screen !== 'search';
    show('search');
    say($('#search-title'), roomMode === 'guess' ? 'searchingGuess' : 'searching');
    tick();
    if (entering) announce(`${$('#search-title').textContent}. ${$('#saved-note').textContent}`);
  },

  matched(m) {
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
    const before = lobby?.count;
    lobby = m;
    intent = { code: m.code };
    inRoom = true;
    const guessing = (m.mode ?? 'puzzle') === 'guess';
    setPath(`/r/${m.code}`);
    $('.code').textContent = m.code;
    $('#room-link').value = `${location.origin}/r/${m.code}`;
    seats($('.screen-lobby .seats'), m.count, m.isHost ? 0 : -1, guessing ? 8 : 4);
    say($('#lobby-count'), guessing ? 'lobbyCountGuess' : 'lobbyCount', { count: m.count });
    say($('#lobby-role'), m.isHost ? (guessing ? 'lobbyHostGuess' : 'lobbyHost') : 'lobbyGuest');
    $('#start').hidden = !m.isHost;
    $('#start').disabled = m.count < 2;
    if (screen !== 'lobby') clearNotice();
    else if (before !== m.count) announce($('#lobby-count').textContent);
    show('lobby');
    tick();
  },

  round: onRound,
  peers: onPeers,
  reveal: onReveal,

  'guess.state'(m) {
    round = null;
    intent = null;
    inRoom = true;
    guess.state(m);
  },
  'guess.players': (m) => guess.players(m),
  'guess.set': (m) => guess.set(m),
  'guess.trim': (m) => guess.trim(m),
  'guess.sync': (m) => guess.sync(m),
  'guess.said': (m) => guess.said(m),

  rematch(m) {
    if (guess.phase) return guess.rematch(m);
    const first = !rematch;
    rematch = m.votes ? m : null;
    renderRematch();
    if (first && rematch) announce(t('votes', { votes: m.votes, of: m.of, s: secondsUntil(m.deadline) }));
  },

  idle({ reason }) {
    if (reason === 'replaced') {
      net.stop();
      intent = null;
      return showMessage('idle.replaced', 'useHere', () => {
        show('loading');
        net.open();
      });
    }
    const key = `idle.${reason}`;
    // Rời phòng cũ để tìm phòng mới: searching sẽ đến ngay sau.
    if (reason === 'cancelled' && intent) return;
    if (screen === 'reveal' && (reason === 'rematch_failed' || reason === 'expired')) {
      inRoom = false;
      rematch = null;
      renderRematch();
      return notify(key);
    }
    if (screen === 'gover' && (reason === 'rematch_failed' || reason === 'expired')) {
      inRoom = false;
      guess.noRematch();
      return notify(key);
    }
    const link = reason === 'rematch_missed' && !guess.phase && picture.round ? `/p/${picture.round}${location.search}` : null;
    goHome(key, { link });
  },

  error({ code }) {
    if (code === 'version') {
      net.stop();
      return showMessage('error.version', 'reload', () => location.reload());
    }
    if (code === 'room_unavailable' || (code === 'rate_limited' && screen === 'loading')) return goHome(`error.${code}`, { tone: 'error' });
    if (code === 'bad_op') pad?.sync();
    if (code === 'rate_limited') setTimeout(() => pad?.sync(), 2000);
    notify(`error.${code}`, { tone: 'error' });
  },
};

const net = createNet({
  onMessage: (m) => Object.hasOwn(handlers, m.t) && handlers[m.t](m),
  onDown: () => {
    $('.net').hidden = false;
    announce(t('reconnecting'));
  },
});

const guess = createGuess({
  net,
  show,
  screen: () => screen,
  notify,
  announce,
  clearNotice,
  mountPad,
  lockPad: () => pad?.lock(),
  goHome,
  findNext: () => {
    setPath('/');
    show('loading');
    start({ queue: true, mode: 'guess' }, { t: 'queue.join', mode: 'guess' });
  },
});

// --- Đồng hồ ---

function tick() {
  guess.tick();
  if (screen === 'search' && search) {
    say($('#waited'), 'waitedFor', { s: Math.max(0, Math.floor((net.now() - search.since) / 1000)) });
    const { savedAt } = search;
    if (roomMode === 'guess') say($('#saved-note'), 'needTwo');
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

function start(next, msg) {
  clearNotice();
  intent = next;
  net.send(msg);
}

$('#play').onclick = () => start({ queue: true, mode }, { t: 'queue.join', ...modeField(mode) });
$('#invite').onclick = () => start({ create: true, mode }, { t: 'room.create', ...modeField(mode) });

function setMode(next) {
  mode = next === 'guess' ? 'guess' : 'puzzle';
  $(`input[name=mode][value=${mode}]`).checked = true;
  say($('#play'), mode === 'guess' ? 'playGuess' : SOLO && !ONLINE ? 'playSolo' : 'play');
  if (SOLO && ONLINE) $('#solo').hidden = mode === 'guess';
  try { localStorage.setItem('mode', mode); } catch { /* chế độ riêng tư */ }
}
$('#modes').onchange = (e) => setMode(e.target.value);
$('#cancel').onclick = () => {
  intent = null;
  net.send({ t: 'queue.leave' });
};
$('#start').onclick = () => net.send({ t: 'room.start' });
for (const id of ['#leave-lobby', '#leave-draw']) {
  $(id).onclick = () => {
    intent = null;
    net.send({ t: 'room.leave' });
  };
}
$('#done').onclick = () => net.send({ t: 'done', round: padRound, value: ownStatus !== 'done' });
$('#undo').onclick = () => pad?.undo();
$('#clear').onclick = () => pad?.clear();
$('#rematch').onclick = () => {
  if (!net.send({ t: 'rematch', round: picture.round })) return;
  voted = true;
  renderRematch();
};
$('#next').onclick = () => {
  if (inRoom) net.send({ t: 'room.leave' });
  inRoom = false;
  setPath('/');
  start({ queue: true, mode: 'puzzle' }, { t: 'queue.join' });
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
  else renderPrompt();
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
  $('#solo').hidden = false;
  $('#solo').onclick = $('#play').onclick;
  for (const id of ['#play', '#invite']) $(id).onclick = () => location.assign(`${ONLINE}/${location.search}${id}${mode === 'guess' ? '-guess' : ''}`);
} else if (SOLO) {
  // Không có server thì không có chế độ Vẽ & đoán.
  $('#invite').hidden = true;
  $('#modes').hidden = true;
  $('#pitch').hidden = false;
  $('#pitch').dataset.i18n = 'pitchSolo';
}
let saved = null;
try { saved = localStorage.getItem('mode'); } catch { /* chế độ riêng tư */ }
setMode(SOLO && !ONLINE ? 'puzzle' : saved);
translate();
renderLang();
setInterval(tick, 200);

const [, kind, id, ...rest] = location.pathname.split('/');
if (kind === 'p' && isRoundId(id) && !rest.length) openLink(id); // trang link không mở socket, nên không thay tab đang chơi
else {
  const code = kind === 'r' && !rest.length ? id?.toUpperCase() : '';
  if (isRoomCode(code)) intent = { code };
  if (SOLO || intent || ['/', '/index.html'].includes(location.pathname)) net.open();
  else showFailed('not_found');
}
