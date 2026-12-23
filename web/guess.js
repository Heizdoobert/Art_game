// Chế độ Vẽ & đoán (docs/guess-mode.md): chọn từ, đoán, kết quả lượt, xếp hạng. Người vẽ dùng lại màn vẽ.
import { GAME_NAME, GUESS_HINTS, GUESS_HINT_MS, GUESS_LAYOUT } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { cleanOps, setOp } from '../shared/ops.js';
import { drawPiece } from '../shared/render.js';
import { badge, createChat } from './chat.js';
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

export function createGuess({ net, show, screen, notify, announce, clearNotice, mountPad, lockPad, goHome, findNext, askLeave, leaveServer, copyInvite }) {
  let state = null; // `guess.state` mới nhất, players được guess.players cập nhật
  let votes = null;
  let voted = false;
  let canRematch = true;
  let tenSaid = false;
  let drawing = []; // tranh của lượt gần nhất, để tải về sau khi đã sang lượt khác
  const blocked = new Set();

  const live = createViewer($('#g-view'));
  const shown = createViewer($('#gr-view'));
  let closed = false; // phòng không còn, không chơi lại được nữa
  // Biệt danh, hoặc "Người 3". Hai người trùng tên thì thêm số ghế.
  const person = (seat) => {
    const name = state?.players[seat]?.name;
    if (!name) return t('person', { n: seat + 1 });
    return state.players.some((p) => p.seat !== seat && p.name === name) ? `${name} (${seat + 1})` : name;
  };
  const chat = createChat({ net, announce, person, nameButton, onMute: () => render() });

  const me = () => state.players.find((p) => p.seat === state.seat);
  const secondsLeft = () => Math.max(0, Math.ceil((state.endsAt - net.now()) / 1000));

  // Phòng bạn bè: nút bật/tắt. Phòng người lạ: mở hộp thoại ẩn tin hoặc chặn.
  function nameButton(el, seat) {
    el.dataset.mute = seat;
    el.setAttribute('aria-label', t(state.isPrivate ? 'muteLabel' : 'personLabel', { who: person(seat) }));
    if (state.isPrivate) el.setAttribute('aria-pressed', String(chat.muted(seat)));
    else el.setAttribute('aria-haspopup', 'dialog');
    el.onclick = () => onPerson(seat);
  }

  // Một dòng người chơi; chạm tên người khác để ẩn/hiện tin của họ.
  function item(p, detail) {
    const li = make('li');
    const own = p.seat === state.seat;
    const hidden = chat.muted(p.seat);
    Object.assign(li.dataset, { status: p.status });
    if (own) li.dataset.me = '';
    if (hidden) li.dataset.muted = '';
    const who = make(own ? 'span' : 'button', { className: 'who' });
    who.append(badge(p.seat), make('b', { textContent: person(p.seat) }));
    if (!own) {
      who.type = 'button';
      nameButton(who, p.seat);
    }
    li.append(who, make('span', { className: 'detail', textContent: [...detail, blocked.has(p.seat) ? t('blockedShort') : hidden && t('mutedShort')].filter(Boolean).join(' · ') }));
    return li;
  }

  // Chạm tên. Phòng bạn bè: ẩn/hiện tin ngay. Phòng người lạ: hỏi ẩn tin hay chặn, ở mọi pha.
  let chosen = null; // { seat, round }
  const dialog = $('#person');
  function onPerson(seat) {
    if (state.isPrivate) return chat.toggle(seat);
    chosen = { seat, round: state.round };
    $('#person-name').textContent = person(seat);
    say($('#person-mute'), chat.muted(seat) ? 'unmute' : 'mute');
    say($('#person-block'), blocked.has(seat) ? 'blockedShort' : 'blockPlayer');
    $('#person-block').disabled = blocked.has(seat);
    dialog.returnValue = '';
    dialog.showModal();
  }
  dialog.onclose = () => {
    if (!state || !chosen) return;
    const { seat, round } = chosen;
    if (dialog.returnValue === 'block' && net.send({ t: 'guess.block', round, seat })) {
      blocked.add(seat);
      notify('blockedGuess');
      if (chat.muted(seat)) render();
      else chat.toggle(seat);
    } else if (dialog.returnValue === 'mute') chat.toggle(seat);
    // Nút tên có thể đã được vẽ lại trong lúc hộp thoại mở.
    if (document.activeElement === document.body || dialog.contains(document.activeElement)) $(`.screen-${screen()} [data-mute="${seat}"]`)?.focus({ preventScroll: true });
  };

  // Vẽ lại danh sách mà không làm mất focus bàn phím.
  function fill(list, items) {
    const seat = list.contains(document.activeElement) && document.activeElement.dataset.mute;
    list.replaceChildren(...items);
    if (seat) list.querySelector(`[data-mute="${seat}"]`)?.focus({ preventScroll: true });
  }

  const mine = (p) => p.seat === state.seat && t('youShort');
  const statusText = (p) => p.status !== 'guessing' && t(`gstatus.${p.status}`);
  const strip = (list) => fill(list, state.players.map((p) => item(p, [mine(p), t('points', { n: p.score }), statusText(p)])));

  // --- Gợi ý ---

  let fresh = new Set(); // số thứ tự các chữ vừa hiện, để làm nổi một lần
  const given = () => new Map(state.hint?.[lang] ?? []);
  const topic = () => (state.hint?.topic ? t(`topic.${state.hint.topic}`) : '');

  function letter(i, ch) {
    const el = make('i', { className: 'given', textContent: ch });
    if (fresh.has(i)) el.classList.add('new');
    return el;
  }

  function hintTick() {
    const step = state.hint?.step ?? GUESS_HINTS;
    const s = Math.max(1, Math.ceil((state.startsAt + (step + 1) * GUESS_HINT_MS - net.now()) / 1000));
    for (const el of document.querySelectorAll('.g-hint .next')) el.textContent = step < GUESS_HINTS ? t('nextHint', { s }) : '';
  }

  function renderHint() {
    for (const el of document.querySelectorAll('.g-hint')) {
      el.hidden = state.phase !== 'draw';
      el.firstElementChild.textContent = topic();
      el.firstElementChild.classList.toggle('new', fresh.has('topic'));
    }
    hintTick();
  }

  function onHint(m) {
    if (!state || m.round !== state.round || state.phase !== 'draw') return;
    const before = state.hint;
    state.hint = m.hint;
    const letters = m.hint[lang].filter(([i]) => !before?.[lang].some(([j]) => i === j));
    fresh = new Set(letters.map(([i]) => i));
    if (!before?.topic) fresh.add('topic');
    render();
    fresh = new Set();
    announce([!before?.topic && t('topicSay', { topic: topic() }),
      letters.length && t('letterSay', { list: letters.map(([i, ch]) => `${i + 1}: ${ch}`).join(', ') })].filter(Boolean).join(' '));
  }

  // Số chữ cái từng tiếng: ô gạch cho mắt, câu đọc được cho trình đọc màn hình.
  function renderMask() {
    const counts = state.mask?.[lang] ?? [];
    const el = $('#g-mask');
    const boxes = make('span', { className: 'blanks' });
    const shownLetters = given();
    let at = 0;
    for (const n of counts) {
      const word = make('span');
      for (let k = 0; k < n; k++, at++) word.append(shownLetters.has(at) ? letter(at, shownLetters.get(at)) : make('i'));
      boxes.append(word, ' ');
    }
    boxes.setAttribute('aria-hidden', 'true');
    el.replaceChildren(boxes, make('small', { textContent: ` (${counts.join(' + ')})` }), make('span', { className: 'sr', textContent: [t('maskSay', { n: counts.join(', ') }),
      shownLetters.size && t('letterSay', { list: [...shownLetters].map(([i, ch]) => `${i + 1}: ${ch}`).join(', ') })].filter(Boolean).join('. ') }));
    el.classList.toggle('long', counts.reduce((a, n) => a + n + 1, 0) > 14);
  }

  function renderResult() {
    const word = state.word;
    $('#gr-word').textContent = word ? word[lang] : t('noWord');
    const other = $('#gr-other');
    other.textContent = word ? word[lang === 'vi' ? 'en' : 'vi'] : '';
    other.lang = lang === 'vi' ? 'en' : 'vi';
    say($('#gr-by'), state.drawer === state.seat ? 'youDrew' : 'drewBy', { who: person(state.drawer ?? 0) });
    $('#gr-save').hidden = !drawing.length;
    fill($('#gr-players'), state.players.map((p) => item(p, [mine(p), `+${p.gained}`, t('points', { n: p.score }), p.status === 'left' && t('gstatus.left')])));
  }

  function renderOver() {
    const ranked = [...state.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
    const rankOf = (p) => 1 + ranked.filter((q) => q.score > p.score).length;
    const first = ranked.filter((p) => rankOf(p) === 1);
    $('#go-winner').textContent = first.length > 1 ? t('tie', { n: first[0]?.score ?? 0 })
      : first[0]?.seat === state.seat ? t('youWin') : t('wins', { who: person(first[0]?.seat ?? 0) });
    fill($('#go-ranks'), ranked.map((p) => {
      const li = item(p, [mine(p), t('points', { n: p.score }), p.status === 'left' && t('gstatus.left')]);
      li.prepend(make('em', { textContent: rankOf(p) }));
      return li;
    }));
    $('#go-save').hidden = !drawing.length;
    renderRematch();
  }

  function renderRematch() {
    // Phòng riêng còn mở: bạn bè vẫn vào được, nên một mình cũng để sẵn nút.
    const enough = state.isPrivate || state.players.filter((p) => p.status !== 'left').length >= 2;
    $('#go-next').hidden = state.isPrivate;
    $('#go-invite').hidden = !state.isPrivate || closed;
    $('#go-rematch').hidden = !canRematch || !enough;
    $('#go-rematch').disabled = voted;
    say($('#go-rematch'), voted ? 'voted' : 'rematch');
    $('#go-votes').hidden = !votes || !canRematch;
    if (votes) say($('#go-votes'), 'votes', { votes: votes.votes, of: votes.of, s: Math.max(0, Math.ceil((votes.deadline - net.now()) / 1000)) });
  }

  function renderDrawer() {
    const word = state.word?.[lang] ?? '';
    const prompt = $('#prompt');
    // Chữ đã lộ cho người đoán được đóng khung.
    let at = 0;
    const shownLetters = given();
    prompt.replaceChildren(...[...word.normalize('NFC')].map((ch) =>
      (/[\p{L}\p{N}]/u.test(ch) && shownLetters.has(at++) ? letter(at - 1, ch) : ch)));
    prompt.classList.toggle('long', word.length > 22);
    say($('#draw-tag'), 'yourTurn');
    strip($('.peers'));
    const solved = state.players.filter((p) => p.status === 'solved').length;
    say($('#wait'), solved ? 'solvedCount' : 'nobodyYet', { n: solved });
  }

  // Vẽ lại phần chữ và danh sách của màn đang hiện; dùng khi có thay đổi và khi đổi ngôn ngữ.
  function render(typing) {
    if (!state) return;
    const turn = { turn: state.turn, turns: state.turns };
    for (const el of document.querySelectorAll('.g-turn')) say(el, 'turnOf', turn);
    if (state.phase === 'pick') {
      const choosing = state.drawer === state.seat && state.choices;
      say($('#gp-title'), choosing ? 'pickWord' : 'choosing', { who: person(state.drawer) });
      for (const [i, b] of [...$('#gp-words').children].entries()) b.textContent = state.choices?.[i]?.[lang] ?? '';
      $('#gp-words').hidden = !choosing;
      strip($('#gp-players'));
    } else if (state.phase === 'draw' && state.drawer === state.seat) renderDrawer();
    else if (state.phase === 'draw') {
      renderMask();
      say($('#g-who'), 'drawingNow', { who: person(state.drawer) });
      strip($('#g-players'));
    } else if (state.phase === 'result') renderResult();
    else renderOver();
    renderHint();
    chat.update(state, screen(), { typing: typing === true, isClosed: closed });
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
    const typing = chat.typing;
    state = m;
    if (!before || (before.phase === 'over' && m.phase !== 'over')) {
      closed = false;
      if (before) chat.reset();
      votes = null;
      voted = false;
      canRematch = true;
      blocked.clear();
      drawing = [];
      clearNotice();
    }
    if (newTurn) {
      tenSaid = false;
      for (const b of $('#gp-words').children) b.disabled = false;
    }
    if (m.phase === 'over') { // còn bỏ phiếu thì server gửi `rematch` ngay sau
      votes = null;
      voted = false;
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
    render(typing);
    fitViewport();
    if (before && before.phase !== 'over') presence(before.players);
    if (!changed) return;
    if (m.phase === 'pick') announce(`${t('turnOf', { turn: m.turn, turns: m.turns })}. ${$('#gp-title').textContent}`);
    else if (drawer) announce(t('drawThis', { word: m.word?.[lang] ?? '' }));
    else if (m.phase === 'draw') {
      announce(`${t('drawingNow', { who: person(m.drawer) })}. ${t('maskSay', { n: (m.mask?.[lang] ?? []).join(', ') })}`);
      // Máy có chuột thì gõ được ngay; trên điện thoại không tự bật bàn phím.
      if (matchMedia('(pointer: fine)').matches) $('#g-input').focus({ preventScroll: true });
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
    const joined = state.players.find((p) => p.status !== 'left' && [undefined, 'left'].includes(was(p.seat)));
    if (gone) notify('playerLeft', { ms: 5000, params: { who: person(gone.seat) } });
    else if (dropped) notify('playerOffline', { ms: 5000, params: { who: person(dropped.seat) } });
    else if (joined) notify('playerJoined', { ms: 5000, params: { who: person(joined.seat) } });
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
    hintTick();
    if (s <= 10 && s && !tenSaid) {
      tenSaid = true;
      announce(t('tenLeft'));
    }
    if (!s && state.drawer === state.seat) lockPad();
  }

  // Bàn phím điện thoại che phần dưới: co trang theo phần còn nhìn thấy, để khung chat và ô nhập cùng hiện.
  function fitViewport() {
    const on = Boolean(state);
    const height = window.visualViewport?.height ?? innerHeight;
    // Màn đoán luôn gọn khi thấp; màn khác chỉ gọn khi đang gõ.
    const short = on && height < 520 && (screen() === 'gwatch' || chat.typing);
    document.body.toggleAttribute('data-match', on);
    document.body.toggleAttribute('data-short', short);
    if (!on) return document.documentElement.style.removeProperty('--vvh');
    document.documentElement.style.setProperty('--vvh', `${height}px`);
    scrollTo(0, 0);
  }
  window.visualViewport?.addEventListener('resize', fitViewport);
  $('#g-input').addEventListener('focus', fitViewport);
  // Chờ cú chạm xong rồi mới dựng lại bố cục, kẻo nút vừa bấm chạy đi chỗ khác.
  $('#g-input').addEventListener('blur', () => setTimeout(fitViewport, 250));

  [...$('#gp-words').children].forEach((b, i) => {
    b.onclick = () => {
      if (!net.send({ t: 'guess.pick', round: state.round, i })) return;
      for (const other of $('#gp-words').children) other.disabled = true;
    };
  });

  const roomPath = () => (state.code ? `/r/${state.code}` : location.pathname);
  const leave = () => {
    const back = state?.isPrivate && !closed && roomPath();
    leaveServer();
    if (back) goHome('leftRoom', { link: back + location.search, linkText: 'backToRoom' });
    else goHome();
  };
  for (const b of document.querySelectorAll('.g-leave')) b.onclick = () => askLeave(state.isPrivate ? 'leavePrivate' : 'leaveStrangers', leave);
  $('#go-invite').onclick = () => copyInvite(location.origin + roomPath());
  $('#go-home').onclick = leave;
  $('#go-next').onclick = () => {
    leaveServer();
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
    hint: onHint,
    said(m) { if (state) chat.said(m); },
    feed(m) { if (state) chat.feed(m.items); },
    refused: (code) => Boolean(state) && chat.refused(code),
    set(m) { if (state && m.round === state.round) live.set(m.i, m.op); },
    trim(m) { if (state && m.round === state.round) live.trim(m.n); },
    sync(m) { if (state && m.round === state.round) live.load(m.ops); },
    rematch(m) {
      const first = !votes;
      votes = m.votes ? m : null;
      const cleared = !votes && (voted || !first);
      if (!votes) voted = false; // hết giờ mà không đủ phiếu: bỏ phiếu lại được
      renderRematch();
      if (cleared) notify('voteCleared');
      if (first && votes) announce(t('votes', { votes: m.votes, of: m.of, s: Math.max(0, Math.ceil((m.deadline - net.now()) / 1000)) }));
    },
    noRematch() {
      canRematch = false;
      votes = null;
      closed = true;
      render();
    },
    render,
    tick,
    reset() {
      state = null;
      dialog.close();
      for (const el of document.querySelectorAll('.g-hint')) el.hidden = true;
      chat.reset();
      fitViewport();
    },
    get phase() { return state?.phase ?? null; },
  };
}
