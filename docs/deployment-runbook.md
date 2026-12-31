# Deployment Runbook: Guess What

Dựa trên: `render.yaml`, `.handover/HANDOVER.md`, `shared/config.js`, server codebase.

---

## 1. Pre-deploy Checklist

Trước khi bấm **Manual Deploy** trên Render, hãy kiểm tra:

| Kiểm tra | Cách xác minh | Trạng thái |
|---|---|---|
| **Branch pushed** | `git status` sạch, `git push origin feat/draw-game/base` thành công | ☐ |
| **Tests pass** | `npm test` trên instabox `phone`: 423/435 passed (12 pre-existing hard-level failures) | ☐ |
| **Protocol version match** | `shared/config.js` line 3: `PROTOCOL_VERSION = 5` khớp với Pages build | ☐ |
| **DB_PATH** | Có set `DB_PATH` trong Render Environment Variables | ☐ |
| **PUBLIC_ORIGIN** | Set đúng domain production (`https://guess-what-rcbu.onrender.com`) | ☐ |
| **TRUST_PROXY** | `TRUST_PROXY=true` trong Render Environment Variables | ☐ |
| **Secrets** | Không commit secrets; API keys qua Render Secret Files | ☐ |

---

## 2. Deploy Procedure

### Render Manual Deploy

1. Mở Render Dashboard → Service **guess-what**
2. Kiểm tra branch: `feat/draw-game/base` (xem `render.yaml:9`)
3. Kiểm tra runtime: Docker (`render.yaml:6`)
4. Kiểm tra region: Singapore (`render.yaml:8`)
5. Bấm **Manual Deploy** → **Deploy latest commit**
6. Theo dõi log deploy cho đến khi thấy `Server listening on port XXXX`

**Lưu ý quan trọng**: Free tier **KHÔNG** auto-redeploy khi push. Phải bấm Manual Deploy.

### Pages (GitHub Pages)

- Build từ branch `feat/draw-game/base` (`.github/workflows/pages.yml`)
- URL: `https://heizdoobert.github.io/Art_game/`
- Deploy tự động khi push
- Client Pages dùng `ONLINE_URL` repo variable trỏ về server Render

---

## 3. Post-deploy Verification

### 3.1 Connect WebSocket & Hello

```bash
# Terminal 1: mở ws connection
wscat -c wss://guess-what-rcbu.onrender.com/ws

# Terminal 2: gửi hello v5
{"t":"hello","v":5}
```

**Expected response**:
```json
{"t":"welcome","now":1234567890,"state":"idle"}
```

### 3.2 Create Room & Test Game Flow

```bash
# Tạo phòng puzzle
{"t":"room.create","mode":"puzzle","name":"Test"}

# Phòng guess
{"t":"room.create","mode":"guess","name":"Test"}

# Phòng escape
{"t":"room.create","mode":"escape","name":"Test"}
```

Test từng mode:
1. **Puzzle**: `queue.join` → `room.start` → vẽ → `done` → `reveal` → `rematch`
2. **Guess**: `queue.join` (mode: guess) → `guess.pick` → vẽ/đoán → `guess.state` → `reveal` → `rematch`
3. **Escape**: `queue.join` (mode: escape) → `escape.result` → `escape.state` → `escape.players` → `over`

### 3.3 Check Logs

```bash
# Render Dashboard → Logs
# Hoặc SSH vào instance (nếu có addon):
# Kiểm tra /tmp cho SQLite: /tmp/guess-what.sqlite (free tier mất khi sleep)
```

---

## 4. Common Issues & Fixes

| Vấn đề | Nguyên nhân | Khắc phục |
|---|---|---|
| **Protocol mismatch** | Pages = v5, Server = v4 (chưa deploy) | Bấm **Manual Deploy** trên Render; chờ log `Server listening` |
| **PUBLIC_ORIGIN misconfig** | CORS reject, cookie không set | Set `PUBLIC_ORIGIN=https://guess-what-rcbu.onrender.com` trong Render Env |
| **TRUST_PROXY missing** | Rate limit sai IP (x-forwarded-for) | Set `TRUST_PROXY=true` trong Render Env |
| **Rate limit errors** | `socketPerAddress > 20`, `newPlayers > 60` | Kiểm tra `server/limits.js`; load test không vượt giới hạn |
| **DB mất** | Free tier sleep 15p mất volume SQLite | Data không quan trọng (tranh đã lưu, link tranh); chấp nhận |
| **Health check fail** | `healthCheckPath: /` trả 404 | Kiểm tra `server/http.js` route `/` trả 200 |

### Protocol Mismatch Detail

- **Pages build**: `PROTOCOL_VERSION = 5` (đã push)
- **Server Render**: Cũ (v4) cho đến khi **Manual Deploy**
- **Client Pages**: Gửi `hello {v:5}` → Server v4 trả `error {code:"version"}`
- **Fix**: Deploy server, sau đó reload Pages

---

## 5. Render Free Tier Notes

| Yếu tố | Chi tiết |
|---|---|
| **Sleep** | Sau 15 phút không request, instance ngủ |
| **Cold start** | ~10-30s wake up; request đầu tiên chậm |
| **Volume persistence** | **KHÔNG** persistent; SQLite reset mỗi lần sleep/deploy |
| **Manual Deploy required** | Không auto-deploy từ GitHub push |
| **Region** | Singapore (render.yaml:8) |
| **Branch** | `feat/draw-game/base` (render.yaml:9) |
| **Health check** | Path `/` (render.yaml:10) |

---

## 6. Emergency Rollback

Nếu deploy mới lỗi nghiêm trọng:

1. Render Dashboard → Service **guess-what** → **Rollback** → chọn commit trước `4da3ad0`
2. Hoặc force push branch cũ: `git push origin feat/draw-game/base --force`
3. Bấm **Manual Deploy** lại

---

## 7. Checklist Sau Deploy

| Task | Done |
|---|---|
| WS hello v5 thành công | ☐ |
| Tạo phòng puzzle OK | ☐ |
| Tạo phòng guess OK | ☐ |
| Tạo phòng escape OK | ☐ |
| Chơi một trận puzzle đầy đủ | ☐ |
| Chơi một trận guess đầy đủ | ☐ |
| Chơi một trận escape đầy đủ | ☐ |
| Rematch hoạt động | ☐ |
| Chat/Reaction hoạt động | ☐ |
| Log không có error nghiêm trọng | ☐ |
| PUBLIC_ORIGIN correct | ☐ |
| TRUST_PROXY = true | ☐ |

---

## 8. Liên hệ & Resources

- **Repo**: https://github.com/Heizdoobert/Art_game
- **Render Service**: `guess-what` (free tier)
- **Pages**: https://heizdoobert.github.io/Art_game/
- **Protocol**: `docs/protocol.md`
- **Testing**: `docs/testing-guide.md`