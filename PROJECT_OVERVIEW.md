# PROJECT OVERVIEW — Guess What

**Trạng thái**: Working tree có thay đổi chưa commit (protocol 5 + 50 escape levels). Xem `.handover/HANDOVER.md` để biết checklist đẩy lên.

---

## 1. Tổng quan

**Guess What** là game vẽ web đa người chơi (2–8 người), chạy trên Node 24, giao thức WebSocket (`ws` dependency duy nhất), lưu trữ SQLite qua `node:sqlite`.

### 3 chế độ chơi
| Chế độ | Tên hiện thị | Người chơi | Mô tả ngắn |
|--------|--------------|------------|------------|
| `puzzle` | Ghép tranh | 2–4 | Mỗi người vẽ 1 mảnh trong 40 s, không thấy mảnh người khác → ghép lại. Có nửa tranh lưu sẵn cho người chơi đơn. |
| `guess`  | Vẽ & đoán | 2–4 lạ / 2–8 phòng riêng | 1 người vẽ, người kia đoán từ. Có chat chung, gợi ý 10 s/lần, biệt danh phòng riêng. |
| `escape` | Thoát nạn | 2–4 lạ / 2–4 phòng riêng / 1 người (solo, offline) | Chuỗi thử thách vài giây, sai mất 1/3 mạng. Solo: 50 màn, lưu localStorage. |

- **Ngôn ngữ**: Việt / Anh (i18n trong `web/i18n.js`).
- **Theme**: 3 giao diện (Blinds Up / Paste Crew / Clack) chọn ngẫu nhiên hoặc ép bằng `?theme=a|b|c`.
- **Protocol version**: `5` (xem `shared/config.js:3`). Client & server phải cùng phiên bản.

---

## 2. Sơ đồ kiến trúc (Mermaid)

```mermaid
graph TD
    %% Frontend
    subgraph FE["Frontend (web/)"]
        Net["web/net.js\nWS client + reconnect"]
        Chat["web/chat.js\nChat panel + reactions"]
        People["web/people.js\nPlayer list + nicknames"]
        Puzzle["web/draw.js\nPuzzle canvas + ops"]
        Guess["web/guess.js\nGuess canvas + hints"]
        EscapeUI["web/escape.js\nEscape UI + timer"]
        Levels["web/levels.js\nLevel map + stars"]
        Scenes["web/scenes.js\nChallenge drawing"]
        Theme["web/themes/a.css|b.css|c.css\n3 theme CSS"]
        I18n["web/i18n.js\nVi/En strings"]
    end

    %% Server
    subgraph SRV["Server (server/)"]
        Index["server/index.js\nEntry: HTTP + WS upgrade"]
        Http["server/http.js\nStatic + REST + moderation"]
        Hub["server/hub.js\nWS hub: broadcast, rooms"]
        Party["server/party.js\nMatchmaking + parties"]
        GuessS["server/guess.js\nGuess mode logic"]
        EscapeS["server/escape.js\nEscape mode logic"]
        Limits["server/limits.js\nPer-IP rate limits"]
        Store["server/store.js\nSQLite CRUD"]
    end

    %% Shared
    subgraph SH["Shared (shared/)"]
        Config["config.js\nConstants, timings, PROTOCOL_VERSION=5"]
        Proto["protocol.js\nMessage types, validation"]
        EscapeSH["escape.js\nChallenge defs, rules"]
        Render["render.js\nStroke rendering helpers"]
        Layouts["layouts.js\nCanvas layouts"]
        Ops["ops.js\nStroke ops encode/decode"]
        Palette["palette.js\nColor palettes"]
        Answer["answer.js\nGuess answer normalization"]
    end

    %% Data
    subgraph DATA["Data (read-only at start)"]
        DB[("SQLite: data/game.sqlite")]
        Prompts["data/prompts.json\nBilingual prompts + layouts"]
        Seeds["data/seed-halves.json\nSaved half-pictures"]
        Words["data/words.json\nGuess word list + topics"]
    end

    %% Build / Deploy
    subgraph DEPLOY["Build & Deploy"]
        Dockerfile["Dockerfile\nnode:24-slim → image"]
        Render["render.yaml\nRender.com docker service"]
        PagesBuild["scripts/build-pages.js\n→ dist/ (static)"]
        GHA[".github/workflows/static.yml\nGitHub Pages deploy"]
    end

    %% Connections
    FE -->|"HTTP GET /, /ws upgrade"| SRV
    Net -.->|"WebSocket /ws\nProtocol v5 JSON"| Hub
    Http -->|"REST /api/*"| Store
    Hub --> Party
    Hub --> GuessS
    Hub --> EscapeS
    Party --> Store
    GuessS --> Store
    EscapeS --> Store
    Store --> DB
    Index --> Prompts
    Index --> Seeds
    Index --> Words
    SH -.->|"import (ESM)"| SRV
    SH -.->|"import (ESM)"| FE
    DEPLOY -->|"docker build"| Dockerfile
    DEPLOY -->|"gha"| GHA
    DEPLOY -->|"manual"| Render
    GHA -->|"dist/"| PagesBuild
```

---

## 3. Sequence diagram — luồng request chính

```mermaid
sequenceDiagram
    autonumber
    actor Browser
    participant HTTP as "server/http.js"
    participant Hub as "server/hub.js"
    participant Party as "server/party.js"
    participant Store as "server/store.js"
    participant DB as "(SQLite)"

    Note over Browser,DB: Khởi động & Kết nối
    Browser->>HTTP: GET /
    HTTP-->>Browser: index.html + assets (CSS/JS)
    Browser->>HTTP: GET /ws (Upgrade)
    HTTP->>Hub: upgrade(socket)
    Hub-->>Browser: WS connected, send {type:"hello", protocol:5}

    Note over Browser,DB: Matchmaking (Puzzle mode)
    Browser->>Hub: {type:"find", mode:"puzzle"}
    Hub->>Party: addToQueue(socket, "puzzle")
    Party->>Party: match when enough players
    Party-->>Hub: party created, assign roomId
    Hub->>Browser: {type:"matched", roomId, seed, prompt, layout}
    
    Note over Browser,DB: Vòng chơi
    loop 40s drawing
        Browser->>Hub: {type:"ops", ops:[...]}
        Hub->>Party: broadcast ops to room
        Party-->>Browser (others): {type:"ops", playerId, ops}
    end
    Browser->>Hub: {type:"done"}
    Hub->>Party: all done → reveal
    Party-->>Hub: {type:"reveal", pieces:[...]}
    Hub->>Browser: {type:"reveal", pieces}

    Note over Browser,DB: Lưu nửa tranh (opt-in)
    Browser->>HTTP: POST /api/halves {half, promptId, layout, allowSave:true}
    HTTP->>Store: insertHalf(...)
    Store->>DB: INSERT INTO halves ...
    DB-->>Store: ok
    Store-->>HTTP: halfId
    HTTP-->>Browser: {halfId}

    Note over Browser,DB: Kiểm duyệt
    Browser->>HTTP: POST /api/report {pieceId, reason}
    HTTP->>Store: insertReport(...)
    Store->>DB: INSERT INTO reports ...
```

---

## 4. Các cửa ngõ Update (Update Gateways)

| Cửa ngõ | Trigger | Tự động / Thủ công | Ảnh hưởng | Ghi chú |
|---------|---------|-------------------|-----------|---------|
| **Git push → `feat/draw-game/base`** | Commit + push | **Tự động** (GitHub Actions) | Chỉ **GitHub Pages** (single-player `dist/`) | Workflow `.github/workflows/static.yml`: test → `build-pages.js` → upload `dist/` → deploy Pages |
| **Render Manual Deploy** | Click "Manual Deploy" trong Render UI | **Thủ công** | **Server production** (multiplayer) | Service `guess-what` (render.yaml). Docker image rebuild → restart. **Phải làm sau khi push** vì server chạy protocol 5, client Pages cũng protocol 5. |
| **Local `npm start`** | Chạy lệnh thủ công | Thủ công | Local dev server `localhost:3000` | Dùng `DB_PATH=~/guess-what.sqlite` cho DB riêng. Không ảnh hưởng production. |
| **`scripts/moderate.js`** | Chạy CLI (local hoặc `docker exec`) | Thủ công | Dữ liệu kiểm duyệt (ẩn/xóa tranh, list report) | `list`, `show`, `restore`, `delete`. DB lấy từ `--db`, `DB_PATH`, hoặc `data/game.sqlite`. |
| **Biến môi trường** | Set trước khi chạy | Cấu hình | Behavior server | `PORT`, `HOST`, `DB_PATH`, `PUBLIC_ORIGIN` (bắt buộc cho HTTPS/domain), `TRUST_PROXY=1` (chỉ khi có 1 reverse proxy tin cậy), `RENDER_EXTERNAL_URL` (auto trên Render), `ONLINE_URL` (cho Pages build nút "Online"). |

### Tóm tắt luồng deploy production
```mermaid
flowchart LR
    Dev[Dev machine] -->|git push| GH[GitHub feat/draw-game/base]
    GH -->|auto| GHA[GitHub Actions]
    GHA -->|build| Pages[GitHub Pages<br/>single-player]
    Dev -->|manual click| Render[Render Manual Deploy]
    Render -->|docker pull + run| Prod[Production Server<br/>multiplayer]
    style Pages fill:#e8f5e9
    style Prod fill:#fff3e0
```

---

## 5. Tính đóng gói (Packaging)

### Dockerfile (`Dockerfile`)
```dockerfile
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server server
COPY shared shared
COPY web web
COPY data/*.json data/
COPY scripts/moderate.js scripts/
RUN chmod -R u=rwX,go=rX /app && mkdir /data && chown node:node /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/game.sqlite
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node","server/index.js"]
```
- **Base**: `node:24-slim` (đủ `node:sqlite` built-in).
- **Dependencies**: Chỉ `ws@8.23.4` (package.json). Không devDependencies.
- **Volumes**: `/data` cho `game.sqlite` (persist qua restart).
- **User**: `node` (uid 1000) — non-root.
- **Healthcheck**: GET `/` mỗi 30s.

### Render (render.yaml)
```yaml
services:
  - type: web
    name: guess-what
    runtime: docker
    plan: free
    region: singapore
    branch: feat/draw-game/base
    healthCheckPath: /
```
- **Free tier**: Ngủ sau 15 phút không request → mất DB (volume không bền trên free plan).
- **Phải Manual Deploy** sau mỗi push để cập nhật protocol / code mới.
- `RENDER_EXTERNAL_URL` tự set `PUBLIC_ORIGIN` + `TRUST_PROXY=cloudflare`.

### GitHub Pages (static single-player)
- Script: `scripts/build-pages.js dist` → tạo thư mục `dist/` (HTML/JS/CSS/assets tĩnh).
- Workflow: `.github/workflows/static.yml` chạy trên push `feat/draw-game/base`.
- Chỉ chơi **solo** (không có server, không matchmaking, không lưu nửa tranh thật).
- Biến `ONLINE_URL` (GitHub Actions Variables) → nhúng nút "Chơi online" trỏ về server production.

### Package.json
```json
{
  "name": "art-game-draw",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24" },
  "scripts": { "start": "node server/index.js", "test": "node --test" },
  "dependencies": { "ws": "8.23.4" }
}
```

---

## 6. Ghi chú quan trọng (Operations)

| Chủ đề | Quy tắc / Lưu ý |
|--------|-----------------|
| **Single instance** | Chỉ chạy **1 bản** (instance). Hàng đợi, phòng, rate-limit nằm trong RAM. Restart = mất các vòng đang chơi (tranh đã ghép xong vẫn còn trong DB). |
| **HTTPS + WS** | Production **bắt buộc** HTTPS hỗ trợ WebSocket (path `/ws`). |
| **PUBLIC_ORIGIN** | Đặt đúng domain công khai (ví dụ `https://ve.example`). Sau khi đặt: **chỉ** origin đó được phép kết nối (localhost, IP cũng bị chặn). Cookie có `Secure`. |
| **TRUST_PROXY** | Chỉ bật `TRUST_PROXY=1` khi có **đúng 1** reverse proxy của bạn đứng trước, ghi `X-Forwarded-For`. Sai → giả IP hoặc gộp IP (max 20 connections/IP). |
| **DB location** | SQLite ghi chặn event loop (~180ms trên ổ project, ~18ms trên ổ hệ thống). **Nên đặt `DB_PATH` trên ổ nhanh** (ví dụ `$HOME/guess-what.sqlite`). |
| **Rate limits** | `server/limits.js`: 100 HTTP/IP, 20 WS/IP, 60 round starts thì 1 per 2.5s. |
| **Protocol match** | Client & server cùng `PROTOCOL_VERSION` (hiện tại = 5). Mismatch → hành vi bất định. |
| **Saved halves** | Nửa tranh được đồng ý lưu vào kho **ngay**, chưa qua duyệt. Chưa có trang chính sách riêng tư. |
| **Moderation CLI** | `node scripts/moderate.js list|show|restore|delete`. `delete` không hoàn tác. Docker: `docker exec guess-what node scripts/moderate.js ...` + `docker cp`. |
| **Cleanup** | Dọn dữ liệu cũ chạy lúc start + mỗi ngày 1 lần (xóa player >180 ngày không về, report >90 ngày). |

---

## 7. Bảng file quan trọng

| Đường dẫn | Vai trò |
|-----------|---------|
| `server/index.js` | Entry point: HTTP server, WS upgrade, wiring tất cả module |
| `server/http.js` | Static files, REST API (/api/*), moderation endpoints |
| `server/hub.js` | WebSocket hub: rooms, broadcast, reconnection, protocol handling |
| `server/party.js` | Matchmaking queue, party/room state machine (shared 3 mode) |
| `server/guess.js` | Guess mode logic: turns, hints, scoring, chat separation |
| `server/escape.js` | Escape mode logic: challenges, timer, lives, solo/room |
| `server/limits.js` | Per-IP counters: HTTP, WS, round starts |
| `server/store.js` | SQLite CRUD: players, pictures, halves, reports, blocks, rooms |
| `shared/config.js` | **Single source of truth** cho timings, limits, protocol version |
| `shared/protocol.js` | Message types, validation, encode/decode |
| `shared/escape.js` | Challenge definitions, rules, solo levels |
| `shared/render.js` | Stroke rendering helpers (canvas → SVG/ops) |
| `shared/layouts.js` | Canvas layouts (puzzle pieces arrangement) |
| `shared/ops.js` | Stroke ops binary encoding (delta encoding) |
| `shared/palette.js` | Color palettes per theme |
| `shared/answer.js` | Guess answer normalization (diacritics, case, containment) |
| `web/net.js` | WS client: connect, reconnect, send/recv, protocol v5 |
| `web/chat.js` | Chat panel, reactions, guess reveal logic |
| `web/people.js` | Player list, nicknames, block UI |
| `web/draw.js` | Puzzle canvas, stroke capture, ops encoding |
| `web/guess.js` | Guess canvas, hint display, word picking |
| `web/escape.js` | Escape UI: timer, lives, challenge render |
| `web/levels.js` | Solo level map, stars, progress (localStorage) |
| `web/scenes.js` | Challenge drawing (16 challenges) |
| `web/themes/a.css\|b.css\|c.css` | 3 theme CSS (variables, layout, animations) |
| `web/i18n.js` | Vi/En strings, language detection |
| `scripts/build-pages.js` | Build static single-player version → `dist/` |
| `scripts/moderate.js` | CLI moderation: list/show/restore/delete reports |
| `scripts/load.js` | Load test: fake clients chơi puzzle/guess/escape |
| `.github/workflows/static.yml` | GitHub Pages deploy workflow |
| `render.yaml` | Render.com service definition |
| `Dockerfile` | Container image definition |
| `data/prompts.json` | Bilingual prompts + allowed layouts |
| `data/seed-halves.json` | Pre-saved half pictures for solo puzzle |
| `data/words.json` | Guess words + topics |
| `test/*.test.js` | Unit + integration tests (`node --test`) |

---

## 8. Quick start (Local)

```bash
cd /mnt/second_drive/art_game_draw
DB_PATH=~/guess-what.sqlite npm start
# Mở http://localhost:3000
# 2 người cùng máy: 2 profile trình duyệt (normal + ẩn danh)
```

LAN: `HOST=0.0.0.0 npm start` → máy khác mở `http://<IP>:3000`.

---

## 9. Trạng thái hiện tại (từ HANDOVER.md)

- Working tree: **uncommitted changes** trên commit `5341f5f` (origin).
- Thêm: protocol 4→5, 8 thử thách mới (tổng 16), 50 màn solo escape, level map + stars.
- Test suite: 384/384 pass trên VM (Node 22).
- Chưa check: real phones, Safari, Pages build của release này.
- **Next steps**: Review UI diff → commit theo thứ tự 5 commit → push → Render Manual Deploy → test online.

---

*File này được tạo tự động để đọc dễ hơn. Nguồn: README.md, HANDOVER.md, server/*, shared/*, web/*, scripts/*, Dockerfile, render.yaml, package.json, .github/workflows/static.yml.*