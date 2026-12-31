// Chế độ Thoát nạn (docs/escape-mode.md): trang đầu, màn chơi, xếp hạng, và vòng chơi một mình không cần server.
import { ESCAPE_LIVES, ESCAPE_READY_MS, ESCAPE_RESULT_MS } from '../shared/config.js';
import { begin, feed, limitAt, newPlayer, ranked, settle, turnAt } from '../shared/escape.js';
import { LEVELS, judge } from '../shared/levels.js';
import { say, t } from './i18n.js';
import { SCENES, drawHero } from './scenes.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const FRIENDS = [0, 500, 1200, 2500, 4500, 7000]; // điểm cao nhất cần có để gặp từng nhân vật
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'ok', Enter: 'ok' };
const BEST = 'escape-best';
const CLEARED = 'escape-levels'; // số màn cao nhất đã qua
const HARD_HOW = ['umbrella', 'shark', 'boat', 'wire', 'window', 'pigeons']; // bản khó đổi luật, cần câu lệnh riêng
const met = (score) => FRIENDS.findLastIndex((from) => score >= from);

// Vẽ lại toàn bộ khung theo đơn vị riêng w x h, đúng mật độ điểm ảnh.
function paint(canvas, w, h, draw) {
  const rect = canvas.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  const [width, height] = [Math.round(rect.width * dpr), Math.round(rect.height * dpr)];
  if (!width || !height) return;
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const ctx = canvas.getContext('2d');
  const k = Math.min(width / w, height / h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(k, 0, 0, k, (width - w * k) / 2, (height - h * k) / 2);
  draw(ctx);
}

export function createEscape({ net, people, show, screen, notify, announce, clearNotice, goHome, findNext, askLeave, leaveServer, copyInvite }) {
  const { chat, person, item, fill } = people;
  const root = $('.screen-eplay');
  const canvas = $('#e-canvas');
  const cast = $('#e-cast');
  const leaving = $('#leave');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const mouse = matchMedia('(pointer: fine)');

  // Cache các node dùng trong loop (~60fps), tránh querySelector mỗi khung hình.
  const timerEl = root.querySelector('.timer-value');
  const bar = $('#e-bar');

  let state = null; // `escape.state` mới nhất; chơi một mình thì tự tạo, `round` là null
  let run = null; // chơi một mình: { seed, turn, me, timer, waiting }, theo màn thì thêm { level, results }
  let play = null; // ván dở của lượt này, từ begin()
  let base = 0; // performance.now() lúc startsAt
  let stopped = null; // hết lượt mà ván chơi ké còn dở: đứng hình ở mốc này
  let reading = true;
  let lifeUp = false;
  let frame = null;

  let votes = null;
  let voted = false;
  let canRematch = true;
  let closed = false; // phòng không còn, không chơi lại được nữa
  let ending = null; // { record, friend } của màn xếp hạng

  let best = 0;
  try { best = Math.max(0, Math.floor(Number(localStorage.getItem(BEST)))) || 0; } catch { /* chế độ riêng tư */ }

  let cleared = 0;
  try { cleared = Math.min(LEVELS.length, Math.max(0, Math.floor(Number(localStorage.getItem(CLEARED))))) || 0; } catch { /* chế độ riêng tư */ }

  const how = (id) => t(play?.hard && HARD_HOW.includes(id) ? `lvHow.${id}` : `how.${id}`);
  const me = () => state.players.find((p) => p.seat === state.seat);
  const alive = () => me().out === null;
  const clock = () => performance.now() - base;
  const left = (at) => Math.max(0, Math.ceil((at - net.now()) / 1000));

  // --- Trang đầu ---

  function drawCast() {
    const { width, height } = cast.getBoundingClientRect();
    const across = height > width * 0.5 ? 3 : 6;
    const newest = met(best);
    paint(cast, across * 175 + 20, (6 / across) * 245 + 15, (ctx) => FRIENDS.forEach((_, i) => {
      ctx.save();
      ctx.translate(97 + 175 * (i % across), 235 + 245 * Math.floor(i / across));
      drawHero(ctx, i, i > newest ? 'locked' : i === newest ? 'happy' : 'calm');
      ctx.restore();
    }));
  }
  new ResizeObserver(drawCast).observe(cast);

  function renderHome(on) {
    $('.screen-home').toggleAttribute('data-escape', on);
    $('.screen-home .hero').hidden = on;
    cast.hidden = $('#e-best').hidden = !on;
    const campaign = $('#e-campaign');
    if (campaign) campaign.hidden = !on;
    const next = met(best) + 1;
    say(cast, 'escCast', { n: next, of: FRIENDS.length }, 'i18nLabel');
    say($('#e-best-score'), best ? 'escBest' : '', { n: best });
    if (next < FRIENDS.length) say($('#e-best-next'), 'escNext', { n: FRIENDS[next] - best });
    else say($('#e-best-next'), 'escAll');
    if (on) drawCast();
  }

  // --- Vòng chơi một mình: tự làm phần việc của server ---

  function emit(phase, status, extra = {}) {
    const now = Date.now();
    onState({ round: null, turn: run.turn, seat: 0, phase, startsAt: now, endsAt: now, isPrivate: false, players: [{ seat: 0, ...run.me, status }], ...extra });
  }

  function soloTurn() {
    run.waiting = document.hidden || leaving.open;
    if (run.waiting) return;
    const { challenge, seed, limit, hard } = run.level ? run.level.steps[run.turn - 1] : turnAt(run.seed, run.turn);
    const startsAt = Date.now() + ESCAPE_READY_MS;
    run.me.gained = 0;
    play = null; // chơi lại lượt dở thì cũng bắt đầu từ phần đọc lệnh
    emit('play', 'playing', { challenge, seed, hard, startsAt, endsAt: startsAt + limit });
  }

  function soloDone() {
    const win = play.done === 'win';
    if (run.level) return levelDone(win);
    settle(run.me, run.turn, win, play.at, play.limit);
    emit('result', run.me.out !== null ? 'out' : win ? 'safe' : 'hit', { challenge: play.challenge, endsAt: Date.now() + ESCAPE_RESULT_MS });
    run.timer = setTimeout(() => {
      if (run.me.out !== null) return emit('over', 'out');
      run.turn++;
      soloTurn();
    }, ESCAPE_RESULT_MS);
  }

  // --- 30 màn: một chuỗi cố định, được hỏng `spare` lần ---

  function levelDone(win) {
    run.me.gained = win ? 100 : 0;
    run.results.push(win);
    const end = judge(run.level, run.results);
    if (end === 'win' && run.level.id > cleared) {
      cleared = run.level.id;
      try { localStorage.setItem(CLEARED, String(cleared)); } catch { /* chế độ riêng tư */ }
    }
    emit('result', win ? 'safe' : 'hit', { challenge: play.challenge, endsAt: Date.now() + ESCAPE_RESULT_MS });
    run.timer = setTimeout(() => {
      if (end) return emit('over', end === 'win' ? 'safe' : 'out');
      run.turn++;
      soloTurn();
    }, ESCAPE_RESULT_MS);
  }

  function startLevel(level) {
    start({ level, results: [] });
  }

  // Dựng một lần; lần sau chỉ cập nhật khóa mở.
  let grid = null;
  function buildLevels(section) {
    const title = make('h1', { className: 'title', tabIndex: -1 });
    say(title, 'lvTitle');
    const sum = make('p', { className: 'g-meta', id: 'lv-sum' });
    grid = make('ol', { className: 'lv-grid' });
    grid.append(...LEVELS.map((level) => {
      const li = make('li');
      li.append(make('button', { type: 'button', className: 'btn quiet', textContent: level.id, onclick: () => startLevel(level) }));
      return li;
    }));
    const back = make('button', { type: 'button', className: 'btn quiet', onclick: () => goHome() });
    say(back, 'home');
    const dock = make('div', { className: 'dock' });
    dock.append(back);
    section.append(title, sum, grid, dock);
  }

  function levels() {
    const section = $('.screen-elevels');
    if (!section) return;
    stop();
    if (!grid) buildLevels(section);
    say($('#lv-sum'), 'lvProgress', { n: cleared, of: LEVELS.length });
    grid.querySelectorAll('button').forEach((button, i) => {
      button.disabled = i > cleared;
      button.toggleAttribute('data-done', i < cleared);
      say(button, i < cleared ? 'lvDone' : i > cleared ? 'lvLocked' : 'lvOpen', { n: i + 1 }, 'i18nLabel');
    });
    show('elevels');
  }

  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(run?.timer);
    state = run = play = votes = null;
    document.body.toggleAttribute('data-solo', false);
  }

  // Ẩn trang hay đang hỏi rời trận: bỏ lượt dở, quay lại thì chơi lại đúng lượt đó, không mất mạng.
  function pause() {
    if (run && state.phase === 'play' && !play.done) run.waiting = true;
  }
  function resume() {
    if (run?.waiting && !leaving.open) soloTurn();
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()));
  leaving.addEventListener('close', resume);

  function solo() {
    start({ seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  }
  function start(mode) {
    clearNotice();
    clearTimeout(run?.timer);
    state = null;
    run = { ...mode, turn: 1, me: newPlayer(), timer: null, waiting: false };
    document.body.toggleAttribute('data-solo', true);
    soloTurn();
  }

  // --- Thao tác ---

  let hand = null; // chỗ đang nhấn [x, y], kể cả khi khung còn che
  let pointer = null;
  let holding = false; // đang giữ phím ok
  let keys = false; // đang dùng bàn phím: vẽ khung chọn

  function act(e) {
    if (!play || play.done || state.phase !== 'play' || run?.waiting) return;
    const now = clock();
    if (now < 0) return;
    if (reading) open(e);
    feed(play, { ...e, t: now });
    if (play.done) finish();
  }

  // Khung mở: tay hay phím đang giữ sẵn thì tính là vừa nhấn.
  // Nếu chính cú nhấn đó mở khung (`first`) thì không tính thêm lần nữa: một lần nhấn là một sự kiện.
  function open(first) {
    reading = false;
    if (hand && first.k !== 'down') feed(play, { k: 'down', x: hand[0], y: hand[1], t: 0 });
    // Chỉ ong cần giữ; ở thử thách khác, phím giữ sẵn sẽ chọn bừa.
    else if (holding && first.key !== 'ok' && play.challenge === 'bee') feed(play, { k: 'key', key: 'ok', t: 0 });
    render();
  }

  const report = () => net.send({ t: 'escape.result', round: state.round, turn: state.turn, win: play.done === 'win', ms: play.at });

  function finish() {
    if (run) return soloDone();
    if (alive()) report();
    render();
    announce($('#e-sub').textContent);
  }

  const spot = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top].map((v) => Math.min(1100, Math.max(-100, (v / r.width) * 1000)));
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== null || e.button) return;
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    keys = false;
    hand = spot(e);
    act({ k: 'down', x: hand[0], y: hand[1] });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    // Máy chậm thì trình duyệt gộp nhiều điểm vào một sự kiện; bỏ chúng là vòng khoanh thành đường gãy.
    const points = e.getCoalescedEvents?.() ?? [];
    for (const point of points.length ? points : [e]) {
      hand = spot(point);
      act({ k: 'move', x: hand[0], y: hand[1] });
    }
  });
  const lift = (e) => {
    if (e.pointerId !== pointer) return;
    if (e.type === 'pointerup') hand = spot(e); // hai sự kiện kia không chắc có tọa độ
    const [x, y] = hand;
    pointer = hand = null;
    act({ k: 'up', x, y });
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, lift);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const release = () => {
    if (!holding) return;
    holding = false;
    act({ k: 'keyup', key: 'ok' });
  };
  addEventListener('keydown', (e) => {
    const key = KEYS[e.key];
    if (!key || screen() !== 'eplay' || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.closest?.('input, button, a, dialog, .chat-log')) return;
    e.preventDefault();
    if (e.repeat && run?.level) return; // chơi theo màn: giữ mũi tên không được tính là bấm nhiều lần
    if (key === 'ok') {
      if (e.repeat) return;
      holding = true;
    }
    keys = true;
    act({ k: 'key', key });
  });
  addEventListener('keyup', (e) => { if (KEYS[e.key] === 'ok') release(); });
  addEventListener('blur', release); // chuyển cửa sổ khi đang giữ phím thì không có keyup

  // --- Khung hình ---

  function loop() {
    frame = requestAnimationFrame(loop);
    if (run?.waiting) return;
    act({ k: 'tick' });
    const now = clock();
    if (state.phase === 'play' && !play.done) {
      const { limit } = play;
      bar.style.transform = `scaleX(${now < 0 ? Math.min(1, 1 + now / ESCAPE_READY_MS) : Math.max(0, 1 - now / limit)})`;
      const s = String(Math.max(0, Math.ceil((limit - Math.max(0, now)) / 1000)));
      if (timerEl.textContent !== s) timerEl.textContent = s;
    }
    if (!play || reading) return;
    const at = stopped ?? now;
    paint(canvas, 1000, 1000, (ctx) => SCENES[play.challenge](ctx, play.s, {
      t: at, limit: play.limit, done: play.done, after: play.done ? Math.max(0, at - play.at) : 0,
      hero: met(best), still: calm.matches, keys,
    }));
  }

  // --- Màn chơi ---

  const hearts = (n) => {
    const el = make('span', { className: 'e-lives', textContent: '♥'.repeat(n) + '♡'.repeat(ESCAPE_LIVES - n) });
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', t('escLives', { n, of: ESCAPE_LIVES }));
    return el;
  };

  function renderPlayers() {
    if (run?.level) {
      const li = make('li');
      const spare = Math.max(0, run.level.spare - run.results.filter((win) => !win).length);
      li.append(make('b', { textContent: t('lvSpare', { n: spare }) }));
      return $('#e-players').replaceChildren(li);
    }
    if (run) {
      const li = make('li');
      li.append(hearts(run.me.lives), make('b', { textContent: t('points', { n: run.me.score }) }));
      return $('#e-players').replaceChildren(li);
    }
    fill($('#e-players'), state.players.map((p) => {
      const li = item(p, [p.seat === state.seat && t('youShort'), t('points', { n: p.score }), t(`estatus.${p.status}`)]);
      li.append(hearts(p.lives));
      return li;
    }));
  }

  // null: chưa có kết quả. Hết lượt thì theo server, kể cả khi trên máy đã thấy khác.
  function won() {
    if (state.phase === 'result' && (alive() || me().out === state.turn)) return me().gained > 0;
    return play?.done ? play.done === 'win' : null;
  }

  function subtitle(win) {
    const id = state.challenge;
    const lines = [];
    if (win === null) {
      lines.push(how(id));
      if (mouse.matches) lines.push(`${t(`keys.${id}`)}.`);
    } else {
      if (win && state.phase === 'result' && alive() && !run?.level) lines.push(t('escGained', { n: me().gained }));
      else lines.push(t(win ? 'escSafe' : `oops.${id}`));
      if (lifeUp) lines.push(t('escLifeUp'));
      else if (state.phase === 'play' && alive() && state.players.some((p) => p.status === 'playing' && p.seat !== state.seat)) lines.push(t('escWait'));
    }
    if (!run && !alive()) return [win !== null && lines[0], t('escOut')].filter(Boolean).join(' ');
    return lines.join(' ');
  }

  function renderPlay() {
    const { challenge, turn, phase } = state;
    const win = won();
    Object.assign(root.dataset, {
      turn, challenge, step: phase === 'result' ? 'result' : reading ? 'read' : play.done ? 'done' : 'play',
      result: win === null ? '' : win ? 'win' : 'fail',
    });
    root.toggleAttribute('data-alive', alive());
    root.toggleAttribute('data-room', !run);
    say($('#e-cmd'), `cmd.${challenge}`);
    say($('#e-cover-cmd'), `cmd.${challenge}`);
    if (run?.level) say($('#e-turn'), 'lvStep', { n: run.level.id, step: turn, of: run.level.steps.length });
    else say($('#e-turn'), 'escTurn', { n: turn });
    $('#e-faster').hidden = Boolean(run?.level) || turn === 1 || limitAt(turn) === limitAt(turn - 1);
    $('#e-cover').hidden = !reading;
    $('#e-sub').textContent = subtitle(win);
    $('#e-mark').textContent = win === null ? '' : win ? '✓' : '✕';
    say($('#e-leave'), run?.level ? 'lvList' : run ? 'home' : 'leave');
    renderPlayers();
  }

  // --- Hết trận ---

  function drawEnd() {
    if (!ending) return;
    const { friend, record } = ending;
    paint($('#eo-hero'), 260, 250, (ctx) => {
      ctx.translate(130, 240);
      drawHero(ctx, friend ?? met(best), record || !run || ending.won ? 'happy' : 'calm');
    });
  }
  new ResizeObserver(drawEnd).observe($('#eo-hero'));

  // Kỷ lục tính cho cả chơi một mình và chơi phòng.
  function finishMatch() {
    const { score } = me();
    const before = met(best);
    ending = { record: score > best, friend: null };
    if (!ending.record) return;
    best = score;
    try { localStorage.setItem(BEST, String(best)); } catch { /* chế độ riêng tư */ }
    if (met(best) > before) ending.friend = met(best);
    renderHome($('.screen-home').hasAttribute('data-escape'));
  }

  function renderOver() {
    $('.screen-eover').toggleAttribute('data-room', !run);
    say($('#eo-title'), run ? 'escOver' : 'ranking');
    $('#eo-ranks').hidden = Boolean(run);
    if (run?.level) {
      say($('#eo-title'), ending.won ? 'lvWon' : 'lvLost');
      say($('#eo-sum'), 'lvSum', { n: run.level.id, win: run.results.filter(Boolean).length, of: run.level.steps.length });
    } else if (run) say($('#eo-sum'), 'escScore', { n: run.me.score, turns: run.me.out });
    else {
      const list = ranked(state.players);
      const first = list.filter((p) => p.rank === 1);
      $('#eo-sum').textContent = first.length > 1 ? t('tie', { n: first[0].score })
        : first[0].seat === state.seat ? t('youWin') : t('wins', { who: person(first[0].seat) });
      fill($('#eo-ranks'), list.map((p) => {
        const li = item(p, [p.seat === state.seat && t('youShort'), t('points', { n: p.score }),
          p.status === 'left' ? t('estatus.left') : p.out !== null && t('escTurn', { n: p.out })]);
        li.prepend(make('em', { textContent: p.rank }));
        return li;
      }));
    }
    const { record, friend } = ending;
    $('#eo-record').hidden = !record;
    $('.screen-eover').toggleAttribute('data-record', record);
    say($('#eo-best'), best && !run?.level ? 'escBest' : '', { n: best });
    $('#eo-friend').textContent = friend === null ? '' : t('escFriend', { who: t(`cast.${friend}`) });
    drawEnd();
    renderRematch();
  }

  const nextLevel = () => (ending?.won ? LEVELS[run.level.id] : undefined); // id bắt đầu từ 1

  function renderRematch() {
    const enough = state.isPrivate || state.players.filter((p) => p.status !== 'left').length >= 2;
    $('#eo-next').hidden = Boolean(run) || state.isPrivate;
    $('#eo-invite').hidden = Boolean(run) || !state.isPrivate || closed;
    $('#eo-again').hidden = !run && (!canRematch || !enough);
    $('#eo-again').disabled = voted;
    say($('#eo-again'), run?.level ? (nextLevel() ? 'lvNext' : 'escAgain') : run ? 'escAgain' : voted ? 'voted' : 'rematch');
    if (run?.level) $('#eo-next').hidden = false;
    say($('#eo-next'), run?.level ? 'lvList' : 'next');
    $('#eo-votes').hidden = !votes || !canRematch;
    if (votes) say($('#eo-votes'), 'votes', { votes: votes.votes, of: votes.of, s: left(votes.deadline) });
  }

  // --- Trạng thái ---

  function render(typing) {
    if (!state) return;
    if (state.phase === 'over') renderOver();
    else renderPlay();
    if (!run) chat.update(state, screen(), { typing: typing === true, isClosed: closed });
  }

  function onState(m) {
    const before = state;
    const fresh = !before || before.round !== m.round || (before.phase === 'over' && m.phase !== 'over');
    const moved = fresh || before.turn !== m.turn;
    const newTurn = m.phase === 'play' && (moved || !play);
    const newPhase = fresh || before.phase !== m.phase;
    const typing = chat.typing;
    if (moved) lifeUp = false;
    if (!fresh && m.players[m.seat].lives > me().lives) lifeUp = true;
    if (fresh) {
      ending = votes = null;
      voted = closed = false;
      canRematch = true;
      clearNotice();
      if (!run) people.newMatch();
    }
    if (m.phase === 'over') { // còn bỏ phiếu thì server gửi `rematch` ngay sau
      votes = null;
      voted = false;
    }
    state = m;
    if (newTurn) {
      play = begin(m.challenge, m.seed, m.endsAt - m.startsAt, m.hard);
      base = performance.now() + (m.startsAt - (run ? Date.now() : net.now()));
      stopped = null;
      reading = true; // vào muộn thì khung hình đầu tiên mở luôn
    } else if (moved) {
      play = null; // vào giữa lúc báo kết quả: không có cảnh để vẽ
      reading = true;
    }
    if (m.phase === 'result' && play && !play.done) stopped ??= clock();
    show(m.phase === 'over' ? 'eover' : 'eplay');
    if (!run) people.use(m, render);
    if (m.phase === 'over' && newPhase) {
      // Màn không tính vào kỷ lục điểm.
      if (run?.level) ending = { record: false, friend: null, won: judge(run.level, run.results) === 'win' };
      else finishMatch();
    }
    render(typing);
    if (!run) {
      people.fitViewport();
      if (before && before.phase !== 'over') people.presence(before.players);
    }
    cancelAnimationFrame(frame);
    if (m.phase !== 'over') frame = requestAnimationFrame(loop);

    if (newTurn) {
      announce(`${$('#e-cmd').textContent} ${how(m.challenge)}`);
      if (alive() && !document.querySelector('dialog[open]')) canvas.focus({ preventScroll: true });
    } else if (m.phase === 'play') {
      // Nối lại trong cùng lượt mà server chưa nhận được kết quả.
      if (play.done && me().status === 'playing') report();
    } else if (newPhase && m.phase === 'result') {
      announce(`${$('#e-sub').textContent} ${t('escLives', { n: me().lives, of: ESCAPE_LIVES })}.`);
    } else if (newPhase) {
      announce([$('#eo-title'), $('#eo-sum'), ending.record && $('#eo-record'), $('#eo-friend')].filter(Boolean).map((el) => el.textContent).join(' '));
    }
  }

  function onPlayers(m) {
    if (!state || run || m.round !== state.round || m.turn !== state.turn) return;
    const before = state.players;
    if (m.players[state.seat].lives > me().lives) lifeUp = true;
    state.players = m.players;
    render();
    people.presence(before);
  }

  const roomPath = () => (state.code ? `/r/${state.code}` : null);
  const leave = () => {
    if (run) return goHome();
    const back = state?.isPrivate && !closed && roomPath();
    leaveServer();
    if (back) goHome('leftRoom', { link: back + location.search, linkText: 'backToRoom' });
    else goHome();
  };
  $('#e-leave').onclick = () => {
    pause();
    askLeave(run ? 'escQuit' : state.isPrivate ? 'leavePrivate' : 'leaveStrangers', run?.level ? levels : leave);
  };
  const campaign = $('#e-campaign');
  if (campaign) campaign.onclick = levels;
  $('#eo-home').onclick = leave;
  $('#eo-invite').onclick = () => copyInvite(location.origin + (roomPath() ?? '/'));
  $('#eo-next').onclick = () => {
    if (run?.level) return levels();
    leaveServer();
    findNext();
  };
  $('#eo-again').onclick = () => {
    if (run?.level) return startLevel(nextLevel() ?? run.level);
    if (run) return solo();
    if (!net.send({ t: 'rematch', round: state.round })) return;
    voted = true;
    renderRematch();
  };

  return {
    solo,
    levels,
    home: renderHome,
    state: onState,
    players: onPlayers,
    render,
    said(m) { if (state) chat.said(m); },
    feed(m) { if (state) chat.feed(m.items); },
    refused: (code) => Boolean(state) && !run && chat.refused(code),
    rematch(m) {
      const first = !votes;
      votes = m.votes ? m : null;
      const cleared = !votes && (voted || !first);
      if (!votes) voted = false; // hết giờ mà không đủ phiếu: bỏ phiếu lại được
      renderRematch();
      if (cleared) notify('voteCleared');
      if (first && votes) announce($('#eo-votes').textContent);
    },
    noRematch() {
      canRematch = false;
      votes = null;
      closed = true;
      render();
    },
    tick() { if (votes) renderRematch(); },
    reset() {
      if (!state) return;
      const inRoom = !run;
      stop();
      if (inRoom) people.leave();
    },
    get phase() { return state?.phase ?? null; },
    get isSolo() { return run !== null; }, // đang chơi một mình: chuyện của kết nối không được cắt ngang
  };
}
