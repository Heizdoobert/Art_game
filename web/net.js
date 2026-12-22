// Socket, đồng hồ server và HTTP. Không đụng DOM.
import { PROTOCOL_VERSION } from '../shared/config.js';

// Bản GitHub Pages thay file này bằng pages/net.js, ở đó SOLO là true.
export const SOLO = false;
export const HOME = '/';
export const ONLINE = '';

// Mẫu có RTT nhỏ nhất cho độ lệch đáng tin nhất.
export const pickOffset = (samples) => samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;

export const backoff = (attempt, random = Math.random) => Math.min(10_000, 500 * 2 ** attempt) * (0.75 + random() / 2);

export function createNet({ onMessage, onDown }) {
  let ws = null;
  let attempt = 0;
  let timer = null;
  let stopped = false;
  let offset = 0;
  let samples = [];
  const sent = new Map(); // id ping -> lúc gửi

  const send = (msg) => {
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };

  const ping = (id) => {
    sent.set(id, Date.now());
    send({ t: 'ping', id });
  };

  function open() {
    clearTimeout(timer);
    stopped = false;
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws = socket;
    socket.onopen = () => send({ t: 'hello', v: PROTOCOL_VERSION });
    socket.onmessage = (e) => {
      if (socket !== ws) return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        attempt = 0;
        offset = m.now - Date.now(); // tạm, đến khi có pong
        samples = [];
        sent.clear();
        ping(0);
      } else if (m.t === 'pong') {
        const at = sent.get(m.id);
        if (at === undefined) return;
        const rtt = Date.now() - at;
        samples.push({ rtt, offset: m.now + rtt / 2 - Date.now() });
        offset = pickOffset(samples);
        if (m.id < 2) ping(m.id + 1);
        return;
      }
      onMessage(m);
    };
    socket.onclose = () => {
      if (socket !== ws || stopped) return;
      onDown();
      timer = setTimeout(open, backoff(attempt++));
    };
  }

  return {
    send,
    open,
    // Bị tab khác thay hoặc sai phiên bản: không tự nối lại.
    stop() {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    },
    now: () => Date.now() + offset,
  };
}

// Trả dữ liệu khi 2xx, ném mã lỗi (chuỗi) khi hỏng.
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api/pictures/${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
  } catch { throw 'network'; }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw data?.code ?? (res.status === 404 ? 'not_found' : res.status === 429 ? 'rate_limited' : 'network');
  return data;
}
