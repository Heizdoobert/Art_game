// Khung "Trò chuyện & đoán" (docs/guess-mode.md, mục "Khung chat"): một phần tử duy nhất, chuyển theo màn của trận.
import { MAX_GUESS_LENGTH, REACTIONS } from '../shared/config.js';
import { say, t, lang } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const FACES = ['\u{1F44D}', '\u{1F602}', '\u{1F62E}', '❤️'].slice(0, REACTIONS);
const KEEP = 200;

export function badge(seat) {
  const i = make('i', { className: 'badge' });
  i.dataset.mark = seat;
  i.setAttribute('aria-hidden', 'true');
  return i;
}

export function createChat({ net, announce, person, nameButton, onMute }) {
  const root = $('#chat');
  const log = $('#g-feed');
  const input = $('#g-input');
  const newer = $('#chat-new');
  const opener = $('#chat-open');
  const drawScreen = $('.screen-draw');
  const muted = new Set();
  let history = []; // mục `guess.said`, thêm { result: 'turn', round } làm vạch ngăn lượt
  let state = null; // `guess.state` hoặc `escape.state` mới nhất; chế độ Thoát nạn không có `turns`: không vạch ngăn lượt
  let closed = false; // phòng không còn: không gửi được nữa
  let lastRound = null; // lượt của dòng cuối trong khung
  let drawnLang = null;
  let stick = true; // đang xem cuối khung
  let pending = []; // các câu vừa gửi, chưa được trả lời; server trả lời theo thứ tự nên câu bị từ chối là câu đầu
  let sentAt = 0;
  let popTimer;
  let errorTimer;
  let turnNo = {}; // round -> [lượt, tổng], giữ qua tải lại trang
  try { turnNo = JSON.parse(sessionStorage.getItem('turns')) ?? {}; } catch { /* chế độ riêng tư */ }

  input.maxLength = MAX_GUESS_LENGTH;
  const toEnd = () => {
    log.scrollTop = log.scrollHeight;
    stick = true;
    newer.hidden = true;
  };
  log.addEventListener('scroll', () => {
    stick = log.scrollHeight - log.scrollTop - log.clientHeight < 12;
    if (stick) newer.hidden = true;
  });
  // Dải thu gọn của người vẽ luôn hiện tin mới nhất.
  const compact = () => !drawScreen.hasAttribute('data-chat') && Boolean(opener.offsetParent);
  new ResizeObserver(() => { if (stick || compact()) toEnd(); }).observe(log);
  newer.onclick = () => {
    toEnd();
    log.focus({ preventScroll: true });
  };

  function divider(round) {
    const n = turnNo[round];
    return make('li', { className: 'turn', textContent: n ? t('turnOf', { turn: n[0], turns: n[1] }) : t('pastTurn') });
  }

  // Tên người gửi là nút ẩn/hiện tin của người đó; của mình thì không.
  function sender(seat) {
    const own = seat === state.seat;
    const el = make(own ? 'span' : 'button', { className: 'who' });
    el.append(badge(seat), make('b', { textContent: own ? t('you') : person(seat) }));
    if (!own) {
      el.type = 'button';
      nameButton(el, seat);
    }
    return el;
  }

  function line(m) {
    const li = make('li', { className: 'msg' });
    li.dataset.result = m.result;
    if (m.seat === state.seat) li.dataset.me = '';
    if (m.aside) li.dataset.aside = '';
    if (m.result === 'react') {
      const face = make('span', { className: 'face', textContent: FACES[m.i] ?? '' });
      face.setAttribute('role', 'img');
      face.setAttribute('aria-label', t(`react.${m.i}`));
      li.append(badge(m.seat), make('b', { textContent: m.seat === state.seat ? t('you') : person(m.seat) }), face);
      return li;
    }
    const bubble = make('p', { className: 'bubble' });
    // Câu riêng của người biết đáp án: hết lượt thì cả phòng đều thấy.
    const secret = m.round === state.round && ['pick', 'draw'].includes(state.phase);
    const tag = m.aside ? (secret ? 'asideTag' : 'openedTag') : m.result === 'right' ? 'rightTag' : m.result === 'close' ? 'closeTag' : null;
    if (tag) bubble.append(make('span', { className: 'tag-line', textContent: t(tag) }), ' ');
    // Chữ người chơi gõ chỉ đi qua textContent, không qua bộ dịch.
    if (m.text !== undefined) {
      if (m.result === 'wrong') {
        const mark = make('span', { className: 'miss', textContent: '✕ ' });
        mark.setAttribute('aria-hidden', 'true');
        bubble.append(mark);
      }
      bubble.append(make('span', { textContent: m.text }));
    } else {
      const key = { right: 'saidRight', close: 'saidClose', wrong: 'saidWrong' }[m.result];
      if (key) bubble.append(make('span', { className: 'quietly', textContent: t(key, { who: person(m.seat) }) }));
    }
    li.append(sender(m.seat), bubble);
    return li;
  }

  function put(m) {
    if (m.round !== lastRound && state.turns) log.append(divider(m.round));
    lastRound = m.round;
    if (m.result !== 'turn' && !muted.has(m.seat)) log.append(line(m));
  }

  function redraw() {
    if (!state) return;
    const [was, top] = [stick, log.scrollTop];
    lastRound = null;
    log.replaceChildren();
    history.forEach(put);
    drawnLang = lang;
    if (was) toEnd();
    else log.scrollTop = top;
  }

  function add(m) {
    history.push(m);
    if (!state) return;
    if (history.length > KEEP) {
      history.splice(0, KEEP / 4);
      redraw();
    } else put(m);
    if (stick || m.seat === state.seat || compact()) toEnd();
    else if (m.result !== 'turn' && !muted.has(m.seat)) newer.hidden = false;
  }

  function pop(m) {
    const el = $('#chat-pop');
    el.replaceChildren(badge(m.seat), FACES[m.i] ?? '');
    el.hidden = false;
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { el.hidden = true; }, 1600);
  }

  // --- Trạng thái ô nhập ---

  function hints() {
    const me = state.players.find((p) => p.seat === state.seat);
    const drawing = state.phase === 'draw';
    const aside = drawing && (state.drawer === state.seat || me?.status === 'solved');
    const key = closed ? 'hintClosed' : aside ? 'hintAside' : drawing ? 'hintGuess' : 'hintChat';
    input.placeholder = t(key);
    for (const el of root.querySelectorAll('input, .g-form button, .chat-react button')) el.disabled = closed;
    $('#chat-note').textContent = aside ? t('asideNote') : '';
    root.toggleAttribute('data-aside', aside);
    $('#chat-muted').textContent = muted.size ? t('mutedNow', { who: [...muted].map(person).join(', ') }) : t(state.isPrivate ? 'muteHint' : 'personHint');
  }

  function toggle(seat) {
    const focused = root.contains(document.activeElement);
    muted.delete(seat) || muted.add(seat);
    redraw();
    hints();
    onMute();
    if (focused) (log.querySelector(`[data-mute="${seat}"]`) ?? input).focus({ preventScroll: true });
  }

  // --- Khung đầy đủ của người vẽ trên điện thoại ---

  function open(on) {
    const changed = drawScreen.hasAttribute('data-chat') !== on;
    drawScreen.toggleAttribute('data-chat', on);
    opener.setAttribute('aria-expanded', String(on));
    place();
    if (changed) toEnd();
    shut();
  }
  function shut() {
    log.inert = compact();
  }
  addEventListener('resize', shut);
  // Phủ từ mép trên khay công cụ trở xuống, tranh giữ nguyên chỗ để vẫn vẽ được.
  function place() {
    const stage = $('.screen-draw .stage');
    if (drawScreen.hasAttribute('data-chat')) drawScreen.style.setProperty('--chat-top', `${stage.offsetTop + stage.offsetHeight}px`);
  }
  new ResizeObserver(place).observe($('.screen-draw .stage'));
  opener.onclick = () => {
    open(true);
    // Máy có chuột gõ được ngay; điện thoại không tự bật bàn phím.
    (matchMedia('(pointer: fine)').matches ? input : $('#chat-close')).focus({ preventScroll: true });
  };
  $('#chat-close').onclick = () => {
    open(false);
    opener.focus({ preventScroll: true });
  };
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawScreen.hasAttribute('data-chat')) $('#chat-close').click();
  });

  // --- Gửi ---

  $('.g-form').onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim().normalize('NFC');
    if (text && state && net.send({ t: 'guess.say', round: state.round, text })) {
      pending = [...pending.filter((p) => Date.now() - p.at < 3000), { text, at: Date.now() }];
      sentAt = Date.now();
      input.value = '';
      clearTimeout(errorTimer);
      $('#chat-error').hidden = true;
      toEnd();
    }
    input.focus({ preventScroll: true });
  };
  // Bấm nút không làm ô nhập mất focus, bàn phím không bị đóng.
  $('#g-send').onpointerdown = (e) => e.preventDefault();
  FACES.forEach((face, i) => {
    const b = make('button', { type: 'button', className: 'btn quiet', textContent: face });
    say(b, `react.${i}`, null, 'i18nLabel');
    b.onpointerdown = (e) => e.preventDefault();
    b.onclick = () => state && net.send({ t: 'guess.react', round: state.round, i });
    $('#chat-faces').append(b);
  });

  return {
    muted: (seat) => muted.has(seat),
    toggle,
    // Đang gõ: phải hỏi trước khi đổi màn, vì ẩn màn cũ làm ô nhập mất focus.
    get typing() { return document.activeElement === input; },
    // Gọi sau khi màn đã đổi, và mỗi khi trạng thái, ngôn ngữ thay đổi.
    update(next, screen, { typing = false, isClosed = false } = {}) {
      const newTurn = state?.round !== next.round;
      const moved = newTurn || state.phase !== next.phase;
      state = next;
      closed = isClosed;
      const slot = $(`.screen-${screen} .chat-slot`);
      if (slot && root.parentElement !== slot) {
        const [was, top] = [stick, log.scrollTop];
        slot.append(root);
        if (was || compact()) toEnd();
        else log.scrollTop = top;
      }
      if (moved) open(false);
      else shut();
      if (next.turns && next.phase !== 'over') {
        turnNo[next.round] = [next.turn, next.turns];
        try { sessionStorage.setItem('turns', JSON.stringify(turnNo)); } catch { /* chế độ riêng tư */ }
      }
      if (drawnLang !== lang || (moved && history.some((m) => m.aside))) redraw();
      say($('#chat-title'), next.turns ? 'chatTitle' : 'chatPlain');
      say(input, next.turns ? 'chatInput' : 'hintChat', null, 'i18nLabel');
      if (newTurn && next.turns && history.at(-1)?.round !== next.round) add({ result: 'turn', round: next.round });
      hints();
      if (typing) input.focus({ preventScroll: true });
    },
    said(m) {
      if (m.seat === state?.seat) pending.splice(0, 1 + pending.findIndex((p) => p.text === m.text));
      add(m);
      if (!state || muted.has(m.seat)) return;
      if (m.result === 'react') pop(m);
      // Không đọc từng câu, chỉ đọc khi có người đúng hoặc mình gần đúng.
      if (m.result === 'right') announce(m.seat === state.seat ? t('youRight') : t('saidRight', { who: person(m.seat) }));
      else if (m.result === 'close' && m.seat === state.seat) announce(t('close'));
    },
    // Lịch sử server gửi lại sau khi nối lại, thay cho bản đang có.
    feed(items) {
      history = [...items];
      if (state?.turns && history.at(-1)?.round !== state.round) history.push({ result: 'turn', round: state.round });
      stick = true;
      redraw();
    },
    // Câu bị từ chối: trả chữ về ô nhập. false = lỗi không phải của khung chat.
    refused(code) {
      // Nhiều lỗi rate_limited liên tiếp đều thuộc khung chat, không đẩy ra thanh thông báo.
      if (code !== 'not_allowed' && !(code === 'rate_limited' && sentAt > Date.now() - 3000)) return false;
      const lost = pending.shift();
      if (lost && !input.value) input.value = lost.text;
      const box = $('#chat-error');
      say(box, `error.${code}`);
      box.hidden = false;
      clearTimeout(errorTimer);
      errorTimer = setTimeout(() => { box.hidden = true; }, 5000);
      announce(box.textContent);
      if (!drawScreen.hasAttribute('data-chat') && root.closest('.screen-draw')) open(true);
      return true;
    },
    // Trận mới hoặc rời trận.
    reset() {
      state = null;
      history = [];
      muted.clear();
      pending = [];
      closed = false;
      drawnLang = null;
      stick = true;
      input.value = '';
      log.replaceChildren();
      newer.hidden = true;
      $('#chat-pop').hidden = true;
      $('#chat-error').hidden = true;
      open(false);
    },
  };
}
