// Chế độ Farm: Stardew Valley inspired farming game
// Grid-based crop planting, growing, and harvesting
import { FARM_MAX_PLAYERS, FARM_GRID_TILES, FARM_CROPS, FARM_TILES_PER_ROW } from '../shared/config.js';
import { say, t } from './i18n.js';
import { createInitialGrid, calculateScore, getCropColor, getCropName, isReady, ownsTile } from '../shared/farm.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);

const TILE_SIZE_MOBILE = 44;
const MINI_MAP_TILE_SIZE = 10;

// Keyboard navigation key map
const KEY_MAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown',
  Enter: 'enter', ' ': 'enter', Escape: 'escape',
};

export function createFarm({ net, people, show, screen, notify, announce, clearNotice, mountPad, lockPad, goHome, askLeave, leaveServer, copyInvite, findNext }) {
  const { chat, person, item, fill } = people;
  let state = null;
  let focusTileIdx = 0;
  let gridCanvas = null;
  let miniMapCanvas = null;
  const prefersReducedMatch = matchMedia('(prefers-reduced-motion: reduce)');
  let prefersReduced = prefersReducedMatch.matches;
  prefersReducedMatch.addEventListener('change', (e) => {
    prefersReduced = e.target.matches;
    drawGrid();
  });
  let tenSaid = false;

  // Mobile long-press watering handlers
  let pressTimer = null;
  function startPress() {
    if (!state) return;
    const tile = state.grid?.[focusTileIdx];
    if (tile?.crop && isGrowing()) {
      pressTimer = setTimeout(() => {
        net.send({ t: 'farm.water', round: state.round, tile: focusTileIdx });
        announce(t('announcedWatered'));
      }, 500);
    }
  }
  function clearPressTimer() {
    clearTimeout(pressTimer);
    pressTimer = null;
  }

  const me = () => state?.players?.find((p) => p.seat === state.seat);
  const mySeat = () => state?.seat;
  const isPlanting = () => state?.phase === 'morning';
  const isGrowing = () => state?.phase === 'growing';
  const isHarvesting = () => state?.phase === 'harvest';
  const isFestival = () => state?.phase === 'festival';
  const isGameOver = () => state?.phase === 'over';

  // Check if mobile (screen width < 480px)
  function isMobile() {
    return window.innerWidth < 480;
  }

  // Get tile size based on screen size
  function getTileSize() {
    return isMobile() ? TILE_SIZE_MOBILE : 48;
  }

  // Create the farm screen HTML
  function createFarmScreen() {
    if ($('.screen-farm')) return $('.screen-farm');
    const root = make('section', { className: 'screen screen-farm', 'data-screen': 'farm', hidden: true });
    root.innerHTML = `
      <header class="draw-head">
        <p class="timer" role="timer"><span class="timer-value"></span> <small data-i18n="seconds"></small></p>
        <div class="prompt-box">
          <h1 class="prompt" tabindex="-1" id="farm-phase"></h1>
          <p class="g-sub" id="farm-season"></p>
        </div>
        <div class="map-box"><div class="map" aria-hidden="true"></div><p class="map-pos"></p></div>
        <button type="button" class="btn quiet g-leave" data-i18n="leave"></button>
      </header>
      <div class="stage">
        <div class="fit"><div class="cv"><canvas id="farm-grid" tabindex="0" role="img" aria-label="Farm grid" class="farm-grid"></canvas></div></div>
        <p class="hint" id="farm-hint"></p>
        <p class="limit" hidden></div>
      </div>
      <div class="tools">
        <fieldset class="crop-selector" id="crop-selector" role="radiogroup" aria-label="Choose crop" hidden></fieldset>
        <button type="button" class="btn primary" id="harvest-all" hidden data-i18n="farm.harvestAll"></button>
      </div>
      <div class="farm-foot">
        <ul class="peers" data-i18n-label="players"></ul>
        <p class="wait" id="wait"></p>
        <div class="chat-slot"></div>
      </div>
    `;
    document.querySelector('main').append(root);
    
    // FIX 1: Set --ratio on canvas for proper sizing
    const cv = $('.cv');
    if (cv) {
      cv.style.setProperty('--ratio', 1);
    }
    
    return root;
  }

  // Draw the farm grid using canvas
  function drawGrid() {
    const canvas = $('#farm-grid');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const cols = FARM_TILES_PER_ROW;
    const rows = FARM_TILES_PER_ROW;
    const gridSize = Math.min(rect.width, rect.height);
    const availableSize = gridSize - (cols - 1) * 2; // 2px gaps
    const actualTileSize = availableSize / cols;

    canvas.width = gridSize;
    canvas.height = gridSize;

    if (!state || !state.grid) return;

    const isMobileView = isMobile();
    
    // Draw background
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--surface') || '#2e3440';

    // FIX 2: Use seat offset for tile rendering
    const tileOffset = state.seat * FARM_GRID_TILES;
    
    // Draw tiles in the current player's quadrant only
    const tileData = state.grid;
    for (let i = 0; i < FARM_GRID_TILES; i++) {
      const idx = tileOffset + i;
      const row = Math.floor(i / cols);
      const col = i % cols;
      const tile = tileData[idx];
      const x = col * actualTileSize;
      const y = row * actualTileSize;

      // Highlight focused tile
      if (idx === focusTileIdx) {
        ctx.fillStyle = 'rgba(139, 189, 224, 0.3)';
        ctx.fillRect(x - 1, y - 1, actualTileSize + 2, actualTileSize + 2);
      }

      // Tile background
      ctx.fillStyle = '#3b4252';
      ctx.fillRect(x, y, actualTileSize - 2, actualTileSize - 2);

      // Draw crop if present
      if (tile?.crop) {
        const cropColor = getCropColor(tile.crop);
        const progress = tile.stage / 5;
        ctx.fillStyle = tile.watered ? cropColor : '#5e81ac';

        // Draw crop as rounded rectangle
        ctx.beginPath();
        ctx.moveTo(x + 2, y + 2);
        ctx.lineTo(x + actualTileSize - 2, y + 2);
        ctx.quadraticCurveTo(x + actualTileSize, y + 2, x + actualTileSize, y + 4);
        ctx.lineTo(x + actualTileSize, y + actualTileSize - 2);
        ctx.quadraticCurveTo(x + actualTileSize, y + actualTileSize, x + actualTileSize - 2, y + actualTileSize);
        ctx.lineTo(x + 2, y + actualTileSize);
        ctx.quadraticCurveTo(x, y + actualTileSize, x, y + actualTileSize - 2);
        ctx.lineTo(x, y + 4);
        ctx.quadraticCurveTo(x, y + 2, x + 2, y + 2);
        ctx.closePath();
        ctx.fill();

        // Draw water droplet if watered this turn
        if (tile.watered && !prefersReduced) {
          ctx.fillStyle = '#4fbfff';
          ctx.beginPath();
          ctx.arc(x + actualTileSize / 2, y + actualTileSize / 2, 3, 0, Math.PI * 2);
          ctx.fill();
        }

        // Draw ready indicator (checkered)
        if (tile.stage >= 5) {
          ctx.fillStyle = 'rgba(168, 185, 250, 0.7)';
          ctx.fillRect(x + 4, y + 4, 4, 4);
          ctx.fillRect(x + actualTileSize - 8, y + actualTileSize - 8, 4, 4);
        }
      }

      // Grid lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, actualTileSize - 2, actualTileSize - 2);
    }

    // Draw mini-map overlay on mobile
    if (isMobileView && state && state.grid) {
      drawMiniMap(canvas, actualTileSize, cols, rows);
    }
  }

  // Draw mini-map showing all 4 players' quadrants
  function drawMiniMap(canvas, tileSize, cols, rows) {
    if (!state) return;
    const ctx = canvas.getContext('2d');
    const miniTileSize = MINI_MAP_TILE_SIZE;

    // Each quadrant is 10x10 tiles = 100px
    const quadrantSize = 10 * miniTileSize; // 100px
    const mapSize = quadrantSize * 2; // 2x2 quadrants = 200px
    // FIX: Guard against small canvases
    const startX = Math.max(0, canvas.width - mapSize - 10);
    const startY = Math.max(0, canvas.height - mapSize - 10);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(startX, startY, mapSize, mapSize);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;

    // Distinct colors for each player seat
    const playerColors = ['#a3be8c', '#bf616a', '#ebcb8b', '#88c0d0'];

    for (let player = 0; player < FARM_MAX_PLAYERS; player++) {
      const offsetX = (player % 2) * quadrantSize;
      const offsetY = Math.floor(player / 2) * quadrantSize;

      for (let i = 0; i < FARM_GRID_TILES; i++) {
        const tile = state.grid[player * FARM_GRID_TILES + i];
        const col = i % FARM_TILES_PER_ROW;
        const row = Math.floor(i / FARM_TILES_PER_ROW);
        const x = startX + offsetX + col * miniTileSize;
        const y = startY + offsetY + row * miniTileSize;

        if (tile?.crop) {
          ctx.fillStyle = getCropColor(tile.crop);
          ctx.fillRect(x, y, miniTileSize - 1, miniTileSize - 1);
        } else {
          ctx.fillStyle = '#3b4252';
          ctx.fillRect(x, y, miniTileSize - 1, miniTileSize - 1);
        }

        if (tile?.stage >= 5) {
          ctx.fillStyle = 'rgba(168, 185, 250, 0.7)';
          ctx.fillRect(x + 2, y + 2, miniTileSize - 5, miniTileSize - 5);
        }
      }

      // Border for each quadrant
      ctx.strokeStyle = player === state.seat ? '#a3be8c' : '#81a1c1';
      ctx.lineWidth = 2;
      ctx.strokeRect(startX + offsetX, startY + offsetY, quadrantSize, quadrantSize);

      // Player indicator with distinct color per seat
      ctx.fillStyle = playerColors[player];
      ctx.beginPath();
      ctx.arc(startX + offsetX + 10, startY + offsetY + 10, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Update timer display
  function updateTimer() {
    const timer = $('.timer-value');
    if (timer && state) {
      const s = Math.max(0, Math.ceil((state.endsAt - (Date.now() + net.now())) / 1000));
      timer.textContent = s;
      timer.parentElement?.toggleAttribute('data-low', s <= 10);
      if (s <= 10 && s && !tenSaid) {
        tenSaid = true;
        announce(t('tenLeft'));
      }
      if (!s && state.phase === 'morning') lockPad();
    }
  }

  // Render phase-based UI
  function renderPhase() {
    if (!state) return;
    const phase = state.phase;
    const root = $('.screen-farm');
    const canvas = $('#farm-grid');

    Object.assign(root.dataset, { phase, screen: 'farm' });

    // Update phase display
    const phaseEl = $('#farm-phase');
    if (phaseEl) {
      say(phaseEl, `phase${phase.charAt(0).toUpperCase() + phase.slice(1)}`);
    }

    // Update season display
    const seasonEl = $('#farm-season');
    if (seasonEl && state) {
      say(seasonEl, 'announcesSeason', { season: t(state.season), day: state.day });
    }

    // Show/hide plant UI elements
    const selector = $('#crop-selector');
    const harvestAllBtn = $('#harvest-all');
    const hint = $('#farm-hint');

    if (isPlanting()) {
      selector.hidden = false;
      renderCropSelector(selector, state.season);
      if (hint) hint.textContent = t('actionPlant');
    } else {
      selector.hidden = true;
    }

    if (isHarvesting()) {
      harvestAllBtn.hidden = false;
      const myPlayer = me();
      if (hint) hint.textContent = t('actionHarvest');
    } else {
      harvestAllBtn.hidden = true;
    }

    if (isFestival()) {
      if (hint) hint.textContent = t('festivalSubmit');
    }

    if (isGrowing()) {
      if (hint) hint.textContent = t('actionWater');
    }

    // FIX 4: Remove force-focus - only set tabIndex once in setup
    // Canvas keyboard focus is set via tabindex in HTML
  }

  // Render crop selector for morning phase
  function renderCropSelector(selector, season) {
    if (!selector) return;
    const validCrops = Object.keys(FARM_CROPS).filter(crop => FARM_CROPS[crop].season === season);
    selector.replaceChildren();

    validCrops.forEach((crop, i) => {
      const label = make('label', { className: 'crop-option', 'data-value': crop });
      const input = make('input', { type: 'radio', name: 'crop', value: crop, checked: i === 0 });
      input.dataset.i18nLabel = `crop.${crop}`;
      label.append(input, make('span', { textContent: getCropName(crop) }));
      selector.append(label);
    });

    selector.addEventListener('change', (e) => {
      if (e.target.value) {
        const tile = state?.grid?.[focusTileIdx];
        if (tile && !tile.crop && ownsTile(focusTileIdx, state.seat)) {
          net.send({ t: 'farm.plant', round: state.round, tile: focusTileIdx, crop: e.target.value });
          announce(t('announcedCropPlanted', { crop: t('crop.' + e.target.value) }));
        }
      }
    });
  }

  // Handle keyboard navigation on the grid
  function handleKeyDown(e) {
    if (!state) return;
    const key = e.key;
    let moved = false;

    if (key === 'Escape') {
      // Exit grid to crop selector (morning) or back
      const canvas = $('#farm-grid');
      canvas?.blur();
      announce(t('gridExit'));
      return;
    }

    // FIX 3: A11Y-1 - Only intercept Tab when canvas has focus
    if (key === 'Tab') {
      const canvas = $('#farm-grid');
      // Only prevent default if canvas is focused (Tab trap removal)
      if (document.activeElement === canvas) {
        e.preventDefault();
      }
      return;
    }

    // w = water during growing phase
    if (key === 'w' || key === 'W') {
      if (isGrowing()) {
        const tile = state.grid?.[focusTileIdx];
        if (tile?.crop) {
          net.send({ t: 'farm.water', round: state.round, tile: focusTileIdx });
          announce(t('announcedWatered'));
          e.preventDefault();
          return;
        }
      }
    }

    // h = harvest during harvest phase
    if (key === 'h' || key === 'H') {
      if (isHarvesting()) {
        const tile = state.grid?.[focusTileIdx];
        if (tile && isReady(tile)) {
          net.send({ t: 'farm.harvest', round: state.round, tile: focusTileIdx });
          announce(t('announcedHarvested'));
          e.preventDefault();
          return;
        }
      }
    }

    if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      const tile = state.grid?.[focusTileIdx];
      if (!tile) return;

      if (isPlanting() && !tile.crop) {
        const crop = Object.keys(FARM_CROPS).find(c => FARM_CROPS[c].season === state.season);
        if (crop) {
          net.send({ t: 'farm.plant', round: state.round, tile: focusTileIdx, crop });
          announce(t('announcedCropPlanted', { crop: t('crop.' + crop) }));
        }
      } else if (isHarvesting() && isReady(tile)) {
        net.send({ t: 'farm.harvest', round: state.round, tile: focusTileIdx });
      } else if (isGrowing() && tile.crop) {
        net.send({ t: 'farm.water', round: state.round, tile: focusTileIdx });
        announce(t('announcedWatered'));
      }
      return;
    }

    // Arrow key navigation
    const dir = KEY_MAP[key];
    if (!dir) return;

    const cols = FARM_TILES_PER_ROW;
    let newIdx = focusTileIdx;

    switch (dir) {
      case 'up': newIdx = Math.max(0, focusTileIdx - cols); break;
      case 'down': newIdx = Math.min(FARM_GRID_TILES - 1, focusTileIdx + cols); break;
      case 'left': newIdx = Math.max(0, focusTileIdx - 1); if (focusTileIdx % FARM_TILES_PER_ROW === 0) return; break;
      case 'right': newIdx = Math.min(FARM_GRID_TILES - 1, focusTileIdx + 1); if (focusTileIdx % FARM_TILES_PER_ROW === FARM_TILES_PER_ROW - 1) return; break;
      case 'home': newIdx = focusTileIdx - (focusTileIdx % FARM_TILES_PER_ROW); break;
      case 'end': newIdx = focusTileIdx + (FARM_TILES_PER_ROW - 1 - focusTileIdx % FARM_TILES_PER_ROW); break;
      case 'pageup': newIdx = Math.max(0, focusTileIdx - FARM_TILES_PER_ROW); break;
      case 'pagedown': newIdx = Math.min(FARM_GRID_TILES - 1, focusTileIdx + FARM_TILES_PER_ROW); break;
      default: return;
    }

    focusTileIdx = newIdx;

    const tile = state.grid?.[focusTileIdx];
    if (tile) {
      if (tile.crop) {
        const status = tile.stage >= 5 ? 'ready' : 'growing';
        announce(t('announcedTileStatus', { crop: t('crop.' + tile.crop), status, watered: tile.watered ? t('announcedWatered') : '' }));
      } else {
        announce(t('announcedEmpty'));
      }
    }

    e.preventDefault();
    drawGrid();
  }

  // Handle canvas click for planting/harvesting
  function handleCanvasClick(e) {
    if (!state) return;

    const canvas = $('#farm-grid');
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cols = FARM_TILES_PER_ROW;
    const tileSize = getTileSize();

    // On mobile, ignore clicks in mini-map area (bottom-right 200x200px overlay)
    if (isMobile()) {
      const mapSize = 200;
      const miniMapRight = canvas.width - mapSize;
      const miniMapBottom = canvas.height - mapSize;
      if (x >= miniMapRight && y >= miniMapBottom) return;
    }

    // FIX: Clamp tile coordinates to grid
    const tileX = Math.max(0, Math.min(cols - 1, Math.floor(x / tileSize)));
    const tileY = Math.max(0, Math.min(cols - 1, Math.floor(y / tileSize)));
    focusTileIdx = tileY * cols + tileX;
    drawGrid();
  }

  // Render peer list
  function renderPeers() {
    if (!state) return;
    const list = $('.peers');
    list.replaceChildren(...state.players.map((p, i) => {
      const li = make('li');
      Object.assign(li.dataset, { seat: p.seat, status: p.status || 'waiting' });
      if (p.seat === state.seat) li.dataset.me = '';
      const who = make('b');
      say(who, p.seat === state.seat ? 'you' : `pos.4.${p.seat}`);
      const what = make('span');
      say(what, `status.${p.status}`);

      const scoreEl = make('small');
      if (p.score) say(scoreEl, 'points', { n: p.score });

      li.append(who, ' ', what, p.score ? ' ', scoreEl : '');
      return li;
    }));
  }

  // Harvest all ready crops
  function harvestAll() {
    if (!state || !isHarvesting()) return;
    const seat = state.seat;
    net.send({ t: 'farm.harvestAll', round: state.round });
    announce(t('announcedHarvestAll'));
  }

  // Message handlers
  function onState(m) {
    const before = state;
    state = m;
    focusTileIdx = 0;

    if (!before || before.phase === 'over') {
      // Reset on new game
      tenSaid = false;
      clearNotice();
    }

    show('farm');
    renderPhase();
    renderPeers();
    drawGrid();
    updateTimer();

    if (m.phaseStartsAt) phaseStart = m.phaseStartsAt;
    announce(t('announcePhase', { phase: t(`phase${m.phase}`), s: Math.ceil((m.endsAt - (Date.now() + net.now())) / 1000) }));
  }

  function onDelta(m) {
    if (!state || m.round !== state.round) return;
    state.round = m.round;

    // Update grid with deltas
    if (m.tiles) {
      m.tiles.forEach(t => {
        if (state.grid[t.index] !== undefined) {
          state.grid[t.index] = { ...state.grid[t.index], ...t };
        }
      });
    }

    if (m.phase !== undefined) state.phase = m.phase;
    if (m.day !== undefined) state.day = m.day;
    if (m.season !== undefined) state.season = m.season;
    if (m.year !== undefined) state.year = m.year;
    if (m.players !== undefined) state.players = m.players;

    drawGrid();
    renderPhase();
    renderPeers();
  }

  function onPlayers(m) {
    if (!state || m.round !== state.round) return;
    state.players = m.players;
    renderPeers();
  }

  // Set up the farm screen
  createFarmScreen();
  show('farm');

  // Event listeners
  const canvas = $('#farm-grid');
  if (canvas) {
    // Set tabindex and add touch-action style
    canvas.tabIndex = 0;
    // FIX 5: Add touch-action CSS for touch scroll suppression
    canvas.style.touchAction = 'none';
    
    canvas.addEventListener('keydown', handleKeyDown);
    canvas.addEventListener('click', handleCanvasClick);
    canvas.addEventListener('wheel', (e) => {
      if (!prefersReduced) return;
      e.preventDefault();
    });
    
    // FIX 5: Touch listeners moved to setup (not inside handleCanvasClick)
    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      // Calculate focusTileIdx from touch coordinates
      const touch = e.touches[0];
      const rect = canvas.getBoundingClientRect();
      const tx = touch.clientX - rect.left;
      const ty = touch.clientY - rect.top;
      const cols = FARM_TILES_PER_ROW;
      const tileSize = getTileSize();
      const tileX = Math.max(0, Math.min(cols - 1, Math.floor(tx / tileSize)));
      const tileY = Math.max(0, Math.min(cols - 1, Math.floor(ty / tileSize)));
      focusTileIdx = tileY * cols + tileX;
      drawGrid();
      startPress();
    });
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      clearPressTimer();
    });
    canvas.addEventListener('touchend', (e) => {
      e.preventDefault();
      clearPressTimer();
    });
    canvas.addEventListener('touchcancel', (e) => {
      e.preventDefault();
      clearPressTimer();
    });
    
    // Mouse long-press watering (for desktop with mouse)
    canvas.addEventListener('mousedown', startPress);
    canvas.addEventListener('mouseup', clearPressTimer);
    canvas.addEventListener('mouseleave', clearPressTimer);
  }

  const harvestAllBtn = $('#harvest-all');
  if (harvestAllBtn) {
    harvestAllBtn.onclick = harvestAll;
  }

  // Auto-resize
  new ResizeObserver(() => {
    drawGrid();
  }).observe(canvas);

  // Return message handlers
  return {
    state: onState,
    delta: onDelta,
    players: onPlayers,
    set(m) { if (state && m.round === state.round) { /* sync state */ } },
    trim(m) { if (state && m.round === state.round) { /* trim state */ } },
    sync(m) { if (state && m.round === state.round) { /* sync full state */ } },
    feed(m) { if (state) chat.feed(m.items); },
    said(m) { if (state) chat.said(m); },
    tick: updateTimer,
    phase: () => state?.phase ?? null,
  };
}