// Chế độ Relay Rush: vẽ theo lượt trong 4 vòng, 30 giây/ lượt.
// Sử dụng cùng hệ thống vẽ (draw.set/trim/sync), trạng thái turn, timer, điểm cộng.
// 
// deps: như party.js, thêm { now, setTimeout, clearTimeout }.
// Tạo phòng: ghép ngẫu nhiên { players: [{id, since}] }, phòng riêng { players: [{id, name}], code }.
import {
  MAX_OPS, RELAY_MAX_PLAYERS, RELAY_ROUNDS, RELAY_TURN_MS,
} from '../shared/config.js';
import { cleanOps, setOp } from '../shared/ops.js';
import { createParty } from './party.js';
import { RELAY_PHASES } from '../shared/protocol.js';

// Fisher-Yates shuffle (same as shared/ops.shuffle)
function shuffle(list, random) {
  const order = [...list];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function createRelay(deps, { players, code }) {
  const { now, setTimeout, clearTimeout } = deps;
  
  // Phần chung: sảnh, đếm ngược, đóng, rematch
  const party = createParty(deps, { players, code }, {
    mode: 'relay', 
    max: RELAY_MAX_PLAYERS, 
    last: 'over', 
    names: true,
    start, 
    changed, 
    act, 
    admit,
    resend(p) { tellState(p); tell(p, { t: 'relay.players', round: roundId, players: playerList() }); },
    closed: stopTimers,
  });
  const { members, all, tell, tellAll, arm } = party;

  // --- Trạng thái trận ---
  let roundId = null; // mã trận hiện tại
  let turn = 1; // lượt hiện tại (1..totalTurns)
  let totalTurns = 0; // players * rounds
  let seats = []; // [{id, seat, online, left, score, gained, turnOps, turnColors}]
  let drawer = null; // người đang vẽ (slot tương ứng seats)
  let phase = 'draw'; // 'draw' | 'result' | 'over'
  let startsAt = 0, endsAt = 0; // mốc thời gian lượt hiện tại
  let timer = null; // mốc hết giờ
  let finished = false;

  // --- Timer ---
  const stopTimers = () => deps.clearTimeout(timer);

  // --- Gửi ---
  function playerList() {
    return members.map((m) => ({
      seat: m.seat, 
      score: m.score, 
      gained: m.gained,
      status: m.left ? 'left' : !m.online ? 'offline' : m === drawer ? 'drawing' : 'waiting',
    }));
  }

  // Khung vẽ tạm (ops) của lượt hiện tại; gửi lại cho drawer khi nối lại
  let liveOps = [];

  function tellState(p) {
    tell(p, {
      t: 'relay.state',
      round: roundId,
      turn,
      turns: totalTurns,
      seat: p.seat,
      phase,
      startsAt,
      endsAt,
      current: drawer ? drawer.seat : null,
      ops: p === drawer ? structuredClone(liveOps) : undefined,
      players: playerList(),
      ...(code && { code }),
    });
  }

  function broadcast() {
    const base = {
      t: 'relay.state',
      round: roundId,
      turn,
      turns: totalTurns,
      current: drawer ? drawer.seat : null,
      phase,
      startsAt,
      endsAt,
      players: playerList(),
      ...(code && { code }),
    };
    all().forEach((p) => {
      const msg = { ...base, seat: p.seat };
      if (p === drawer) msg.ops = structuredClone(liveOps);
      tell(p, msg);
    });
  }

  // --- Lượt ---
  function nextTurn() {
    stopTimers();
    
    // Cộng điểm cho người vừa vẽ
    if (drawer && !finished) {
      const strokes = drawer.turnOps.length;
      const colors = new Set(drawer.turnColors).size;
      const points = drawer.turnOps.reduce((n, op) => n + (op.p ? op.p.length / 2 : 0), 0);
      const quality = Math.min(40, Math.round(strokes / 4));
      const colorVariety = Math.min(20, colors * 4);
      drawer.gained = Math.min(80, 20 + quality + colorVariety);
      drawer.score += drawer.gained;
    }
    
    // Chuyển lượt hoặc kết thúc
    if (turn >= totalTurns) {
      finish();
      return;
    }
    
    // Xác định người chơi tiếp theo
    const currentIdx = seats.findIndex((s) => s.id === drawer.id);
    const nextIdx = (currentIdx + 1) % seats.length;
    drawer = seats[nextIdx];
    
    // Reset ops cho lượt mới
    liveOps = [];
    turn++;
    
    // Bắt đầu timer 30s cho lượt mới
    startsAt = now();
    endsAt = startsAt + RELAY_TURN_MS;
    phase = 'draw';
    
    broadcast();
    arm(nextTurn, RELAY_TURN_MS);
  }

  function finish() {
    finished = true;
    phase = 'over';
    stopTimers();
    broadcast();
    // Tự động đóng phòng sau 'over' (không cần người chơi bấm)
    party.rest();
  }

  // --- Vẽ (gửi đến drawer) ---
  function draw(p, m) {
    if (p !== drawer || phase !== 'draw') return;
    
    if (m.t === 'draw.set') {
      const ops = drawer.turnOps;
      if (!setOp(ops, m.i, m.op, RELAY_LAYOUT)) {
        tell(p, { t: 'error', code: 'bad_op' });
        return;
      }
      if (m.op.c) drawer.turnColors.add(m.op.c);
      liveOps = structuredClone(ops);
      broadcast();
      return;
    }
    
    if (m.t === 'draw.trim') {
      if (m.n > drawer.turnOps.length) {
        tell(p, { t: 'error', code: 'bad_op' });
        return;
      }
      drawer.turnOps.length = m.n;
      liveOps = structuredClone(drawer.turnOps);
      broadcast();
      return;
    }
    
    if (m.t === 'draw.sync') {
      drawer.turnOps = cleanOps(m.ops, RELAY_LAYOUT);
      drawer.turnColors = new Set(drawer.turnOps.filter((op) => op.c).map((op) => op.c));
      liveOps = structuredClone(drawer.turnOps);
      broadcast();
      return;
    }
    
    if (m.t === 'draw.final' || m.t === 'done') {
      nextTurn();
      return;
    }
    
    tell(p, { t: 'error', code: 'bad_op' });
  }

  // --- Message từ client ---
  function act(p, m) {
    if (m.round !== roundId) return undefined;
    
    if (phase === 'over') {
      if (m.t === 'rematch') return party.vote(p);
      return false;
    }
    
    if (m.t === 'done' || m.t === 'draw.final') {
      nextTurn();
      return undefined;
    }
    
    // Bỏ qua các message guess (không có gợi ý/đoán trong relay)
    if (m.t.startsWith('guess.')) return undefined;
    
    if (p !== drawer) return undefined;
    
    draw(p, m);
    return undefined;
  }

  // --- Vào/ra ---
  function start(here) {
    seats = shuffle(here, Math.random);
    seats.forEach((p, i) => Object.assign(p, {
      seat: i,
      online: true,
      left: false,
      voted: false,
      score: 0,
      gained: 0,
      turnOps: [],
      turnColors: new Set(),
    }));
    
    drawer = seats[0];
    totalTurns = members.length * RELAY_ROUNDS;
    roundId = Date.now().toString(36) + Math.random().toString(36).slice(2);
    turn = 1;
    phase = 'draw';
    startsAt = now();
    endsAt = startsAt + RELAY_TURN_MS;
    
    broadcast();
    arm(nextTurn, RELAY_TURN_MS);
  }

  function changed(p) {
    if (finished) return;
    
    // Nếu người vẽ rời, chuyển lượt cho người tiếp theo (hoặc kết thúc nếu không còn ai)
    if (p === drawer && p.left) {
      nextTurn();
    }
    
    tellAll({ t: 'relay.players', round: roundId, players: playerList() });
    
    // Kiểm tra kết thúc
    if (turn > totalTurns) {
      finish();
    }
  }

  // Mở sảnh
  party.open();

  const { room } = party;
  return {
    get state() { return RELAY_PHASES.includes(phase) ? 'relaying' : phase; },
    get finished() { return finished; },
    attach: room.attach,
    detach: room.detach,
    join: room.join,
    message: room.message,
  };
}

export const RELAY_MAX_TURNS = RELAY_MAX_PLAYERS * RELAY_ROUNDS;