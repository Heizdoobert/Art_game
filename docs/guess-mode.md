# Chế độ Vẽ & đoán: hợp đồng chung

Một người vẽ, những người còn lại trong phòng đoán. Chế độ ghép tranh (`puzzle`) giữ nguyên. Người dùng đã duyệt ngày 2026-12-23.

## Luật

- Phòng ghép ngẫu nhiên 2-4 người, phòng riêng 2-8 người. Mỗi chế độ có hàng đợi riêng, cùng mốc chờ của `planRooms`. Không có nửa lưu sẵn: một mình thì chờ tiếp.
- Trận bắt đầu với 2-3 người: mỗi người vẽ hai lượt, cùng một thứ tự lặp lại. Từ 4 người: mỗi người một lượt. Thứ tự ngẫu nhiên. Một lượt gồm:
  - `pick` 10 s: người vẽ chọn 1 trong 3 từ; hết giờ thì server chọn ngẫu nhiên.
  - `draw` 60 s: nét được chuyển ngay cho người khác. Hết sớm khi mọi người đoán đang kết nối đều đúng.
  - `result` 8 s: mọi người thấy từ và điểm. Lượt chưa có từ thì bỏ qua pha này.
- Đáp án đúng bằng tiếng Việt hoặc tiếng Anh, không phân biệt hoa thường, khoảng trắng thừa. Dấu gõ thiếu cũng được, nhưng dấu đã gõ phải có trong cùng tiếng của đáp án: "dep" và "dép" đúng cho "dép", "đẹp" chỉ là gần đúng. Từ đệm quanh đáp án thì bỏ qua: a, an, the, là ở đầu; hả, à, nhỉ, phải không ở cuối. Người vẽ và người đã đúng không đoán được nữa.
- Điểm: người đoán đúng được `50 + round(50 * thời gian còn lại / 60 s)`. Người vẽ được `round(100 * số người đúng / số người đoán)`.
- Không còn người đoán nào đang kết nối quá 10 s: lượt kết thúc. Lượt mới không bắt đầu khi ngoài người vẽ không còn ai kết nối đã quá 10 s: sang `over`.
- Người vẽ rời phòng: lượt kết thúc ngay. Mất kết nối quá 10 s: như trên. Còn dưới 2 người: kết thúc trận.
- Phòng riêng nhận người qua liên kết cho đến khi phòng đóng, ở mọi pha:
  - Người mới ngồi ghế kế tiếp, 0 điểm, đoán và trò chuyện được ngay, vẽ một lượt sau mọi lượt đã xếp. Một trận có tối đa 8 ghế, tính cả người đã rời.
  - Người đã rời quay lại đúng ghế, điểm, số lượt còn lại, và vẫn là người biết nếu đã đoán ra.
  - Người bị chặn với một ai đang trong phòng thì không vào được. Phòng người lạ không nhận thêm ai.
- Hết các lượt: bảng xếp hạng, rồi bỏ phiếu chơi lại: 15 s, cần ít nhất 2 phiếu.
  - Không đủ phiếu: chỉ xóa phiếu, không ai bị đưa ra.
  - Đủ phiếu: phòng riêng thì mọi người đang kết nối cùng chơi, phòng người lạ thì chỉ người đã bỏ phiếu.
- Đang ở sảnh mà vào hàng đợi, tạo phòng hay mở liên kết phòng khác thì tự rời sảnh cũ. Đang đếm ngược hay đang chơi thì trả `wrong_state`.
- Không lưu tranh, câu đoán, điểm hay biệt danh xuống DB hoặc log. Chỉ việc chặn được lưu.

## Gợi ý

Trong `draw`, cứ 10 s có thêm một gợi ý (5 lần: 10, 20, 30, 40, 50 s). Điểm không đổi vì gợi ý.

- Bước 1: chủ đề của từ, một id trong `TOPICS`.
- Bước 2-5: chữ cái của từng thứ tiếng. Sau bước `k + 1` có `round(k / 4 * floor(n / 2))` chữ, `n` là số chữ cái của đáp án tiếng đó. Vị trí ngẫu nhiên, chỉ thêm, không đổi; chữ giữ nguyên dấu.
- Không bao giờ hiện quá nửa số chữ, kể cả của một đáp án khác nằm trong đó ("mèo" trong "con mèo").
- Tiếng Việt: từ chỉ loại đứng đầu (con, cái, quả, cây, chiếc) chỉ được dùng khi các chữ khác đã hết phần.
- Người vẽ và người đoán cùng thấy các gợi ý đã đưa. Gợi ý chưa đến giờ không rời server.

## Biệt danh

Chỉ ở phòng riêng, không bắt buộc. 1-16 ký tự sau khi bỏ khoảng trắng hai đầu, NFC, nhìn thấy được, không có ký tự điều khiển hay định dạng. Có liên kết, email hay số điện thoại thì trả `not_allowed`. Hai người trùng tên được; client thêm số ghế. Không có tên thì gọi theo số. Chỉ nằm trong RAM.

## An toàn

- Từ và 3 lựa chọn chỉ gửi cho người vẽ, cho đến `result`.
- Chữ người chơi gõ: xem mục "Khung chat". Chữ của câu đúng, gần đúng hay chứa đáp án không bao giờ đến người chưa đoán ra.
- Client luôn hiện chữ bằng `textContent`.

## Hằng số (`shared/config.js`)

`PROTOCOL_VERSION = 3`, `MODES = ['puzzle', 'guess']`, `GUESS_LAYOUT = 4` (khung vẽ vuông 1200x1200, dùng lại mảnh của layout 4 cho `createPad`, `isOps`, `setOp`, `cleanOps`, `drawPiece`), `GUESS_PICK_MS`, `GUESS_DRAW_MS`, `GUESS_RESULT_MS`, `GUESS_MAX_PLAYERS = 8`, `MAX_GUESS_LENGTH = 80`, `REACTIONS = 4`, `FEED_KEEP = 40`, `GUESS_TWICE_MAX = 3` (tối đa chừng này người thì vẽ hai lượt), `GUESS_HINT_MS = 10_000`, `GUESS_HINTS = 5`, `MAX_NAME_LENGTH = 16`, `TOPICS` (`animal`, `food`, `object`, `clothing`, `place`, `nature`, `job`, `activity`, `vehicle`).

## Client gửi

| t | Trường |
|---|---|
| `queue.join`, `room.create` | thêm `mode?`; thiếu là `puzzle` |
| `room.create`, `room.join` | thêm `name?`. Tên sai định dạng (kể cả chuỗi rỗng) là `bad_message`: không có tên thì bỏ trường này. Đang ở trong phòng mà gửi `room.join` với đúng mã phòng đó và tên mới thì đổi tên |
| `guess.pick` | `round, i` (0-2) |
| `guess.say` | `round, text` (1-80 ký tự sau khi bỏ khoảng trắng hai đầu, không có ký tự điều khiển) |
| `guess.react` | `round, i` (0-3): cảm xúc nhanh |
| `guess.block` | `round, seat`: không ghép với người này nữa. Nhận ở mọi pha, cả khi lượt đã đổi |
| `draw.set`, `draw.trim`, `draw.sync` | như cũ; chỉ nhận của người vẽ trong `draw` |
| `room.start`, `room.leave`, `rematch` | như cũ |

`round` đổi ở mỗi lượt, nên nét và câu đoán đến muộn tự bị bỏ.

## Server gửi

- `welcome.state` thêm `guessing`. `searching`, `matched`, `lobby` thêm `mode`; `count` tối đa 8 (`guess`) hoặc 4 (`puzzle`). `searching.savedAt` là `null` với `guess`.
- `lobby` thêm `names` (chỉ `guess`): tên từng người đang kết nối, theo thứ tự vào, `null` nếu không có. Dài đúng `count`; phần tử đầu là chủ phòng.
- `guess.state`: toàn bộ trạng thái, gửi khi đổi pha và khi nối lại.
  `{ round, turn, turns, seat, drawer, phase, startsAt, endsAt, isPrivate, code?, players, choices?, word?, mask?, hint?, ops? }`
  - `turn` từ 1; `turns` tổng số lượt (tối đa 11), đổi khi có người vào hoặc rời; `seat` của người nhận, 0-7, cố định cả trận.
  - `code`: mã phòng, chỉ có ở phòng riêng.
  - `phase`: `pick`, `draw`, `result`, `over`. Ở `over`: `startsAt = endsAt`, không có `drawer` (null).
  - `choices`: `[{vi, en}] x3`, chỉ người vẽ, chỉ ở `pick`. `word`: `{vi, en}`, người vẽ ở `draw`, mọi người ở `result`.
  - `mask`: `{vi: [3, 4], en: [5]}`, số chữ cái từng tiếng, cho người đoán ở `draw`.
  - `hint`: các gợi ý đã đưa, cho mọi người ở `draw`: `{ step, topic, vi, en }`. `step` 0-5; `topic` là `null` ở bước 0. `vi`, `en`: `[[i, chữ], ...]`, `i` là số thứ tự từ 0 của chữ cái trong cả đáp án, đếm liền qua các tiếng như `mask`, không đếm khoảng trắng và dấu câu. Gợi ý kế tiếp đến lúc `startsAt + (step + 1) * GUESS_HINT_MS`, khi `step < GUESS_HINTS`.
  - `ops`: nét hiện có, ở `draw` và `result`.
- `guess.hint`: `{ round, hint }`, mỗi bước một lần; `hint` như trên, gồm cả các bước trước.
- `guess.players`: `{ round, players }`. `players`: `[{ seat, score, gained, status, name? }]`, dài thêm khi có người mới vào giữa trận; `status`: `drawing | guessing | solved | offline | left`; `gained` là điểm của lượt này.
- `guess.set {round, i, op}`, `guess.trim {round, n}`, `guess.sync {round, ops}`: nét chuyển cho người khác người vẽ.
- `guess.said`: `{ round, seat, result, text?, i?, aside? }`, `result`: `wrong | close | right | chat | react`. Xem "Khung chat".
- `guess.feed`: `{ round, items }`, gửi sau `guess.state` khi nối lại hoặc vào giữa trận: tối đa `FEED_KEEP` mục `guess.said` gần nhất của trận mà chính người đó được thấy, kể cả câu gửi lúc người đó mất kết nối hay đã rời (bỏ `t`, giữ `round` của từng mục). Người mới vào thì rỗng.
- `rematch`, `idle`, `error` như cũ (`votes`, `of` tối đa 8). `rematch` với `votes: 0`: phiếu đã bị xóa, người nhận vẫn ở trong phòng và bỏ phiếu lại được.

## Từ (`data/words.json`)

`[{ id, topic, vi, en, also? }]`. `topic`: một id trong `TOPICS`. `also`: các đáp án khác cũng được nhận. `shared/answer.js`:

- `normalize(text)`: chữ thường, bỏ dấu, `đ` thành `d`, bỏ dấu câu, gộp khoảng trắng.
- `judge(text, word)`: `'right' | 'close' | 'wrong'`. Đúng chữ mà sai dấu là `close`.
- `maskOf(word)`: `{vi, en}`.
- `wordErrors(data)`: danh sách lỗi định dạng, rỗng là hợp lệ.

## Khung chat (duyệt lại ngày 2026-12-23)

Một khung chat chung cho cả phòng, ở phòng riêng lẫn phòng người lạ, mở suốt trận: `pick`, `draw`, `result`, `over`. Đoán và trò chuyện dùng chung một ô nhập và `guess.say`. Mỗi người thấy lịch sử của cả trận.

"Người biết" là người vẽ và những người đã đoán đúng trong lượt.

| Khi nào, ai gửi | Kết quả | Ai thấy chữ |
|---|---|---|
| `draw`, người chưa đoán ra, sai | `wrong` | cả phòng |
| `draw`, người chưa đoán ra, gần đúng hoặc chứa đáp án | `close` | người gửi và người biết; người khác chỉ thấy là gần đúng |
| `draw`, người chưa đoán ra, đúng | `right` | người gửi; người khác chỉ thấy là đã đúng |
| `pick`, người vẽ; `draw`, người biết | `chat`, `aside: true` | chỉ người biết; người khác nhận khi hết lượt |
| `pick`, người khác; `result`, `over`, bất kỳ ai | `chat` | cả phòng |
| `guess.react`, bất kỳ ai, pha nào | `react`, `i` | cả phòng (4 biểu tượng cố định, không chữ) |

- Hết lượt, ai chưa thấy các câu `aside` của lượt đó thì nhận chúng bằng `guess.said`, đúng thứ tự, vẫn có `aside: true` và `round` của lượt đó; tối đa `FEED_KEEP` câu cuối. Chúng đến ngay sau `guess.state` của `result` hoặc `over`; lượt bị bỏ qua `result` thì đến ngay trước `guess.state` của lượt sau.
- "Chứa đáp án" xét cả khi chữ bị tách bằng khoảng trắng hay dấu câu ("m è o"), và dùng cùng luật về dấu: "đẹp quá" không chứa "dép". Đáp án nhiều tiếng thì chỉ cần một tiếng đúng dấu.
- Câu có liên kết, email hay dãy từ 8 chữ số trở lên: không phát, trả `error` mã `not_allowed`.
- Ẩn một người (mute) làm ở client, chỉ trong trận đó. `guess.block` giữ nguyên.
- Cảm xúc dùng chung giới hạn tốc độ với `guess.say`. Lịch sử chỉ nằm trong RAM và mất khi phòng đóng.
