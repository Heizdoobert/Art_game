// Farm mode logic: crops, growth, seasons, scoring, quality
import {
  FARM_MAX_PLAYERS, FARM_GRID_TILES, FARM_CROPS, FARM_QUALITY,
  FARM_WATER_BOOST, FARM_SEASON_SCORE_MULT, FARM_YEAR_SEASONS,
  FARM_SEASON_DAYS,
} from './config.js';

// Export phases and statuses (defined in protocol.js, re-export here)
export const FARM_PHASES = ['morning', 'growing', 'harvest', 'festival', 'over'];
export const FARM_STATUSES = ['planting', 'waiting', 'offline', 'left'];

// Re-export crop definitions for convenience
export { FARM_CROPS, FARM_QUALITY, FARM_SEASON_SCORE_MULT };

// Create an empty tile
export function emptyTile() {
  return {
    crop: null, stage: 0, watered: false, wateredTicks: 0, totalGrowthTicks: 0,
    plantedDay: 0, readyAt: 0, harvested: false,
  };
}

// Create the full grid (4 players × 100 tiles each)
export function createInitialGrid() {
  return Array(FARM_MAX_PLAYERS * FARM_GRID_TILES).fill(null).map(() => emptyTile());
}

// Calculate quality based on watering consistency
export function rollQuality(seed = Math.random) {
  return (wateredTicks, totalGrowthTicks) => {
    if (totalGrowthTicks === 0) return 'normal';
    const waterRatio = wateredTicks / totalGrowthTicks;
    if (waterRatio >= 0.9) return 'star';
    if (waterRatio >= 0.7) return 'gold';
    if (waterRatio >= 0.4) return 'silver';
    return 'normal';
  };
}

// Calculate score for a harvested crop
export function calculateScore(crop, quality, season) {
  const def = FARM_CROPS[crop];
  if (!def) return 0;
  return Math.round(def.baseScore * FARM_QUALITY[quality] * FARM_SEASON_SCORE_MULT[season]);
}

// Calculate quality from tile state (per plan: waterRatio = wateredTicks / totalGrowthTicks)
export function calculateQuality(tile) {
  if (tile.totalGrowthTicks === 0) return 'normal';
  const waterRatio = tile.wateredTicks / tile.totalGrowthTicks;
  // Normal: < 40%, Silver: 40-69%, Gold: 70-89%, Star: 90%+
  if (waterRatio >= 0.9) return 'star';
  if (waterRatio >= 0.7) return 'gold';
  if (waterRatio >= 0.4) return 'silver';
  return 'normal';
}

// Check if a tile is ready to harvest
export function isReady(tile) {
  return tile.crop && tile.stage >= 5 && !tile.harvested;
}

// Get the season key for a tile's crop
export function getCropSeason(tile) {
  if (!tile.crop) return null;
  const def = FARM_CROPS[tile.crop];
  return def ? def.season : null;
}

// Generate tile colors based on crop type
export function getCropColor(crop) {
  const colors = {
    parsnip: '#88c070', potato: '#738275', cauliflower: '#81a1c1',
    tomato: '#bf616a', corn: '#ebcb8b', melon: '#a3be8c',
    pumpkin: '#dante95', eggplant: '#b48ead', yam: '#88c070',
    winter_root: '#81a1c1', snow_yam: '#ebcb8b', crocus: '#a3be8c',
  };
  return colors[crop] || '#616e73';
}

// Get growth stage color
export function getStageColor(stage, ready = false) {
  if (ready) return '#a3be8c';
  const colors = ['#2e3440', '#3b4252', '#4c566a', '#616e73', '#81a1c1', '#88c070'];
  return colors[Math.min(stage, colors.length - 1)];
}

// Get season name in Vietnamese
export function getSeasonName(season) {
  const names = {
    spring: 'Xuân', summer: 'Hạ', fall: 'Thu', winter: 'Đông',
  };
  return names[season] || season;
}

// Get phase display name
export function getPhaseName(phase) {
  const names = {
    morning: 'Sáng', growing: 'Trồng', harvest: 'Thu hoạch', festival: 'Lễ hội',
  };
  return names[phase] || phase;
}

// Get quality display name
export function getQualityName(quality) {
  const names = {
    normal: 'bình thường', silver: 'bạc', gold: 'vàng', star: 'ngôi sao',
  };
  return names[quality] || quality;
}

// Get crop display name
export function getCropName(crop) {
  const names = {
    parsnip: 'Cà phơ', potato: 'Khoai lang', cauliflower: 'Cầu cải',
    tomato: 'Cà chua', corn: 'Ngô', melon: 'Dưa hành',
    pumpkin: 'Bí ngô', eggplant: 'Cà tím', yam: 'Khoai',
    winter_root: 'Coca', snow_yam: 'Khoai tuyết', crocus: 'Crocus',
  };
  return names[crop] || crop;
}

// Check if it's the right season for a crop
export function isRightSeason(crop, season) {
  const def = FARM_CROPS[crop];
  return def && def.season === season;
}

// Get valid crops for a season
export function getValidCrops(season) {
  return Object.keys(FARM_CROPS).filter(crop => isRightSeason(crop, season));
}

// Calculate tile index from seat and local index
export function tileIndex(seat, localIndex) {
  return seat * FARM_GRID_TILES + localIndex;
}

// Get seat from global tile index
export function tileSeat(tileIndex) {
  return Math.floor(tileIndex / FARM_GRID_TILES);
}

// Get local tile index from global index
export function localTileIndex(tileIndex) {
  return tileIndex % FARM_GRID_TILES;
}

// Check if player owns the tile
export function ownsTile(tileIndex, playerSeat) {
  return tileSeat(tileIndex) === playerSeat;
}

// Grow crop using the FIXED formula: base per tick = 5 / (days * 70)
export function growCrop(tile, cropDef, season, nowFn) {
  if (!tile.crop) return;
  
  const ticksPerDay = 70; // FARM_DAY_MS / FARM_TICK_MS = 70000 / 1000 = 70
  const totalTicks = cropDef.days * ticksPerDay;
  const basePerTick = 5 / totalTicks; // FIXED formula: reaches stage 5 in cropDef.days
  const boost = tile.watered ? FARM_WATER_BOOST : 1.0;
  const seasonMult = cropDef.season === season ? 1.2 : 0.8;
  
  tile.stage = Math.min(5, tile.stage + basePerTick * boost * seasonMult);
  tile.totalGrowthTicks++;
  if (tile.watered) tile.wateredTicks++;
  tile.watered = false; // CRITICAL: reset after growth tick
  
  if (tile.stage >= 5) {
    tile.stage = 5;
    tile.readyAt = nowFn ? nowFn() : Date.now();
  }
}

// Plant a crop on a tile
export function plantCrop(grid, tileIndex, cropName, currentDay) {
  if (tileIndex < 0 || tileIndex >= grid.length) return false;
  const tile = grid[tileIndex];
  if (tile.crop !== null) return false; // Tile occupied
  
  const cropDef = FARM_CROPS[cropName];
  if (!cropDef) return false;
  
  grid[tileIndex] = {
    crop: cropName,
    stage: 0,
    watered: false,
    wateredTicks: 0,
    totalGrowthTicks: 0,
    plantedDay: currentDay,
    readyAt: 0,
    harvested: false,
  };
  return true;
}

// Water a crop
export function waterCrop(tile) {
  if (!tile.crop || tile.stage >= 5) return false;
  tile.watered = true;
  return true;
}

// Harvest a crop
export function harvestCrop(tile, cropName, season) {
  if (!tile.crop || tile.stage < 5) return null;
  
  const quality = calculateQuality(tile);
  const score = calculateScore(cropName, quality, season);
  
  // Reset tile (don't clear crop yet, mark as harvested to clear later)
  const oldCrop = tile.crop;
  const oldReadyAt = tile.readyAt;
  tile.crop = null;
  tile.stage = 0;
  tile.watered = false;
  tile.wateredTicks = 0;
  tile.totalGrowthTicks = 0;
  tile.plantedDay = 0;
  tile.readyAt = 0;
  tile.harvested = true;
  
  return { crop: oldCrop, quality, score, readyAt: oldReadyAt };
}

// Harvest all ready crops in a player's quadrant (seat × 100 tiles)
export function harvestAllCrops(grid, seat, season) {
  const startIndex = seat * FARM_GRID_TILES;
  const endIndex = startIndex + FARM_GRID_TILES;
  const results = [];
  
  for (let i = startIndex; i < endIndex; i++) {
    const tile = grid[i];
    if (tile.crop && tile.stage >= 5) {
      const result = harvestCrop(tile, tile.crop, season);
      if (result) {
        results.push({ ...result, index: i });
      }
    }
  }
  
  return results;
}