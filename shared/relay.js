// Luật chế độ Relay Rush: vẽ theo lượt trong 4 vòng, 30 giây/ lượt.
// Quan điểm: tối thiểu, dùng sẵn hệ thống vẽ (draw.set/trim/sync), trạng thái turn, timer, điểm.

export const RELAY_MAX_PLAYERS = 4;
export const RELAY_MIN_PLAYERS = 2;
export const RELAY_ROUNDS = 4;
export const RELAY_TURN_MS = 30_000; // 30 seconds per turn
export const RELAY_LAYOUT = 4; // use layout 4, single piece canvas (1200×1200)

// Seats: [0, 1, 2, 3] order; current turn index 0..(players*rounds-1)
export function relayOrder(players) {
  // Return array [0,1,...,players-1] indicating turn order
  return [...Array(players).keys()];
}

export function relayTurns(players) {
  // Total turns across all rounds
  return players * RELAY_ROUNDS;
}

// Simple scoring for a relay turn contribution.
// strokes: number of stroke ops contributed this turn
// colors: number of distinct non-zero colors used
// points: total points accumulated for this drawing (sum of stroke point counts)
// maxPoints: MAX_POINTS constant from config
export function relayTurnScore({ strokes, colors, points, maxPoints }) {
  // Base participation + quality
  const quality = Math.min(40, Math.round((points / maxPoints) * 40));
  const colorVariety = Math.min(20, colors * 4);
  return 20 + quality + colorVariety; // up to 80 per turn
}

// Completion bonus for whole drawing at end of all rounds.
export function relayCompletionScore({ totalOps, minOps = 3 }) {
  // If drawing has enough strokes, give completion bonus up to 40
  if (totalOps >= minOps) {
    return Math.min(40, Math.round((totalOps / (12 * RELAY_ROUNDS)) * 40));
  }
  return 0;
}

// Check if a relay drawing has enough content to be "finished".
export function isRelayComplete(ops) {
  // At least 3 strokes across all 4 rounds
  return ops.length >= 3;
}