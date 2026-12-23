// Giới hạn tần suất, chỉ trong RAM. IP không ghi xuống DB hay log.
import { isIP } from 'node:net';

// burst: số lượt dồn được; every: số ms để hồi một lượt.
export const LIMITS = {
  messages: { burst: 40, every: 50 }, // mỗi socket
  bytes: { burst: 256 * 1024, every: 1_000 / (128 * 1024) }, // mỗi socket
  strikes: { burst: 40, every: 1_000 }, // mỗi socket: số message bị bỏ trước khi bị ngắt
  connects: { burst: 40, every: 1_000 }, // mỗi địa chỉ
  newPlayers: { burst: 30, every: 60_000 }, // mỗi địa chỉ
  api: { burst: 60, every: 500 }, // mỗi địa chỉ và mỗi người
  codes: { burst: 10, every: 6_000 }, // mỗi người
  addressCodes: { burst: 30, every: 2_000 }, // mỗi địa chỉ
  guesses: { burst: 4, every: 700 }, // mỗi người, chữ và cảm xúc ở chế độ vẽ & đoán
  reports: { burst: 5, every: 12 * 60_000 }, // mỗi địa chỉ và mỗi người
  // Mỗi lần vào một vòng là một tranh được giữ mãi trong DB. Đủ cho 20 người cùng địa chỉ chơi liên tục.
  starts: { burst: 60, every: 2_500 }, // mỗi địa chỉ
  socketsPerAddress: 20,
  // Kết nối TCP, và số request HTTP đang xử lý. Một mạng dùng chung IP cần nhiều hơn socketsPerAddress.
  httpPerAddress: 100,
  connections: 2_000, // toàn server
  bufferedBytes: 1024 * 1024, // client không chịu đọc thì ngắt
  heartbeatMs: 15_000,
};

export function createBucket({ burst, every }, now) {
  let tokens = burst;
  let at = now();
  return (cost = 1) => {
    const t = now();
    tokens = Math.min(burst, tokens + Math.max(0, t - at) / every);
    at = t;
    if (tokens < cost) return false;
    tokens -= cost;
    return true;
  };
}

// Một bucket mỗi khóa. Đầy thì bỏ khóa lâu không dùng nhất, nên bộ nhớ luôn có trần.
export function createLimiter(limit, now, maxKeys = 10_000) {
  const buckets = new Map();
  const take = (key) => {
    const bucket = buckets.get(key) ?? createBucket(limit, now);
    buckets.delete(key); // đưa khóa về cuối
    buckets.set(key, bucket);
    if (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value);
    return bucket();
  };
  return Object.assign(take, { size: () => buckets.size });
}

// Đếm số việc đang mở theo khóa. Trả hàm nhả (gọi nhiều lần cũng chỉ nhả một), hoặc null nếu đã đủ.
export function createCounter(max) {
  const open = new Map();
  return (key) => {
    const n = open.get(key) ?? 0;
    if (n >= max) return null;
    open.set(key, n + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = open.get(key) - 1;
      if (left) open.set(key, left);
      else open.delete(key);
    };
  };
}

// Khóa rate limit của một địa chỉ. IPv6 gộp theo /64 vì một nhà mạng cấp cả dải đó cho một máy.
export function addressKey(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4 || isIP(ip) !== 6) return v4 ?? ip;
  const [head, tail] = ip.split('%')[0].split('::').map((s) => (s ? s.split(':') : []));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}

// Mặc định bỏ qua X-Forwarded-For vì ai cũng tự ghi được. trustProxy: có đúng một proxy của ta đứng trước,
// nên chỉ mục cuối cùng (do proxy đó ghi) là đáng tin. trustProxy 'cloudflare': mọi request đi qua Cloudflare,
// nơi luôn ghi đè CF-Connecting-IP; mục cuối của X-Forwarded-For lúc đó là địa chỉ của một proxy phía sau.
export function clientAddress(req, trustProxy) {
  const last = trustProxy === 'cloudflare' ? req.headers['cf-connecting-ip']
    : trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim();
  return addressKey(last && isIP(last) ? last : req.socket.remoteAddress ?? '');
}
