// Màn XO và caro: đấu máy hoặc 2 người trên một máy. Luật ở shared/grid.js.
import { botMove, createGrid, play } from '../shared/grid.js';
import { say, t } from './i18n.js';

const BOT_DELAY = 250; // ms; cộng thời gian tính vẫn dưới 500 ms
const MARK = ['', 'X', 'O'];
const STEP = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

function make(tag, className, attrs = {}) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

export function createDuel({ root, show, announce, back }) {
  let game = 'xo';
  let bot = true;
  let state = createGrid(game);
  let cursor = 0; // ô nhận Tab (roving tabindex)
  let picked = null; // ô đã chạm lần một (caro, màn cảm ứng)
  let last = null;
  let timer = null;
  let touch = false;
  let cells = [];

  const title = make('h1', 'title', { tabindex: '-1' });
  const modes = make('div', 'duel-modes', { role: 'group' });
  const vsBot = make('button', 'btn', { type: 'button' });
  const vsPair = make('button', 'btn', { type: 'button' });
  modes.append(vsBot, vsPair);
  const status = make('p', 'duel-status');
  const fit = make('div', 'duel-fit');
  const board = make('div', 'duel-board', { role: 'grid' });
  fit.append(board);
  const actions = make('div', 'duel-actions');
  const backButton = make('button', 'btn quiet', { type: 'button' });
  const placeButton = make('button', 'btn', { type: 'button' });
  const newButton = make('button', 'btn primary', { type: 'button' });
  actions.append(backButton, placeButton, newButton);
  root.append(title, modes, status, fit, actions);

  const botTurn = () => bot && state.turn === 2 && !state.winner;
  const where = (i) => ({ row: Math.floor(i / state.size) + 1, col: (i % state.size) + 1 });

  function statusText() {
    const { winner, turn } = state;
    if (winner === 'draw') return ['duelDraw'];
    if (winner) return bot ? [winner === 1 ? 'duelYouWin' : 'duelBotWin'] : ['duelWin', { mark: MARK[winner] }];
    if (bot) return [turn === 1 ? 'duelYou' : 'duelThinking'];
    return ['duelTurn', { mark: MARK[turn] }];
  }

  // Vẽ lại tại chỗ: không đổi ván, không dời focus, không đụng tới hẹn giờ của máy.
  function render() {
    say(title, `duelName.${game}`);
    say(modes, 'duelMode', undefined, 'i18nLabel');
    say(vsBot, 'duelBot');
    say(vsPair, 'duelPair');
    say(backButton, 'duelBack');
    say(placeButton, 'duelPlace');
    say(newButton, 'duelNew');
    vsBot.setAttribute('aria-pressed', String(bot));
    vsPair.setAttribute('aria-pressed', String(!bot));
    say(status, ...statusText());
    board.setAttribute('aria-label', t('duelBoard', { game: t(`duelName.${game}`) }));
    placeButton.hidden = game !== 'caro';
    placeButton.disabled = picked === null;
    cells.forEach((cell, i) => {
      const who = state.cells[i];
      const win = state.line?.includes(i) ?? false;
      cell.dataset.mark = MARK[who] || (i === picked ? MARK[state.turn] : '');
      cell.toggleAttribute('data-picked', i === picked);
      cell.toggleAttribute('data-last', i === last);
      cell.toggleAttribute('data-win', win);
      cell.tabIndex = i === cursor ? 0 : -1;
      const what = [who ? MARK[who] : t('duelEmpty')];
      if (i === picked) what.push(t('duelPicked'));
      if (i === last) what.push(t('duelLastCell'));
      if (win) what.push(t('duelWinCell'));
      cell.setAttribute('aria-label', t('duelCell', { ...where(i), what: what.join(', ') }));
      cell.setAttribute('aria-disabled', String(Boolean(who || state.winner || botTurn())));
    });
  }

  function build() {
    board.dataset.game = game;
    cells = [];
    const rows = [];
    for (let r = 0; r < state.size; r++) {
      const row = make('div', 'duel-row', { role: 'row' });
      for (let c = 0; c < state.size; c++) {
        const cell = make('button', 'duel-cell', { type: 'button', role: 'gridcell' });
        cell.dataset.i = String(cells.length);
        cells.push(cell);
        row.append(cell);
      }
      rows.push(row);
    }
    board.replaceChildren(...rows);
  }

  function stop() {
    clearTimeout(timer);
    timer = null;
  }

  function restart() {
    stop();
    state = createGrid(game);
    cursor = Math.floor(state.cells.length / 2);
    picked = null;
    last = null;
    render();
  }

  function move(i) {
    const who = state.turn;
    if (!play(state, i)) return;
    last = i;
    picked = null;
    render();
    const [key, params] = statusText();
    announce(t('duelMoved', { mark: MARK[who], ...where(i), status: t(key, params) }));
    if (botTurn()) {
      timer = setTimeout(() => {
        timer = null;
        move(botMove(state));
      }, BOT_DELAY);
    }
  }

  // Người chơi bấm ô i. `confirm`: màn cảm ứng ở caro cần chạm hai lần cùng một ô.
  function choose(i, confirm) {
    cursor = i;
    if (state.winner || botTurn() || state.cells[i]) return render();
    if (confirm && picked !== i) {
      picked = i;
      render();
      announce(t('duelChosen', where(i)));
      return undefined;
    }
    return move(i);
  }

  board.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; });
  board.addEventListener('click', (e) => {
    const cell = e.target.closest('.duel-cell');
    // detail 0: bấm bằng bàn phím hoặc trình đọc màn hình, không cần xác nhận.
    if (cell) choose(Number(cell.dataset.i), game === 'caro' && touch && e.detail > 0);
  });
  board.addEventListener('keydown', (e) => {
    const step = STEP[e.key];
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const { size } = state;
    const at = where(Number(e.target.dataset.i ?? cursor));
    const row = Math.min(size - 1, Math.max(0, at.row - 1 + step[0]));
    const col = Math.min(size - 1, Math.max(0, at.col - 1 + step[1]));
    cursor = row * size + col;
    render();
    cells[cursor].focus();
  });
  placeButton.onclick = () => {
    if (picked === null) return;
    const i = picked;
    choose(i, false);
    cells[i].focus(); // nút này bị khóa sau khi đặt, trả focus về sân
  };
  newButton.onclick = () => {
    restart();
    announce(t(statusText()[0], statusText()[1]));
  };
  const setMode = (value) => {
    if (bot === value) return;
    bot = value;
    restart();
    announce(t(statusText()[0], statusText()[1]));
  };
  vsBot.onclick = () => setMode(true);
  vsPair.onclick = () => setMode(false);
  backButton.onclick = () => {
    stop();
    back();
  };

  function open(next = game) {
    stop();
    game = next;
    state = createGrid(game);
    build();
    restart();
    show('duel');
  }

  return { open, render, stop };
}
