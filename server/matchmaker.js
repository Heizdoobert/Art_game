import { MATCH_WAIT_MS, SAVED_HALF_AFTER_MS } from '../shared/config.js';

const MAX_ROOM = 4;

// waiting: [{id, since}] (id số, since epoch ms) -> {rooms: [[id, ...]], saved: [id]}; ai không có tên thì chờ tiếp.
export function planRooms(waiting, now, isBlocked) {
  const queue = [...waiting].sort((a, b) => a.since - b.since || a.id - b.id);
  const rooms = [];
  let lone = queue;

  // Mốc chờ tính theo cả hàng đợi (số người, tuổi người lâu nhất), kể cả người bị chặn.
  if (queue.length >= 2 && now - queue[0].since >= MATCH_WAIT_MS[Math.min(queue.length, MAX_ROOM)]) {
    const memo = new Map(); // isBlocked tốn một truy vấn DB: mỗi cặp chỉ hỏi một lần
    const blocked = (a, b) => {
      const key = a.id < b.id ? `${a.id},${b.id}` : `${b.id},${a.id}`;
      if (!memo.has(key)) memo.set(key, isBlocked(a.id, b.id));
      return memo.get(key);
    };
    const fits = (p, room) => room.every((q) => !blocked(p, q));

    // Bước 1: xếp từng phòng từ người lâu nhất, chia đều số người còn lại.
    lone = [];
    let rest = queue;
    while (rest.length) {
      const size = Math.ceil(rest.length / Math.ceil(rest.length / MAX_ROOM));
      const room = [rest[0]];
      const skipped = [];
      for (const p of rest.slice(1)) (room.length < size && fits(p, room) ? room : skipped).push(p);
      if (room.length > 1) rooms.push(room);
      else lone.push(room[0]);
      rest = skipped;
    }

    // Bước 2: người dư vào phòng ít người nhất còn chỗ, không được thì rút một người hợp (mới nhất)
    // từ phòng >= 3 (phòng đông nhất) để ghép cặp. Xếp được ai thì xét lại từ đầu.
    const repair = (p) => {
      const open = rooms.filter((r) => r.length < MAX_ROOM).sort((a, b) => a.length - b.length)
        .find((r) => fits(p, r));
      if (open) return open.push(p);
      for (const room of rooms.filter((r) => r.length >= 3).reverse().sort((a, b) => b.length - a.length)) {
        const i = room.findLastIndex((q) => !blocked(p, q));
        if (i >= 0) return rooms.push([p, ...room.splice(i, 1)]);
      }
      return 0;
    };
    for (let i = 0; i < lone.length;) {
      if (repair(lone[i])) {
        lone.splice(i, 1);
        i = 0;
      } else i++;
    }
  }

  return {
    rooms: rooms.map((r) => r.map((p) => p.id)),
    saved: lone.filter((p) => now - p.since >= SAVED_HALF_AFTER_MS).map((p) => p.id),
  };
}
