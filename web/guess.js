// Chế độ Vẽ & đoán (docs/guess-mode.md): chọn từ, đoán, kết quả lượt, xếp hạng. Người vẽ dùng lại màn vẽ.
import { GAME_NAME, GUESS_LAYOUT, MAX_GUESS_LENGTH } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { cleanOps, setOp } from '../shared/ops.js';
import { drawPiece } from '../shared/render.js';
import { say, t, lang } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const SIZE = LAYOUTS[GUESS_LAYOUT].pieces[0];
const SCREENS = { pick: 'gpick', result: 'gresult', over: 'gover' };

function paintPiece(canvas, ops, width, height) {
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const ctx = canvas.getContext('2d');
  ctx.setTransform(width / SIZE.w, 0, 0, height / SIZE.h, 0, 0);
  drawPiece(ctx, ops, { x: 0, y: 0, w: SIZE.w, h: SIZE.h });
}

// Khung chỉ xem: nét đến dồn dập thì mỗi khung hình vẽ lại một lần, đúng mật độ điểm ảnh.
function createViewer(canvas) {
  let ops = [];
  let frame = null;
  const paint = () => {
    frame = null;
    const { width, height } = canvas.getBoundingClientRect();
    const dpr = devicePixelRatio || 1;
    if (width && height) paintPiece(canvas, ops, Math.round(width * dpr), Math.round(height * dpr));
  };
  const repaint = () => { frame ??= requestAnimationFrame(paint); };
  new ResizeObserver(repaint).observe(canvas);
  addEventListener('resize', repaint);
  return {
    load(raw) { ops = cleanOps(raw ?? [], GUESS_LAYOUT); repaint(); },
    set(i, op) { if (setOp(ops, i, op, GUESS_LAYOUT)) repaint(); },
    trim(n) { if (n >= 0 && n < ops.length) { ops.length = n; repaint(); } },
    get ops() { return ops; },
  };
}

function savePng(ops) {
  const canvas = make('canvas');
  paintPiece(canvas, ops, SIZE.w, SIZE.h);
  canvas.toBlob((blob) => {
    const a = make('a', { href: URL.createObjectURL(blob), download: `${GAME_NAME.toLowerCase().replaceAll(' ', '-')}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }, 'image/png');
}

export function createGuess({ net, show, screen, notify, announce, clearNotice, mountPad, lockPad, goHome, findNext }) {
  let state = null; // `guess.state` mới nhất, players được guess.players cập nhật
  let feed = [];
  let votes = null;
  let voted = false;
  let canRematch = true;
  let tenSaid = false;
  let drawing = []; // tranh của lượt gần nhất, để tải về sau khi đã sang lượt khác
  const blocked = new Set();

  const live = createViewer($('#g-view'));
  const shown = createViewer($('#gr-view'));
  const input = $('#g-input');
  input.maxLength = MAX_GUESS_LENGTH;

  const me = () => state.players.find((p) => p.seat === state.seat);
  const secondsLeft = () => Math.max(0, Math.ceil((state.endsAt - net.now()) / 1000));
  const person = (seat) => t('person', { n: seat + 1 });

  function badge(seat) {
    const i = make('i', { className: 'badge' });
    i.dataset.mark = seat;
    i.setAttribute('aria-hidden', 'true');
    return i;
  }

  function item(p, detail) {
    const li = make('li');
    Object.assign(li.dataset, { status: p.status });
    if (p.seat === state.seat) li.dataset.me = '';
    li.append(badge(p.seat), make('b', { textContent: person(p.seat) }), make('span', { textContent: detail.filter(Boolean).join(' · ') }));
    return li;
  }

  const mine = (p) => p.seat === state.seat && t('youShort');
  const statusText = (p) => p.status !== 'guessing' && t(`gstatus.${p.status}`);
  const strip = (list) => list.replaceChildren(...state.players.map((p) => item(p, [mine(p), t('points', { n: p.score }), statusText(p)])));

  // Số chữ cái từng tiếng: ô gạch cho mắt, câu đọc được cho trình đọc màn hình.
  function renderMask() {
    const counts = state.mask?.[lang] ?? [];
    const el = $('#g-mask');
    const boxes = make('span', { textContent: counts.map((n) => Array(n).fill('_').join('\u2009')).join('\u2003') });
    boxes.setAttribute('aria-hidden', 'true');
    el.replaceChildren(boxes, make('small', { textContent: ` (${counts.join(' + ')})` }), make('span', { className: 'sr', textContent: t('maskSay', { n: counts.join(', ') }) }));
    el.classList.toggle('long', counts.reduce((a, n) => a + n + 1, 0) > 14);
  }

  function renderFeed() {
    $('#g-feed').replaceChildren(...feed.slice(-3).map((s) => {
      const own = s.seat === state.seat;
      const li = make('li');
      li.dataset.result = s.result;
      const who = own ? t('you') : person(s.seat);
      let text;
      if (s.result === 'right') text = own ? t('youRight') : t('saidRight', { who });
      else if (s.result === 'close') text = own ? `${s.text ?? ''} · ${t('close')}` : t('saidClose', { who });
      else text = s.text === undefined ? t('saidWrong', { who }) : `${who}: ${s.text}`;
      // Chữ người khác gõ chỉ đi qua textContent, không qua bộ dịch.
      li.append(badge(s.seat), make('span', { textContent: text }));
      return li;
    }));
  }

  function renderGuessInput() {
    const solved = me()?.status === 'solved';
    input.disabled = solved;
    $('#g-send').disabled = solved;
    input.placeholder = t(solved ? 'youRight' : 'guessHere');
  }

  function renderResult() {
    const word = state.word;
    $('#gr-word').textContent = word ? word[lang] : t('noWord');
    const other = $('#gr-other');
    other.textContent = word ? word[lang === 'vi' ? 'en' : 'vi'] : '';
    other.lang = lang === 'vi' ? 'en' : 'vi';
    say($('#gr-by'), state.drawer === state.seat ? 'youDrew' : 'drewBy', { n: (state.drawer ?? 0) + 1 });
    $('#gr-save').hidden = !drawing.length;
    $('#gr-players').replaceChildren(...state.players.map((p) => item(p, [mine(p), `+${p.gained}`, t('points', { n: p.score }), p.status === 'left' && t('gstatus.left')])));
  }

  function renderOver() {
    const ranked = [...state.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
    const rankOf = (p) => 1 + ranked.filter((q) => q.score > p.score).length;
    const first = ranked.filter((p) => rankOf(p) === 1);
    $('#go-winner').textContent = first.length > 1 ? t('tie', { n: first[0]?.score ?? 0 })
      : first[0]?.seat === state.seat ? t('youWin') : t('wins', { who: person(first[0]?.seat ?? 0) });
    $('#go-ranks').replaceChildren(...ranked.map((p) => {
      const li = item(p, [mine(p), t('points', { n: p.score }), p.status === 'left' && t('gstatus.left')]);
      li.prepend(make('em', { textContent: rankOf(p) }));
      if (!state.isPrivate && p.seat !== state.seat) {
        const b = make('button', { type: 'button', className: 'btn quiet gblock', disabled: blocked.has(p.seat) });
        b.textContent = t(blocked.has(p.seat) ? 'blockedShort' : 'blockPlayer');
        b.setAttribute('aria-label', `${b.textContent}: ${person(p.seat)}`);
        b.onclick = () => {
          if (!net.send({ t: 'guess.block', round: state.round, seat: p.seat })) return;
          blocked.add(p.seat);
          notify('blockedGuess');
          renderOver();
        };
        li.append(b);
      }
      return li;
    }));
    $('#go-save').hidden = !drawing.length;
    renderRematch();
  }

  function renderRematch() {
    const enough = state.players.filter((p) => p.status !== 'left').length >= 2;
    $('#go-rematch').hidden = !canRematch || !enough;
    $('#go-rematch').disabled = voted;
    say($('#go-rematch'), voted ? 'voted' : 'rematch');
    $('#go-votes').hidden = !votes || !canRematch;
    if (votes) say($('#go-votes'), 'votes', { votes: votes.votes, of: votes.of, s: Math.max(0, Math.ceil((votes.deadline - net.now()) / 1000)) });
  }

  function renderDrawer() {
    const word = state.word?.[lang] ?? '';
    const prompt = $('#prompt');
    prompt.textContent = word;
    prompt.classList.toggle('long', word.length > 22);
    say($('#draw-tag'), 'yourTurn');
    strip($('.peers'));
    const solved = state.players.filter((p) => p.status === 'solved').length;
    say($('#wait'), solved ? 'solvedCount' : 'nobodyYet', { n: solved });
  }

  // Vẽ lại phần chữ và danh sách của màn đang hiện; dùng khi có thay đổi và khi đổi ngôn ngữ.
  function render() {
    if (!state) return;
    const turn = { turn: state.turn, turns: state.turns };
    for (const el of document.querySelectorAll('.g-turn')) say(el, 'turnOf', turn);
    if (state.phase === 'pick') {
      const choosing = state.drawer === state.seat && state.choices;
      say($('#gp-title'), choosing ? 'pickWord' : 'choosing', { n: state.drawer + 1 });
      for (const [i, b] of [...$('#gp-words').children].entries()) b.textContent = state.choices?.[i]?.[lang] ?? '';
      $('#gp-words').hidden = !choosing;
      strip($('#gp-players'));
    } else if (state.phase === 'draw' && state.drawer === state.seat) renderDrawer();
    else if (state.phase === 'draw') {
      renderMask();
      say($('#g-who'), 'drawingNow', { n: state.drawer + 1 });
      strip($('#g-players'));
      renderFeed();
      renderGuessInput();
    } else if (state.phase === 'result') renderResult();
    else renderOver();
    tick();
  }

  function enterDraw() {
    show('draw');
    const root = $('.screen-draw');
    Object.assign(root.dataset, { game: 'guess', layout: GUESS_LAYOUT, seat: state.seat, phase: 'drawing' });
    const cv = $('.screen-draw .cv');
    Object.assign(cv.dataset, { seat: state.seat, join: '' });
    cv.style.setProperty('--ratio', 1);
    $('#draw-tag').hidden = false;
    for (const b of document.querySelectorAll('.tools button, .tools input')) b.disabled = false;
    mountPad(state.round, GUESS_LAYOUT, state.ops);
  }

  function onState(m) {
    const before = state;
    const newTurn = before?.round !== m.round;
    const changed = newTurn || before.phase !== m.phase;
    state = m;
    if (!before || (before.phase === 'over' && m.phase !== 'over')) {
      votes = null;
      voted = false;
      canRematch = true;
      blocked.clear();
      drawing = [];
      clearNotice();
    }
    if (newTurn) {
      feed = [];
      tenSaid = false;
      input.value = '';
      for (const b of $('#gp-words').children) b.disabled = false;
    }
    if (m.phase === 'result') {
      shown.load(m.ops);
      $('.screen-gresult .cv').dataset.seat = m.drawer;
      if (shown.ops.length) drawing = structuredClone(shown.ops);
    }
    const drawer = m.phase === 'draw' && m.drawer === m.seat;
    if (drawer) enterDraw();
    else {
      show(SCREENS[m.phase] ?? 'gwatch');
      if (m.phase === 'draw') {
        live.load(m.ops);
        $('.screen-gwatch .cv').dataset.seat = m.drawer;
      }
    }
    fitViewport();
    render();
    if (before && before.phase !== 'over') presence(before.players);
    if (!changed) return;
    if (m.phase === 'pick') announce(`${t('turnOf', { turn: m.turn, turns: m.turns })}. ${$('#gp-title').textContent}`);
    else if (drawer) announce(t('drawThis', { word: m.word?.[lang] ?? '' }));
    else if (m.phase === 'draw') {
      announce(`${t('drawingNow', { n: m.drawer + 1 })}. ${t('maskSay', { n: (m.mask?.[lang] ?? []).join(', ') })}`);
      // Máy có chuột thì gõ được ngay; trên điện thoại không tự bật bàn phím.
      if (matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
    } else if (m.phase === 'result') announce(m.word ? t('wordWas', { word: m.word[lang] }) : t('noWord'));
    else announce($('#go-winner').textContent);
  }

  function onPlayers(m) {
    if (!state || m.round !== state.round) return;
    const before = state.players;
    state.players = m.players;
    render();
    presence(before);
  }

  // Ai vừa rời hay mất kết nối; server có thể báo qua `guess.players` hoặc gộp vào `guess.state`.
  function presence(before) {
    const was = (seat) => before.find((p) => p.seat === seat)?.status;
    const gone = state.players.find((p) => p.status === 'left' && was(p.seat) !== 'left');
    const dropped = state.players.find((p) => p.status === 'offline' && was(p.seat) !== 'offline');
    if (gone) notify('playerLeft', { params: { n: gone.seat + 1 } });
    else if (dropped) notify('playerOffline', { params: { n: dropped.seat + 1 } });
  }

  function onSaid(m) {
    if (!state || m.round !== state.round) return;
    feed.push(m);
    if (state.phase !== 'draw') return;
    renderFeed();
    // Không đọc từng câu sai, chỉ đọc khi có người đúng hoặc mình gần đúng.
    if (m.result === 'right') announce(m.seat === state.seat ? t('youRight') : t('saidRight', { who: person(m.seat) }));
    else if (m.result === 'close' && m.seat === state.seat) announce(t('close'));
  }

  function tick() {
    if (!state) return;
    if (state.phase === 'over') {
      if (votes) renderRematch();
      return;
    }
    const s = secondsLeft();
    const el = $(`.screen-${screen()} .timer`);
    if (el) {
      el.querySelector('.timer-value').textContent = s;
      el.toggleAttribute('data-low', s <= 10);
    }
    if (state.phase !== 'draw') return;
    if (s <= 10 && s && !tenSaid) {
      tenSaid = true;
      announce(t('tenLeft'));
    }
    if (!s && state.drawer === state.seat) lockPad();
  }

  // Bàn phím điện thoại che phần dưới: co trang theo phần còn nhìn thấy, để tranh và ô nhập cùng hiện.
  function fitViewport() {
    const on = screen() === 'gwatch';
    const height = window.visualViewport?.height ?? innerHeight;
    document.body.toggleAttribute('data-short', on && height < 520);
    if (!on) return document.documentElement.style.removeProperty('--vvh');
    document.documentElement.style.setProperty('--vvh', `${height}px`);
    scrollTo(0, 0);
  }
  window.visualViewport?.addEventListener('resize', fitViewport);

  $('.g-form').onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text && state && net.send({ t: 'guess.say', round: state.round, text })) input.value = '';
    input.focus({ preventScroll: true });
  };
  // Bấm nút gửi không làm ô nhập mất focus, bàn phím không bị đóng.
  $('#g-send').onpointerdown = (e) => e.preventDefault();

  [...$('#gp-words').children].forEach((b, i) => {
    b.onclick = () => {
      if (!net.send({ t: 'guess.pick', round: state.round, i })) return;
      for (const other of $('#gp-words').children) other.disabled = true;
    };
  });

  const leave = () => {
    net.send({ t: 'room.leave' });
    goHome();
  };
  for (const b of document.querySelectorAll('.g-leave')) b.onclick = leave;
  $('#go-home').onclick = leave;
  $('#go-next').onclick = () => {
    net.send({ t: 'room.leave' });
    findNext();
  };
  $('#go-rematch').onclick = () => {
    if (!net.send({ t: 'rematch', round: state.round })) return;
    voted = true;
    renderRematch();
  };
  $('#gr-save').onclick = $('#go-save').onclick = () => savePng(drawing);

  return {
    state: onState,
    players: onPlayers,
    said: onSaid,
    set(m) { if (state && m.round === state.round) live.set(m.i, m.op); },
    trim(m) { if (state && m.round === state.round) live.trim(m.n); },
    sync(m) { if (state && m.round === state.round) live.load(m.ops); },
    rematch(m) {
      const first = !votes;
      votes = m.votes ? m : null;
      renderRematch();
      if (first && votes) announce(t('votes', { votes: m.votes, of: m.of, s: Math.max(0, Math.ceil((m.deadline - net.now()) / 1000)) }));
    },
    noRematch() {
      canRematch = false;
      votes = null;
      renderRematch();
    },
    render,
    tick,
    reset() {
      state = null;
      fitViewport();
    },
    get phase() { return state?.phase ?? null; },
  };
}
