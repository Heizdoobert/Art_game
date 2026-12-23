// Chạy: npm start. Biến môi trường, đều không bắt buộc:
//   PORT           mặc định 3000
//   HOST           mặc định 127.0.0.1, chỉ máy này. Chơi trong LAN: HOST=0.0.0.0, máy khác mở http://<IP máy này>:3000
//   DB_PATH        mặc định data/game.sqlite; tên nên có ".sqlite" để git bỏ qua
//                  Mỗi lần ghi chặn server: ~180 ms trên ổ NTFS của dự án, ~18 ms trên ổ hệ thống. Nên trỏ sang ổ nhanh
//   PUBLIC_ORIGIN  ví dụ https://ve.example. Bắt buộc khi dùng tên miền; https thì cookie có Secure
//   TRUST_PROXY=1  chỉ khi có đúng một reverse proxy của ta đứng trước và nó ghi X-Forwarded-For
// Trên Render (có RENDER_EXTERNAL_URL) thì tự nhận địa chỉ công khai, và lấy địa chỉ người chơi từ CF-Connecting-IP.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wordErrors } from '../shared/answer.js';
import { LAYOUTS } from '../shared/layouts.js';
import { promptErrors, seedHalfErrors } from '../shared/protocol.js';
import { createAccess, createHttp } from './http.js';
import { createHub, every } from './hub.js';
import { LIMITS, addressKey, createCounter } from './limits.js';
import { openStore } from './store.js';

const DAY = 86_400_000;
const REAL_CLOCK = { now: Date.now, setTimeout, clearTimeout };

// Lỗi cấu hình hay dữ liệu: in đúng câu này, không in stack.
class StartError extends Error {}

function readJson(root, name) {
  const file = join(root, 'data', name);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new StartError(e.code === 'ENOENT' ? `Thiếu file ${file}` : `Không đọc được ${file}: ${e.message}`);
  }
}

function loadData(root) {
  const check = (name, errors) => {
    if (errors.length) throw new StartError(`data/${name} không hợp lệ:\n  ${errors.slice(0, 20).join('\n  ')}`);
  };
  const prompts = readJson(root, 'prompts.json');
  check('prompts.json', promptErrors(prompts));
  check('prompts.json', Object.keys(LAYOUTS).filter((n) => !prompts.some((p) => p.layouts.includes(Number(n))))
    .map((n) => `không có đề nào cho layout ${n}`));
  const seeds = readJson(root, 'seed-halves.json');
  check('seed-halves.json', seedHalfErrors(seeds, prompts));
  const words = readJson(root, 'words.json');
  check('words.json', wordErrors(words));
  check('words.json', words.length < 3 ? ['cần ít nhất 3 từ'] : []);
  return { prompts, seeds, words };
}

function checkOrigin(origin) {
  if (origin === undefined) return;
  if (!/^https?:/.test(origin) || !URL.canParse(origin) || new URL(origin).origin !== origin) {
    throw new StartError(`PUBLIC_ORIGIN phải có dạng https://ten-mien, không có đường dẫn: ${origin}`);
  }
}

// Test và load script truyền root, clock và limits riêng.
export async function startServer({
  port = 3000, host = '127.0.0.1', root = join(import.meta.dirname, '..'), dbPath = join(root, 'data', 'game.sqlite'),
  publicOrigin, trustProxy = false, clock = REAL_CLOCK, limits = {}, log = console.error,
} = {}) {
  checkOrigin(publicOrigin);
  const { prompts, seeds, words } = loadData(root);
  const store = openStore(dbPath);
  let hub, stopCleanup;
  try {
    store.seedHalves(seeds);
    store.cleanup(clock.now());

    const all = { ...LIMITS, ...limits };
    const access = createAccess({ store, clock, publicOrigin, trustProxy });
    hub = createHub({ store, prompts, words, access, clock, limits: all, log });
    stopCleanup = every(clock, DAY, () => store.cleanup(clock.now()), log);
    const server = createServer(
      { headersTimeout: 10_000, requestTimeout: 15_000, keepAliveTimeout: 5_000, maxHeaderSize: 8 * 1024 },
      createHttp({ store, prompts, root, access, clock, limits: all, onPieceRemoved: hub.pieceRemoved, log }),
    );
    server.maxConnections = all.connections;
    // Sau proxy thì mọi kết nối TCP đều là của proxy, nên chỉ còn giới hạn request theo địa chỉ thật ở http.js;
    // client giữ kết nối mà không gửi đủ header là việc của proxy.
    if (!trustProxy) {
      const connections = createCounter(all.httpPerAddress);
      server.on('connection', (socket) => {
        const release = connections(addressKey(socket.remoteAddress ?? ''));
        if (release) socket.on('close', release);
        else socket.destroy();
      });
    }
    server.on('upgrade', hub.upgrade);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
    server.on('error', log);

    let closing;
    return {
      port: server.address().port,
      store,
      hub,
      close: () => (closing ??= (async () => {
        stopCleanup();
        const stopped = new Promise((resolve) => server.close(resolve));
        await hub.close();
        server.closeAllConnections();
        await stopped;
        store.close();
      })()),
    };
  } catch (e) {
    stopCleanup?.();
    await hub?.close();
    store.close();
    throw e;
  }
}

if (import.meta.main) {
  const { PORT = '3000', HOST = '127.0.0.1', DB_PATH, TRUST_PROXY } = process.env;
  const { RENDER_EXTERNAL_URL } = process.env;
  const PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN || RENDER_EXTERNAL_URL;
  try {
    const port = Number(PORT);
    if (!/^\d+$/.test(PORT) || port > 65_535) throw new StartError(`PORT không hợp lệ: ${PORT}`);
    const app = await startServer({
      port, host: HOST, dbPath: DB_PATH || undefined, publicOrigin: PUBLIC_ORIGIN || undefined,
      trustProxy: RENDER_EXTERNAL_URL ? 'cloudflare' : TRUST_PROXY === '1',
    });
    // Lần hai thì tín hiệu dùng xử lý mặc định, tức dừng ngay.
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close());
    console.log(`Đang chạy: ${PUBLIC_ORIGIN || `http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${app.port}`} (Ctrl+C để dừng)`);
  } catch (e) {
    const known = { EADDRINUSE: `Cổng ${PORT} đang được dùng, thử PORT khác`, EADDRNOTAVAIL: `HOST không có trên máy này: ${HOST}` };
    console.error(e instanceof StartError ? e.message : known[e.code] ?? e);
    process.exitCode = 1;
  }
}
