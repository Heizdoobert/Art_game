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
  reports: { burst: 5, every: 12 * 60_000 }, // mỗi địa chỉ và mỗi người
  socketsPerAddress: 20,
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

// Khóa rate limit của một địa chỉ. IPv6 gộp theo /64 vì một nhà mạng cấp cả dải đó cho một máy.
export function addressKey(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4 || isIP(ip) !== 6) return v4 ?? ip;
  const [head, tail] = ip.split('%')[0].split('::').map((s) => (s ? s.split(':') : []));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}

// Mặc định bỏ qua X-Forwarded-For vì ai cũng tự ghi được. trustProxy: có đúng một proxy của ta đứng trước,
// nên chỉ mục cuối cùng (do proxy đó ghi) là đáng tin.
export function clientAddress(req, trustProxy) {
  const last = trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim();
  return addressKey(last && isIP(last) ? last : req.socket.remoteAddress ?? '');
}
