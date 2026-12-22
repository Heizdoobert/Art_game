// Thay web/net.js trong bản GitHub Pages: không có server, nên chính trình duyệt chạy luật phòng (server/room.js)
// cho một người, ghép với nửa tranh mẫu. Không đụng DOM.
import { createRoom } from '../server/room.js';

export const SOLO = true;
export const HOME = './';
// scripts/build-pages.js điền địa chỉ server chơi nhiều người; rỗng thì trang chỉ có bản một mình.
export const ONLINE = '';

const ME = 1;
const SEEN = 'seen-halves';

const load = async (name) => {
  const res = await fetch(`./data/${name}.json`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
};

// Trình duyệt chặn localStorage thì chỉ mất việc nhớ hình đã gặp.
const readSeen = () => {
  try {
    const list = JSON.parse(localStorage.getItem(SEEN));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
};
const writeSeen = (list) => { try { localStorage.setItem(SEEN, JSON.stringify(list)); } catch { /* bỏ qua */ } };

export function createNet({ onMessage, onDown }) {
  let data = null;
  let room = null;

  // Trả lời sau khi hàm gọi chạy xong, giống như qua mạng.
  const emit = (msg) => queueMicrotask(() => onMessage(structuredClone(msg)));

  // Ưu tiên hình chưa gặp; gặp hết thì bắt đầu lại.
  function pickHalf() {
    const all = data.halves.map((h, i) => ({ ...h, i }));
    let seen = readSeen();
    if (all.every((h) => seen.includes(h.i))) seen = seen.slice(-1);
    const fresh = all.filter((h) => !seen.includes(h.i));
    const h = fresh[Math.floor(Math.random() * fresh.length)];
    writeSeen([...seen, h.i]);
    return { savedHalfId: h.i, kind: 'seed', promptId: h.prompt, side: h.side, ops: h.ops };
  }

  function play() {
    room = createRoom({
      // savePicture lỗi là đường có sẵn của phòng: vẫn xem và tải được tranh, chỉ không có liên kết.
      store: { isBlocked: () => false, savePicture() { throw new Error('không có server'); } },
      prompts: data.prompts,
      now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer),
      random: Math.random,
      randomBytes: () => ({ toString: () => crypto.randomUUID() }),
      send: (_, msg) => emit(msg),
      onExit() {},
      onClose() { room = null; },
      onError() {},
    }, { players: [{ id: ME }], half: pickHalf() });
  }

  return {
    send(msg) {
      if (!data) return false;
      if (msg.t === 'queue.join') {
        if (!room) play();
      } else room?.message(ME, structuredClone(msg));
      return true;
    },
    async open() {
      try {
        const [prompts, halves] = await Promise.all([load('prompts'), load('seed-halves')]);
        data = { prompts, halves };
        emit({ t: 'welcome', state: 'idle' });
      } catch {
        onDown();
        setTimeout(() => this.open(), 3000);
      }
    },
    stop() {},
    now: Date.now,
  };
}

// Không có kho tranh: giao diện tự ẩn liên kết, báo cáo, chặn và gỡ mảnh.
export async function api() { throw 'not_found'; }
