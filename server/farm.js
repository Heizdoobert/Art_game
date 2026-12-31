// Farm Mode Room Logic (server/farm.js)
// Stardew Valley inspired farming mechanics
import {
  FARM_MAX_PLAYERS, FARM_MIN_PLAYERS, FARM_LAYOUT, FARM_GRID_TILES, FARM_DAY_MS,
  FARM_SEASON_DAYS, FARM_YEAR_SEASONS, FARM_TICK_MS, FARM_MORNING_MS, FARM_GROWING_MS,
  FARM_HARVEST_MS, FARM_FESTIVAL_MS, FARM_CROPS, FARM_QUALITY, FARM_SEASON_SCORE_MULT,
  FARM_WATER_BOOST, FARM_WATER_COOLDOWN_MS, FARM_ACTION_COOLDOWN_MS,
  FARM_SHORT_SEASON_DAYS,
} from '../shared/config.js';
import {
  createInitialGrid, growCrop, calculateQuality, calculateScore, plantCrop,
  waterCrop, harvestCrop, harvestAllCrops, FARM_PHASES, FARM_STATUSES,
} from '../shared/farm.js';
import { createParty } from './party.js';
import { isRoundId } from '../shared/protocol.js';

export function createFarm(deps, { players, code, shortYear = false }) {
  const { now, setTimeout, clearTimeout, randomBytes, onError } = deps;

  // --- State ---
  const TOTAL_TILES = FARM_MAX_PLAYERS * FARM_GRID_TILES; // 400 tiles
  let roundId = null;
  let currentDay = 1;
  let currentSeason = 'spring';
  let currentYear = 1;
  let currentPhase = 'morning';
  let phaseStartsAt = 0;
  let phaseEndsAt = 0;
  let daysStartedAt = 0;
  let daysEndsAt = 0;
  let grid = [];
  let seats = [];
  let finished = false;
  // Season length: 3 days for short year, 7 for normal
  const seasonDays = shortYear ? FARM_SHORT_SEASON_DAYS : FARM_SEASON_DAYS;

  // --- Party setup using createParty pattern (like relay.js) ---
  const party = createParty(deps, { players, code }, {
    mode: 'farm',
    max: FARM_MAX_PLAYERS,
    last: 'over',
    names: true,
    start,
    changed,
    act,
    admit,
    resend,
    closed,
  });

  const { members, all, tell, tellAll, arm } = party;

  // --- Party state tracking (for leave/rematch flow) ---
  let partyState = 'starting';
  function setPartyState(newState) { partyState = newState; }

  // --- Timer reference for cleanup ---
  let activeTimer = null;

  // --- Close/cleanup handler for party exit ---
  function closed() { if (activeTimer) { clearTimeout(activeTimer); activeTimer = null; } }

  // --- Track timer for cleanup ---
  function trackTimer(timer) { activeTimer = timer; }

  // --- Grid state: 400 tiles with {crop, stage, watered, wateredTicks, totalGrowthTicks, plantedDay, readyAt} ---
  const createTile = () => ({
    crop: null, stage: 0, watered: false, wateredTicks: 0, totalGrowthTicks: 0,
    plantedDay: 0, readyAt: 0, harvested: false, lastWateredAt: 0,
  });

  // --- Helper functions ---
  function playerList() {
    return members.map((p) => ({
      seat: p.seat,
      score: p.score,
      cropsPlanted: p.cropsPlanted || 0,
      cropsHarvested: p.cropsHarvested || 0,
      status: p.left ? 'left' : !p.online ? 'offline' : 'planting',
      ...(p.name && { name: p.name }),
    }));
  }

  function getPlayerById(id) {
    return members.find((p) => p.id === id);
  }

  function broadcastDelta(changedTiles, options = {}) {
    if (changedTiles.length === 0) return;
    tellAll({
      t: 'farm.delta',
      round: roundId,
      tiles: changedTiles,
      ...(options.phase && { phase: currentPhase }),
      ...(options.day && { day: currentDay }),
      ...(options.season && { season: currentSeason }),
      ...(options.year && { year: currentYear }),
      ...(options.players && { players: playerList() }),
    });
  }

  function tellFullState(p) {
    tell(p, {
      t: 'farm.state',
      round: roundId,
      day: currentDay,
      season: currentSeason,
      year: currentYear,
      phase: currentPhase,
      phaseStartsAt,
      phaseEndsAt,
      startsAt: daysStartedAt,
      endsAt: daysEndsAt,
      seat: p.seat,
      grid,
      players: playerList(),
      code,
    });
  }

  // --- Tick function with delta broadcast (only send changed tiles) ---
  function tick() {
    const changed = [];

    if (currentPhase === 'growing') {
      for (let i = 0; i < grid.length; i++) {
        const tile = grid[i];
        if (tile.crop && tile.stage < 5) {
          const oldStage = tile.stage;
          const oldWatered = tile.watered;
          growCrop(tile, FARM_CROPS[tile.crop], currentSeason, now);
          if (tile.stage !== oldStage || tile.watered !== oldWatered || tile.readyAt > 0) {
            changed.push({
              index: i, stage: Math.floor(tile.stage),
              watered: tile.watered,
              wateredTicks: tile.wateredTicks,
              totalGrowthTicks: tile.totalGrowthTicks,
              readyAt: tile.readyAt,
            });
          }
        }
      }
    }

    // Phase transition check
    if (now() >= phaseEndsAt && currentPhase !== 'over') {
      advancePhase();
    }

    // Broadcast ONLY changed tiles
    if (changed.length > 0) {
      broadcastDelta(changed);
    }

    // Use party.arm() for timer management
    if (currentPhase !== 'over') {
      arm(tick, FARM_TICK_MS);
    }
  }

  // --- Advance phase: morning→growing→harvest→festival→day transition ---
  function advancePhase() {
    const prevPhase = currentPhase;

    if (currentPhase === 'morning') {
      currentPhase = 'growing';
      phaseStartsAt = now();
      phaseEndsAt = phaseStartsAt + FARM_GROWING_MS;
    } else if (currentPhase === 'growing') {
      currentPhase = 'harvest';
      phaseStartsAt = now();
      phaseEndsAt = phaseStartsAt + FARM_HARVEST_MS;
    } else if (currentPhase === 'harvest') {
      // Check for festival (end of season)
      if (currentDay >= seasonDays) {
        currentPhase = 'festival';
        phaseStartsAt = now();
        phaseEndsAt = phaseStartsAt + FARM_FESTIVAL_MS;
      } else {
        currentDay++;
        if (currentDay > seasonDays) {
          currentDay = 1;
          // Advance season
          const seasons = ['spring', 'summer', 'fall', 'winter'];
          const idx = seasons.indexOf(currentSeason);
          currentSeason = seasons[(idx + 1) % 4];
          if (currentSeason === 'spring') currentYear++;
        }
        currentPhase = 'morning';
        phaseStartsAt = now();
        phaseEndsAt = phaseStartsAt + FARM_MORNING_MS;
        daysStartedAt = now();
        daysEndsAt = daysStartedAt + FARM_DAY_MS;
        // Check for year end
        if (currentYear > FARM_YEAR_SEASONS) {
          currentPhase = 'over';
          phaseStartsAt = now();
          phaseEndsAt = now();
          daysStartedAt = now();
          daysEndsAt = now();
          finished = true;
        }
      }
    } else if (currentPhase === 'festival') {
      // Festival ends: run Crop Fair, then advance to next season morning
      runCropFair();

      if (currentDay >= seasonDays) {
        currentDay = 1;
        const seasons = ['spring', 'summer', 'fall', 'winter'];
        const idx = seasons.indexOf(currentSeason);
        currentSeason = seasons[(idx + 1) % 4];
        if (currentSeason === 'spring') currentYear++;
        currentPhase = 'morning';
        phaseStartsAt = now();
        phaseEndsAt = phaseStartsAt + FARM_MORNING_MS;
        daysStartedAt = now();
        daysEndsAt = daysStartedAt + FARM_DAY_MS;
        // Check for year end
        if (currentYear > FARM_YEAR_SEASONS) {
          currentPhase = 'over';
          phaseStartsAt = now();
          phaseEndsAt = now();
          finished = true;
        }
      } else {
        currentPhase = 'morning';
        phaseStartsAt = now();
        phaseEndsAt = phaseStartsAt + FARM_MORNING_MS;
        daysStartedAt = now();
        daysEndsAt = daysStartedAt + FARM_DAY_MS;
      }
    }

    // Auto-harvest at morning transition (harvest → morning)
    // This runs when phase changes TO morning (from harvest or festival)
    if (currentPhase === 'morning' && (prevPhase === 'harvest' || prevPhase === 'festival')) {
      autoHarvestReadyCrops();
    }

    // Reset harvested tiles for new day
    if (currentPhase === 'morning') {
      for (let i = 0; i < grid.length; i++) {
        if (grid[i].harvested) {
          grid[i] = createTile();
        }
      }
    }

    tellAll({
      t: 'farm.state',
      round: roundId,
      day: currentDay,
      season: currentSeason,
      year: currentYear,
      phase: currentPhase,
      phaseStartsAt,
      phaseEndsAt,
      startsAt: daysStartedAt,
      endsAt: daysEndsAt,
      seat: 0,
      grid,
      players: playerList(),
      code,
    });

    if (currentPhase === 'morning') {
      if (finished) {
        party.rest();
      } else {
        daysStartedAt = now();
        daysEndsAt = daysStartedAt + FARM_DAY_MS;
      }
    }

    // Start tick timer for growing phase
    if (currentPhase === 'growing' && !finished) {
      arm(tick, FARM_TICK_MS);
    }
  }

  // Auto-harvest all ready crops at normal quality when day transitions to morning
  function autoHarvestReadyCrops() {
    const changed = [];
    const harvestResults = [];

    for (let i = 0; i < grid.length; i++) {
      const tile = grid[i];
      if (tile.crop && tile.stage >= 5 && !tile.harvested) {
        // Harvest at normal quality (no water bonus for auto-harvest)
        const cropDef = FARM_CROPS[tile.crop];
        if (!cropDef) continue;
        const score = Math.round(cropDef.baseScore * FARM_QUALITY.normal * FARM_SEASON_SCORE_MULT[currentSeason]);
        const seat = Math.floor(i / FARM_GRID_TILES);
        const player = members.find((p) => p.seat === seat);
        if (player) {
          player.score = (player.score || 0) + score;
          player.cropsHarvested = (player.cropsHarvested || 0) + 1;
        }

        harvestResults.push({
          index: i,
          crop: tile.crop,
          quality: 'normal',
          score,
          auto: true,
        });

        tile.harvested = true;
        tile.crop = null;
        tile.stage = 0;
        tile.watered = false;
        tile.wateredTicks = 0;
        tile.totalGrowthTicks = 0;
        tile.plantedDay = 0;
        tile.readyAt = 0;

        changed.push({ index: i, ...tile, harvestResult: harvestResults[harvestResults.length - 1] });
      }
    }

    if (changed.length > 0) {
      broadcastDelta(changed, { players: true });
    }
  }

  // Festival "Crop Fair" - judge best crops, award prizes
  function runCropFair() {
    const submissions = [];

    // Each player submits their best ready crop (highest baseScore * qualityMult)
    for (const player of members) {
      if (player.left) continue;
      const startIndex = player.seat * FARM_GRID_TILES;
      const endIndex = startIndex + FARM_GRID_TILES;
      let bestCrop = null;
      let bestValue = -1;

      for (let i = startIndex; i < endIndex; i++) {
        const tile = grid[i];
        if (tile.crop && tile.stage >= 5 && !tile.harvested) {
          const cropDef = FARM_CROPS[tile.crop];
          if (!cropDef) continue;
          const quality = calculateQuality(tile);
          const qualityMult = FARM_QUALITY[quality];
          const value = cropDef.baseScore * qualityMult;
          if (value > bestValue) {
            bestValue = value;
            bestCrop = { index: i, crop: tile.crop, quality, baseScore: cropDef.baseScore, qualityMult };
          }
        }
      }

      if (bestCrop) {
        submissions.push({ player, ...bestCrop });
      }
    }

    if (submissions.length === 0) return;

    // Judge: score = qualityMult * baseScore * random(0.8, 1.2)
    const judged = submissions.map((s) => {
      const randomFactor = 0.8 + Math.random() * 0.4; // 0.8 to 1.2
      const score = Math.round(s.qualityMult * s.baseScore * randomFactor);
      return { ...s, judgedScore: score };
    });

    // Sort by judgedScore descending
    judged.sort((a, b) => b.judgedScore - a.judgedScore);

    // Award prizes
    const prizes = [200, 100, 50, 25];
    const results = judged.map((s, rank) => {
      const prize = prizes[rank] || 0;
      s.player.score = (s.player.score || 0) + prize;
      return {
        seat: s.player.seat,
        name: s.player.name,
        crop: s.crop,
        quality: s.quality,
        baseScore: s.baseScore,
        judgedScore: s.judgedScore,
        rank: rank + 1,
        prize,
      };
    });

    // Broadcast festival results
    tellAll({
      t: 'farm.festivalResults',
      round: roundId,
      results,
    });
  }

  // --- Validation functions ---
  function validatePlant(p, m) {
    if (!p) return tell(p, { t: 'error', code: 'wrong_state' });
    if (currentPhase !== 'morning') return tell(p, { t: 'error', code: 'wrong_phase' });

    const tileIdx = m.tile;
    if (tileIdx < 0 || tileIdx >= TOTAL_TILES) return tell(p, { t: 'error', code: 'bad_tile' });

    const seat = Math.floor(tileIdx / FARM_GRID_TILES);
    if (seat !== p.seat) return tell(p, { t: 'error', code: 'not_your_tile' });

    const tile = grid[tileIdx];
    if (tile.crop) return tell(p, { t: 'error', code: 'tile_occupied' });

    const cropDef = FARM_CROPS[m.crop];
    if (!cropDef) return tell(p, { t: 'error', code: 'bad_crop' });
    if (cropDef.season !== currentSeason) return tell(p, { t: 'error', code: 'wrong_season' });

    // Rate limit
    if (now() - (p.lastActionAt || 0) < FARM_ACTION_COOLDOWN_MS) {
      return tell(p, { t: 'error', code: 'rate_limited' });
    }
    p.lastActionAt = now();

    plantCrop(grid, tileIdx, m.crop, currentDay);
    p.cropsPlanted = (p.cropsPlanted || 0) + 1;
    broadcastDelta([{ index: tileIdx, ...grid[tileIdx] }]);
  }

  function validateWater(p, m) {
    if (!p) return tell(p, { t: 'error', code: 'wrong_state' });
    if (currentPhase !== 'growing') return tell(p, { t: 'error', code: 'wrong_phase' });

    const tileIdx = m.tile;
    if (tileIdx < 0 || tileIdx >= TOTAL_TILES) return tell(p, { t: 'error', code: 'bad_tile' });

    const seat = Math.floor(tileIdx / FARM_GRID_TILES);
    if (seat !== p.seat) return tell(p, { t: 'error', code: 'not_your_tile' });

    const tile = grid[tileIdx];
    if (!tile.crop || tile.stage >= 5) return tell(p, { t: 'error', code: 'bad_tile' });

    // Water cooldown per tile
    if (now() - (tile.lastWateredAt || 0) < FARM_WATER_COOLDOWN_MS) {
      return tell(p, { t: 'error', code: 'cooldown' });
    }

    waterCrop(tile);
    tile.lastWateredAt = now();
    broadcastDelta([{ index: tileIdx, stage: Math.floor(tile.stage), watered: true, wateredTicks: tile.wateredTicks, totalGrowthTicks: tile.totalGrowthTicks, readyAt: tile.readyAt }]);
  }

  function validateHarvest(p, m) {
    if (!p) return tell(p, { t: 'error', code: 'wrong_state' });
    if (currentPhase !== 'harvest') return tell(p, { t: 'error', code: 'wrong_phase' });

    const tileIdx = m.tile;
    if (tileIdx < 0 || tileIdx >= TOTAL_TILES) return tell(p, { t: 'error', code: 'bad_tile' });

    const seat = Math.floor(tileIdx / FARM_GRID_TILES);
    if (seat !== p.seat) return tell(p, { t: 'error', code: 'not_your_tile' });

    const tile = grid[tileIdx];
    if (!tile.crop || tile.stage < 5) return tell(p, { t: 'error', code: 'not_ready' });
    if (tile.harvested) return tell(p, { t: 'error', code: 'already_harvested' });

    const quality = calculateQuality(tile);
    const score = calculateScore(tile.crop, quality, currentSeason);
    p.score = (p.score || 0) + score;
    p.cropsHarvested = (p.cropsHarvested || 0) + 1;

    const harvestResult = {
      crop: tile.crop,
      quality,
      score,
    };

    tile.harvested = true;
    tile.crop = null;
    tile.stage = 0;
    tile.watered = false;
    tile.wateredTicks = 0;
    tile.totalGrowthTicks = 0;
    tile.plantedDay = 0;
    tile.readyAt = 0;

    broadcastDelta([{ index: tileIdx, ...grid[tileIdx], harvestResult }]);
  }

  function validateHarvestAll(p) {
    if (!p) return tell(p, { t: 'error', code: 'wrong_state' });
    if (currentPhase !== 'harvest') return tell(p, { t: 'error', code: 'wrong_phase' });

    const startIndex = p.seat * FARM_GRID_TILES;
    const endIndex = startIndex + FARM_GRID_TILES;
    const results = [];
    const changed = [];

    for (let i = startIndex; i < endIndex; i++) {
      const tile = grid[i];
      if (tile.crop && tile.stage >= 5 && !tile.harvested) {
        const quality = calculateQuality(tile);
        const score = calculateScore(tile.crop, quality, currentSeason);
        p.score = (p.score || 0) + score;
        p.cropsHarvested = (p.cropsHarvested || 0) + 1;

        results.push({ crop: tile.crop, quality, score });
        tile.harvested = true;
        tile.crop = null;
        tile.stage = 0;
        tile.watered = false;
        tile.wateredTicks = 0;
        tile.totalGrowthTicks = 0;
        tile.plantedDay = 0;
        tile.readyAt = 0;

        changed.push({ index: i, ...grid[i], harvestResult: results[results.length - 1] });
      }
    }

    if (changed.length > 0) {
      broadcastDelta(changed);
    }
    // cropsPlanted is a lifetime counter, do not decrement on harvest
  }

  // --- Edge case handlers ---
  function changed(p) {
    if (party.state !== 'over') {
      if (members.size < FARM_MIN_PLAYERS) return finishRoom();
      p.online = false;
      tellAll({ t: 'farm.players', round: roundId, players: playerList() });
    }
  }

  function resend(p) {
    tellFullState(p);
    tell(p, { t: 'farm.players', round: roundId, players: playerList() });
  }

  function finishRoom() {
    finished = true;
    currentPhase = 'over';
    // Party will handle cleanup via rest()
    party.rest();
  }

  function act(p, m) {
    if (m.round !== roundId) return undefined;
    if (currentPhase === 'over') {
      if (m.t === 'rematch') return party.vote(p);
      return false;
    }

    switch (m.t) {
      case 'farm.plant':
        return validatePlant(p, m);
      case 'farm.water':
        return validateWater(p, m);
      case 'farm.harvest':
        return validateHarvest(p, m);
      case 'farm.harvestAll':
        return validateHarvestAll(p);
      default:
        return undefined;
    }
  }

  function start(here) {
    // Initialize seats
    here.forEach((p, i) => {
      Object.assign(p, {
        seat: i,
        online: true,
        left: false,
        voted: false,
        score: 0,
        cropsPlanted: 0,
        cropsHarvested: 0,
        lastActionAt: 0,
      });
    });

    // Initialize grid
    grid = createInitialGrid();

    // Generate round ID using randomBytes (NOT Date.now() pattern)
    roundId = randomBytes(16).toString('base64url');

    // Initialize timing
    currentPhase = 'morning';
    phaseStartsAt = now();
    phaseEndsAt = phaseStartsAt + FARM_MORNING_MS;
    daysStartedAt = now();
    daysEndsAt = daysStartedAt + FARM_DAY_MS;
    currentDay = 1;
    currentSeason = 'spring';
    currentYear = 1;

    // Broadcast initial state
    tellAll({
      t: 'farm.state',
      round: roundId,
      day: currentDay,
      season: currentSeason,
      year: currentYear,
      phase: currentPhase,
      phaseStartsAt,
      phaseEndsAt,
      startsAt: daysStartedAt,
      endsAt: daysEndsAt,
      seat: 0,
      grid,
      players: playerList(),
      code,
    });

    // Start the timer
    arm(advancePhase, FARM_MORNING_MS);
  }

  // --- Party hook: admit for mid-game joins ---
  function admit(id) {
    // Allow mid-season joins with empty grid
    const existing = getPlayerById(id);
    if (existing) return null;
    const newSeat = members.size;
    if (newSeat >= FARM_MAX_PLAYERS) return null;
    // Return player with game-specific state initialized; party.js will set online=true and call resend()
    return {
      id,
      seat: newSeat,
      score: 0,
      cropsPlanted: 0,
      cropsHarvested: 0,
      lastActionAt: 0,
      left: false,
      voted: false,
    };
  }

  // --- Open party ---
  party.open();

  const { room } = party;
  return {
    get state() { return FARM_PHASES.includes(currentPhase) ? 'farming' : currentPhase; },
    get finished() { return finished; },
    attach: room.attach,
    detach: room.detach,
    join: room.join,
    message: room.message,
  };
}