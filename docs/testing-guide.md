# Hướng dẫn Testing

Dựa trên: `package.json`, `.handover/HANDOVER.md`, `scripts/load.js`, test files.

---

## 1. Chạy Test Suite

### Từ repo root (khuyên dùng)

```bash
cd /mnt/second_drive/art_game_draw
npm test
```

- Chạy `node --test` tự động quét `test/**/*.test.js`
- Output: pass/fail counts, thời gian
- 12 pre-existing hard-level failures là **biết trước**, không chặn deploy

### Chạy file test đơn lẻ

```bash
# Escape mode logic
node --test test/escape.test.js

# Escape server integration
node --test test/escape-server.test.js

# Guess mode logic
node --test test/guess.test.js

# Guess server integration
node --test test/guess-server.test.js

# Shared protocol, config, ops, layouts
node --test test/shared.test.js

# Room, party, matchmaker
node --test test/room.test.js
node --test test/party.test.js
node --test test/matchmaker.test.js

# Levels (50 levels solo escape)
node --test test/levels.test.js

# i18n, pages, render, privacy, blocks, duel
node --test test/i18n.test.js
node --test test/pages.test.js
node --test test/render.test.js
node --test test/privacy.test.js
node --test test/blocks.test.js
node --test test/duel.test.js

# Words, answer, moderate, store, sim
node --test test/words.test.js
node --test test/answer.test.js
node --test test/moderate.test.js
node --test test/store.test.js
node --test test/sim.test.js
```

---

## 2. Hiểu Kết Quả Test

### Format output

```
✓ escape: limitAt đúng bảng (3.45ms)
✓ escape: settle điểm và mạng (2.12ms)
...
✗ escape: bridge hard 1 seed 12345 (12.3ms)
  AssertionError: bridge hard 1 seed 12345: hard 1 không khó hơn
...
# 423 passed, 12 failed, 435 total
```

### 12 Known Hard-Level Failures

| Test file | Failure pattern | Ghi chú |
|---|---|---|
| `test/levels.test.js` | `bản khó: hard 1 không khó hơn` | Difficulty tuning, logic không sai |
| `test/escape.test.js` | `30 Hz và 120 Hz ra cùng kết quả` | Timing sensitivity ở hard levels |
| `test/levels.test.js` | `hard 2, 3: ...` | Various challenges |

**Không cần fix** trước deploy. Đã review và chấp nhận (xem `.handover/HANDOVER.md:15, 40`).

### Test Environment

| Môi trường | Mục đích | Cách chạy |
|---|---|---|
| **Instabox `phone`** | CI chính, Node 22, ARM-like | `instabox exec phone -- npm test` |
| **Local (macOS/Linux)** | Dev nhanh | `npm test` (x86_64, Node 24) |
| **VM (t8e2e)** | Browser E2E | `.handover/vm/vm.sh sync && .handover/e2e/levels/go.sh run` |

**Quan trọng**: Chạy test **chỉ trên instabox `phone`** hoặc local. Không chạy trên VM Android.

---

## 3. Load Testing

Script: `scripts/load.js` (xem file để hiểu chi tiết).

### Cú pháp

```bash
node scripts/load.js [số client] [mode]
```

| Mode | Mô tả | Clients khuyên |
|---|---|---|
| `puzzle` (mặc định) | Mỗi client vẽ 5s → done → reveal | 200 |
| `guess` | Trận Vẽ & đoán trọn vẹn, chat + react | 100-200 |
| `escape` | Trận Thoát nạn, lượt lẻ thắng, chẵn thua | 100-200 |
| `both` | Chia đôi cho puzzle + guess | 200 |

### Ví dụ

```bash
# Puzzle 200 clients (mặc định)
node scripts/load.js 200

# Guess 200 clients
node scripts/load.js 200 guess

# Escape 200 clients
node scripts/load.js 200 escape

# Both modes 200 clients
node scripts/load.js 200 both
```

### Output Load Test

```
180/200 client kết nối trong 3421 ms
175/200 client chơi được đến cuối, số phòng theo số người: {"2":45,"3":20,"4":10}
ping -> pong:             p50 12.3 ms, p95 45.6 ms, p99 89.1 ms, max 156.2 ms (175 mẫu)
người cuối xong -> reveal: p50 234.5 ms, p95 567.8 ms, p99 890.1 ms, max 1234.5 ms (175 mẫu)
nét -> người đoán:        p50 5.2 ms, p95 18.3 ms, p99 32.1 ms, max 67.8 ms (5240 mẫu)
kết quả -> trạng thái:    p50 8.1 ms, p95 22.4 ms, p99 41.2 ms, max 89.3 ms (1050 mẫu)
lỗi: 0
```

**Exit code**: `0` nếu tất cả client xong không lỗi; `1` nếu có lỗi hoặc client không xong.

### Load Test Internals (để debug)

- Tạo server tạm trong worker thread (`workerData.loadTestRoot`)
- Client giả kết nối qua `ws://127.0.0.1:<port>/ws`
- Gửi `hello v5` → `welcome` → `queue.join` → chơi
- Kiểm tra `isServerMessage` cho mọi message nhận được
- Detect: lộ từ (guess), lộ nét người khác (puzzle), timing violations

---

## 4. Test Specific Modes

### Puzzle Mode (Ghép tranh)

```bash
# Unit test logic
node --test test/shared.test.js    # protocol, config, ops, layouts
node --test test/room.test.js      # room.create, join, start, leave
node --test test/party.test.js     # party state machine

# Integration
node --test test/server.test.js    # full server flow

# Load test
node scripts/load.js 200
```

**Key flows**: `queue.join` → `matched` → `round` → `draw.set` xN → `done` → `reveal` → `rematch`/`idle`

### Guess Mode (Vẽ & đoán)

```bash
# Unit test
node --test test/guess.test.js     # answer.js, mask, hint, chat logic
node --test test/guess-server.test.js

# Load test
node scripts/load.js 200 guess
```

**Key flows**: `queue.join` (mode:guess) → `matched` → `guess.state` (pick) → `guess.pick` → `guess.state` (draw) → vẽ + `guess.say` → `guess.state` (result) → `reveal` → `rematch`

### Escape Mode (Thoát nạn)

```bash
# Unit test logic (shared/escape.js)
node --test test/escape.test.js

# Server integration
node --test test/escape-server.test.js

# Levels (50 levels solo)
node --test test/levels.test.js

# Load test
node scripts/load.js 200 escape
```

**Key flows**: `queue.join` (mode:escape) → `escape.state` (play) → `escape.result` → `escape.state` (result) → `escape.players` → loop → `over`

---

## 5. Debugging Tips

### Rate Limits

```js
// server/limits.js: per-address caps
socketsPerAddress: 20,
connects: { burst: 10, every: 1000 },      // 10/s burst
newPlayers: { burst: 5, every: 5000 },     // 5/5s
starts: { burst: 60, every: 2500 }         // 60/2.5s then 1/2.5s
```

Load test set `OPEN_LIMITS` vô hạn (`scripts/load.js:18-21`). Local test có rate limit thực.

### Random Seeds

- Escape: `turnAt(seed, turn)` deterministic từ `seed` 32-bit
- Guess: từ chọn ngẫu nhiên từ `data/words.json`
- Test dùng seed cố định (`seed = 7` trong `guess.test.js:25`)

```js
// Reproduce specific case
const { begin } = await import('./shared/escape.js');
const play = begin('bridge', 12345, 6000, 1); // challenge, seed, limit, hard
```

### Timing Issues

| Issue | Nguyên nhân | Fix |
|---|---|---|
| `escape.result` rejected | Gửi sớm hơn `minMs` hoặc muộn hơn `limit` | Đợi `startsAt + minMs` trước khi gửi |
| `guess.say` wrong result | Sai logic `judge` (dấu, từ đệm) | Xem `shared/answer.js` |
| `reveal` không đến | Server chờ `LATE_MS` (1500ms) | Client wait timeout > 2s |

### Debugging Protocol Violations

```js
// scripts/load.js:85-96 tự check isServerMessage
if (!isServerMessage(m)) c.problems.push(`sai hợp đồng: ${data}`);

// Check lộ từ (guess)
if (c.secret && WORDS.some(w => seen.includes(w.vi.slice(3)))) ...

// Check lộ nét (puzzle)
if (m.t !== 'reveal' && ...some(mark !== c.mark)) ...
```

### Common Test Failures & Fixes

| Error | Nguyên nhân | Fix |
|---|---|---|
| `chờ welcome quá lâu` | Server chưa ready, port conflict | Kiểm tra port 3000 free |
| `sai hợp đồng` | Message không match `SERVER` shape | Xem `shared/protocol.js:135-174` |
| `lộ từ trong guess.said` | Server gửi `word` cho người đoán | Check `guess.state` logic phase gating |
| `lộ nét người khác` | `peers` hoặc `round` gửi nét sai seat | Check `draw.set` validation |
| `trận thiếu lượt hoặc điểm` | Guess turn calculation sai | Check `GUESS_TWICE_MAX` logic |

---

## 6. CI/CD Integration (Render)

### Pre-deploy CI (manual hiện tại)

```bash
# Trên instabox phone
cd /data/home/guess-what/<name>
npm test          # 423/435 pass
node scripts/load.js 200
node scripts/load.js 200 guess
node scripts/load.js 200 escape
```

### Render Deploy Hook (optional)

```bash
# Trigger manual deploy via API
curl -X POST "https://api.render.com/v1/services/<service-id>/deploys" \
  -H "Authorization: Bearer $RENDER_API_KEY"
```

---

## 7. Checklist Trước Push

- [ ] `npm test` pass (423/435, 12 known failures OK)
- [ ] `node scripts/load.js 200` pass
- [ ] `node scripts/load.js 200 guess` pass
- [ ] `node scripts/load.js 200 escape` pass
- [ ] Không có `console.log` debug còn lại
- [ ] `shared/config.js` `PROTOCOL_VERSION` đúng
- [ ] `render.yaml` branch đúng (`feat/draw-game/base`)

---

## 8. Files & Paths Quick Reference

| File | Mục đích |
|---|---|
| `shared/protocol.js` | Message shapes, validation |
| `shared/config.js` | Constants, protocol version |
| `shared/escape.js` | Escape logic (pure) |
| `shared/answer.js` | Guess judge, mask, normalize |
| `scripts/load.js` | Load test (200 clients) |
| `test/escape.test.js` | Escape unit tests |
| `test/guess.test.js` | Guess unit tests |
| `test/levels.test.js` | 50 levels solo tests |
| `server/escape.js` | Escape server room |
| `server/guess.js` | Guess server room |
| `server/party.js` | Shared room state machine |

---

## 9. Khi Test Failed - Quy Trình

1. **Chạy lại** để loại trừ flaky (timing, network)
2. **Đọc error message** - thường chỉ ra file, line, expected vs actual
3. **Chạy test đơn lẻ** file bị fail
4. **Thêm log** tạm thời trong test hoặc source để trace
5. **So sánh với known failures** (12 hard-level) - nếu match thì bỏ qua
6. **Nếu bug thật** - fix source, chạy lại full suite

---

**Lưu ý**: Test chạy trên **instabox `phone`** (ARM, Node 22) cho kết quả chuẩn. Local (x86_64, Node 24) có thể khác timing.