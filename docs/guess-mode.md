# Chế độ Vẽ & đoán: hợp đồng chung

Một người vẽ, những người còn lại trong phòng đoán. Chế độ ghép tranh (`puzzle`) giữ nguyên. Người dùng đã duyệt ngày 2026-12-23.

## Luật

- Phòng ghép ngẫu nhiên 2-4 người, phòng riêng 2-8 người. Mỗi chế độ có hàng đợi riêng, cùng mốc chờ của `planRooms`. Không có nửa lưu sẵn: một mình thì chờ tiếp.
- Mỗi người còn trong phòng vẽ đúng một lượt, thứ tự ngẫu nhiên. Một lượt gồm:
  - `pick` 10 s: người vẽ chọn 1 trong 3 từ; hết giờ thì server chọn ngẫu nhiên.
  - `draw` 60 s: nét được chuyển ngay cho người khác. Hết sớm khi mọi người đoán đang kết nối đều đúng.
  - `result` 5 s: mọi người thấy từ và điểm.
- Đáp án đúng bằng tiếng Việt hoặc tiếng Anh, không phân biệt hoa thường, dấu, khoảng trắng thừa. Người vẽ và người đã đúng không đoán được nữa.
- Điểm: người đoán đúng được `50 + round(50 * thời gian còn lại / 60 s)`. Người vẽ được `round(100 * số người đúng / số người đoán)`.
- Người vẽ rời phòng: lượt kết thúc ngay (sang `result`). Mất kết nối quá 10 s: như trên. Còn dưới 2 người: kết thúc trận.
- Hết các lượt: bảng xếp hạng, rồi bỏ phiếu chơi lại như chế độ cũ (ít nhất 2 phiếu).
- Không lưu tranh, câu đoán hay điểm xuống DB hoặc log. Chỉ việc chặn được lưu.

## An toàn

- Từ và 3 lựa chọn chỉ gửi cho người vẽ, cho đến `result`.
- Câu đoán sai: phòng riêng thì cả phòng thấy chữ. Phòng người lạ thì người khác chỉ thấy là có người đoán sai.
- Câu đúng hoặc gần đúng: không bao giờ gửi chữ cho người khác, ở cả hai loại phòng.
- Client luôn hiện chữ bằng `textContent`.

## Hằng số (`shared/config.js`)

`PROTOCOL_VERSION = 2`, `MODES = ['puzzle', 'guess']`, `GUESS_LAYOUT = 4` (khung vẽ vuông 1200x1200, dùng lại mảnh của layout 4 cho `createPad`, `isOps`, `setOp`, `cleanOps`, `drawPiece`), `GUESS_PICK_MS`, `GUESS_DRAW_MS`, `GUESS_RESULT_MS`, `GUESS_MAX_PLAYERS = 8`, `MAX_GUESS_LENGTH = 40`.

## Client gửi

| t | Trường |
|---|---|
| `queue.join`, `room.create` | thêm `mode?`; thiếu là `puzzle` |
| `guess.pick` | `round, i` (0-2) |
| `guess.say` | `round, text` (1-40 ký tự sau khi bỏ khoảng trắng hai đầu, không có ký tự điều khiển) |
| `guess.block` | `round, seat`: không ghép với người này nữa |
| `draw.set`, `draw.trim`, `draw.sync` | như cũ; chỉ nhận của người vẽ trong `draw` |
| `room.start`, `room.leave`, `rematch` | như cũ |

`round` đổi ở mỗi lượt, nên nét và câu đoán đến muộn tự bị bỏ.

## Server gửi

- `welcome.state` thêm `guessing`. `searching`, `matched`, `lobby` thêm `mode`; `count` tối đa 8 (`guess`) hoặc 4 (`puzzle`). `searching.savedAt` là `null` với `guess`.
- `guess.state`: toàn bộ trạng thái, gửi khi đổi pha và khi nối lại.
  `{ round, turn, turns, seat, drawer, phase, startsAt, endsAt, isPrivate, players, choices?, word?, mask?, ops? }`
  - `turn` từ 1; `turns` tổng số lượt; `seat` của người nhận, 0-7, cố định cả trận.
  - `phase`: `pick`, `draw`, `result`, `over`. Ở `over`: `startsAt = endsAt`, không có `drawer` (null).
  - `choices`: `[{vi, en}] x3`, chỉ người vẽ, chỉ ở `pick`. `word`: `{vi, en}`, người vẽ ở `draw`, mọi người ở `result` (null nếu chưa chọn từ).
  - `mask`: `{vi: [3, 4], en: [5]}`, số chữ cái từng tiếng, cho người đoán ở `draw`.
  - `ops`: nét hiện có, ở `draw` và `result`.
- `guess.players`: `{ round, players }`. `players`: `[{ seat, score, gained, status }]`, `status`: `drawing | guessing | solved | offline | left`; `gained` là điểm của lượt này.
- `guess.set {round, i, op}`, `guess.trim {round, n}`, `guess.sync {round, ops}`: nét chuyển cho người khác người vẽ.
- `guess.said`: `{ round, seat, result, text? }`, `result`: `wrong | close | right`. Có `text` khi gửi cho chính người đoán, hoặc khi `wrong` trong phòng riêng.
- `rematch`, `idle`, `error` như cũ (`votes`, `of` tối đa 8).

## Từ (`data/words.json`)

`[{ id, vi, en, also? }]`. `also`: các đáp án khác cũng được nhận. `shared/answer.js`:

- `normalize(text)`: chữ thường, bỏ dấu, `đ` thành `d`, bỏ dấu câu, gộp khoảng trắng.
- `judge(text, word)`: `'right' | 'close' | 'wrong'`.
- `maskOf(word)`: `{vi, en}`.
- `wordErrors(data)`: danh sách lỗi định dạng, rỗng là hợp lệ.
