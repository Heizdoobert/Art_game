# Tài liệu tham chiếu thông điệp WS (WebSocket)

Dựa trên `shared/protocol.js` (lines 70-174). Protocol version: **5** (`shared/config.js:3`).

---

## Cách đọc bảng

Mỗi dòng là một message type (`t` field). Trường bắt buộc bắt đầu bằng chữ in hoa, tùy chọn có tiền tố `opt(`.

Dòng ví dụ:
```
hello: { v: int(1) }
```
Ô nghĩa: Message `hello` có 1 trường bắt buộc `v` là số nguyên >= 1.

---

## Puzzle mode

| Message | Fields | Validation | Ví dụ |
|---|---|---|---|
| `queue.join` | `mode?: 'puzzle' \| 'guess' \| 'escape'` | Tùy chọn, mặc định `puzzle` nếu thiếu | `{"t":"queue.join","mode":"puzzle"}` |
| `queue.leave` | *(none)* | Không có trường bắt buộc | `{"t":"queue.leave"}` |
| `room.create` | `mode?: 'puzzle' \| 'guess' \| 'escape'`, `name?: nameText` | `name` tùy chọn, nếu sai định dạng → `bad_message` | `{"t":"room.create","mode":"puzzle","name":"Phòng test"}` |
| `room.join` | `code: isRoomCode`, `name?: nameText` | `code` bắt buộc mã phòng 8 ký tự; `name` tùy chọn | `{"t":"room.join","code":"A1B2C3D4","name":"Anh"}` |
| `room.start` | *(none)* | Khởi động trò chơi | `{"t":"room.start"}` |
| `room.leave` | *(none)* | Rời phòng | `{"t":"room.leave"}` |
| `draw.set` | `round: isRoundId`, `i: int(0, MAX_OPS - 1)`, `op: object` | `round` mã lượt, `i` chỉ số tác vụ (0-299), `op` object thao tác vẽ | `{"t":"draw.set","round":"abc123","i":0,"op":{"c":1,"w":1,"p":[100,100,200,200]}}` |
| `draw.trim` | `round: isRoundId`, `n: int(0, MAX_OPS)` | Cắt `n` tác vụ cuối cùng | `{"t":"draw.trim","round":"abc123","n":5}` |
| `draw.sync` | `round: isRoundId`, `ops: array` | `ops` mảng thao tác, độ dài <= MAX_OPS (300) | `{"t":"draw.sync","round":"abc123","ops":[...]}` |
| `draw.final` | `round: isRoundId` | Kết thúc lượt vẽ | `{"t":"draw.final","round":"abc123"}` |
| `done` | `round: isRoundId`, `value: bool` | `value: true` khi đoán đúng, `false` khi bỏ qua | `{"t":"done","round":"abc123","value":true}` |
| `rematch` | `round: isRoundId` | Xin chơi lại | `{"t":"rematch","round":"abc123"}` |

*Cross-reference: `shared/protocol.js:70-92` (CLIENT section)*

---

## Guess mode

| Message | Fields | Validation | Ví dụ |
|---|---|---|---|
| `guess.pick` | `round: isRoundId`, `i: int(0, 2)` | Chọn từ: 0-2 (3 lựa chọn) | `{"t":"guess.pick","round":"abc123","i":1}` |
| `guess.say` | `round: isRoundId`, `text: guessText` | `text`: 1-80 ký tự, không ký tự điều khiển | `{"t":"guess.say","round":"abc123","text":"Xanh"}` |
| `guess.react` | `round: isRoundId`, `i: int(0, REACTIONS - 1)` | `REACTIONS = 4`, cảm xúc nhanh | `{"t":"guess.react","round":"abc123","i":0}` |
| `guess.block` | `round: isRoundId`, `seat: guessSeat` | Khóa người chơi: `0` đến `GUESS_MAX_PLAYERS - 1` | `{"t":"guess.block","round":"abc123","seat":2}` |
| `guess.said` | `round: isRoundId`, `seat: guessSeat`, `result: oneOf(GUESS_RESULTS)`, `text?: guessText`, `i?: int(0, REACTIONS - 1)`, `aside?: bool` | `result`: `wrong\|close\|right\|chat\|react`; `text` và `i` phụ thuộc `result` | `{"t":"guess.said","round":"abc123","seat":0,"result":"chat","aside":true}` |
| `guess.state` | `round: isRoundId`, `turn: turnNumber`, `turns: turnNumber`, `seat: guessSeat`, `drawer: orNull(guessSeat)`, `phase: oneOf(GUESS_PHASES)`, `startsAt: time`, `endsAt: time`, `isPrivate: bool`, `code?: isRoomCode`, `players: guessPlayers`, `choices?: array(texts) x3`, `word?: shape(texts)`, `mask?: shape(letters x lang)`, `hint?: isHint`, `ops?: isOps` | Trạng thái trận chi tiết; `choices` chỉ ở `pick`; `word` chỉ ở `draw\|result`; `mask` chỉ ở `draw`; `hint` chỉ ở `draw`; `ops` chỉ ở `draw\|result` | `{"t":"guess.state","round":"abc123","turn":1,"turns":3,"seat":0,"drawer":null,"phase":"pick","startsAt":123456,"endsAt":123456,"isPrivate":false,"players":[...],"choices":[{"vi":"con","en":"dog"},...]}` |
| `guess.hint` | `round: isRoundId`, `hint: isHint` | Gửi mỗi bước gợi ý | `{"t":"guess.hint","round":"abc123","hint":{"step":1,"topic":null,"vi":[["0","A"]],"en":[["0","B"]]}}` |
| `guess.players` | `round: isRoundId`, `players: guessPlayers` | Cập nhật danh sách người chơi | `{"t":"guess.players","round":"abc123","players":[{"seat":0,"score":100,"gained":50,"status":"drawing","name":"Anh"}],...}` |
| `guess.set` | `round: isRoundId`, `i: int(0, MAX_OPS - 1)`, `op: isOp` | Cập nhật nét vẽ cho người đoán | `{"t":"guess.set","round":"abc123","i":0,"op":{"c":1,"w":1,"p":[...]}}` |
| `guess.trim` | `round: isRoundId`, `n: int(0, MAX_OPS)` | Cắt nét | `{"t":"guess.trim","round":"abc123","n":3}` |
| `guess.sync` | `round: isRoundId`, `ops: isOps` | Đồng bộ nét | `{"t":"guess.sync","round":"abc123","ops":[...]}` |

*Cross-reference: `shared/protocol.js:86-164` (CLIENT section) and `shared/protocol.js:135-174` (SERVER section)*

---

## Escape mode

| Message | Fields | Validation | Ví dụ |
|---|---|---|---|
| `escape.result` | `round: isRoundId`, `turn: escapeTurn`, `win: bool`, `ms: int(0, ESCAPE_TIME_MS)` | `turn`: 1-60; `ms`: tính từ `startsAt` | `{"t":"escape.result","round":"abc123","turn":1,"win":true,"ms":4500}` |
| `escape.players` | `round: isRoundId`, `turn: escapeTurn`, `players: escapePlayers` | Cập nhật trạng thái người chơi | `{"t":"escape.players","round":"abc123","turn":1,"players":[{"seat":0,"score":0,"gained":0,"lives":3,"status":"playing"}],...}` |
| `escape.state` | `round: isRoundId`, `turn: escapeTurn`, `seat: int(0, 3)`, `phase: oneOf(ESCAPE_PHASES)`, `startsAt: time`, `endsAt: time`, `isPrivate: bool`, `code?: isRoomCode`, `players: escapePlayers`, `challenge?: string`, `seed?: int(0, 2^32 - 1)` | `phase`: `play\|result\|over`; `challenge` chỉ khi chưa `over`; `seed` chỉ khi `play` | `{"t":"escape.state","round":"abc123","turn":1,"seat":0,"phase":"play","startsAt":123456,"endsAt":123457,"players":[...],"challenge":"bridge","seed":12345}` |

*Cross-reference: `shared/protocol.js:91` and `shared/protocol.js:165-168` (SERVER section)*

---

## Common messages (cùng cả ba chế độ)

| Message | Fields | Validation | Ví dụ |
|---|---|---|---|
| `hello` | `v: int(1)` | Phiên bản giao thức; so sánh với `PROTOCOL_VERSION` (5) | `{"t":"hello","v":5}` |
| `ping` | `id: int(0)` | Đồng bộ độ trễ | `{"t":"ping","id":42}` |
| `pong` | `id: int(0)`, `now: time` | Trả lại cho `ping` | `{"t":"pong","id":42,"now":1234567890}` |
| `error` | `code: oneOf(ERROR_CODES)` | Mã lỗi: `version\|bad_message\|bad_op\|wrong_state\|rate_limited\|room_unavailable\|not_allowed\|bad_request\|forbidden\|not_found` | `{"t":"error","code":"version"}` |
| `welcome` | `now: time`, `state: oneOf(STATES)` | Gửi khi kết nối; `STATES`: `['idle','queued','lobby','starting','drawing','closing','reveal','guessing','escaping']` | `{"t":"welcome","now":1234567890,"state":"lobby"}` |
| `matched` | `mode`, `count: int(2, GUESS_MAX_PLAYERS)`, `startsAt: time` | `count`: 2-8 (guess) hoặc 2-4 (puzzle\|escape) | `{"t":"matched","mode":"guess","count":3,"startsAt":1234567890}` |
| `searching` | `mode`, `since: time`, `savedAt?: orNull(time)` | `savedAt: null` khi kho trống | `{"t":"searching","mode":"escape","since":1234567890,"savedAt":null}` |
| `peers` | `seats: peers` | Mảng người chơi với seat và status | `{"t":"peers","seats":[{"seat":0,"status":"drawing"},{"seat":1,"status":"done"}],...}` |
| `reveal` | `round: isRoundId`, `layout: isLayout`, `prompt: shape(texts)`, `seat?: orNull(seat)`, `half: oneOf(HALF_STATES)`, `pieces: array` | `seat`: null khi chưa có; `half`: `none\|can_save\|saved`; `pieces`: mảng phần vật | `{"t":"reveal","round":"abc123","layout":2,"prompt":{"vi":"con","en":"dog"},"seat":0,"half":"none","pieces":[...]}` |

*Cross-reference: `shared/protocol.js:135-174` (SERVER section); `shared/protocol.js:215-219` (isMessage function)*

---

## Ràng buộc liên Cross-message

Nhiều message có ràng buộc giữa các trường (xem `shared/protocol.js:176-213`):

- `roomFits`: `mode === 'guess'` hoặc `count <= 4`; áp dụng cho `searching`, `matched`, `lobby`
- `guess.state`: ràng buộc pha (`pick`, `draw`, `result`, `over`) với các trường `choices`, `word`, `mask`, `hint`, `ops`
- `escape.state`: ràng buộc `phase` với `challenge`, `seed`, `code`, `players` (`outFits`)
- `escape.players`: ràng buộc `outFits` với mảng players

*Cross-reference: `shared/protocol.js:176-213` (EXTRA constraints)*