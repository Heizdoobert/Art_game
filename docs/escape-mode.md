# Chế độ Thoát nạn: hợp đồng chung

Tên trong game: "Thoát nạn" / "Close Call" (tạm). Một chuỗi thử thách vài giây, mỗi thử thách một câu lệnh; hỏng thì có tai nạn buồn cười vô hại và mất một mạng. Hai chế độ cũ (`puzzle`, `guess`) giữ nguyên. Bản thiết kế ngày 2026-12-23, đã làm. Các con số là ước đoán đầu, chỉnh sau khi chơi thử.

Lúc làm, hai người làm song song: người A làm `shared/` và `server/`, người B làm `web/`. Xem "Chia việc".

## Luật

- 3 mạng. Làm sai hoặc hết giờ: mất 1 mạng. Hết mạng: bị loại.
- Thứ tự thử thách xáo theo từng túi 8: gặp đủ 8 rồi mới lặp, và thử thách đầu túi mới khác thử thách cuối túi cũ.
- Giờ mỗi thử thách: `max(3000, làm tròn trăm(6000 * 0.9^bậc))` ms, `bậc = floor((lượt - 1) / 4)`.

| Lượt | 1-4 | 5-8 | 9-12 | 13-16 | 17-20 | 21-24 | 25-28 | từ 29 |
|---|---|---|---|---|---|---|---|---|
| ms | 6000 | 5400 | 4900 | 4400 | 3900 | 3500 | 3200 | 3000 |

- Thắng: `100 + round(50 * (giờ - ms đã dùng) / giờ)` điểm. Thua: 0.
- Cứ 10 lần thắng liền: thêm 1 mạng, tối đa 3. Chuỗi vẫn đếm tiếp khi đang đủ mạng; thua thì về 0.
- Chơi một mình: đến khi hết mạng. Không cần server.
- Phòng 2-4 người (người lạ hay phòng riêng): mọi người cùng một thử thách, cùng `seed`, cùng lúc. Trận hết khi còn tối đa 1 người chưa bị loại, hoặc sau 60 lượt (khoảng 8 phút, để hai người giỏi hay hai bot không giữ phòng mãi).
- Xếp hạng: ai trụ lâu hơn đứng trên; bị loại cùng lượt (hoặc cùng còn sống sau lượt 60) thì hơn điểm đứng trên; bằng điểm thì đồng hạng. Tất cả bị loại cùng lượt là trường hợp đó, không có lượt phụ.
- Rời phòng: thua ngay, tính là trụ đến lượt cuối đã chơi trọn.
- Không máu, không thương tích, không điện giật, không chủ đề tự hại. Nhân vật luôn đứng dậy được ngay.

## Vì sao cùng lượt, không chạy tự do

Mọi người chơi từng lượt cùng nhau. Nhờ vậy "người trụ cuối" có nghĩa rõ ràng, server chỉ giữ một đồng hồ, khung chat nói về cùng một chuyện, và nối lại chỉ cần một message. Cái giá là người xong sớm chờ người chậm: không quá giờ của lượt cộng `LATE_MS`. Chạy tự do phải có đồng hồ riêng cho từng người và cách so hai người đang ở hai lượt khác nhau.

## Máy trạng thái

Một lượt có ba đoạn, nhưng chỉ hai pha trên mạng. `play` gửi trước giờ bắt đầu `ESCAPE_READY_MS`, nên độ trễ mạng nằm gọn trong lúc đọc lệnh, và client tự mở màn đúng `startsAt`.

```
play:   [nhận] --đọc lệnh 2 s--> startsAt --chơi--> endsAt --chờ kết quả muộn <= LATE_MS-->
result: 2 s, thấy ai thoát ai dính --> play (lượt sau) hoặc over
over:   xếp hạng, chat, bỏ phiếu chơi lại
```

### Phòng (`server/escape.js`)

`createEscape(deps, { players, code })`, dựng trên `createParty` với `mode: 'escape'`, `max: 4`, `last: 'over'`, trả cùng hình dạng như `createGuess`; `state` báo ra ngoài là `escaping` ở cả ba pha. Sảnh, đếm ngược, hết hạn, bỏ phiếu do `party.js` lo.

| Sự kiện | Việc |
|---|---|
| `start(here)` | xáo ghế bằng `shuffle` của `party.js`; `round` mới; `seed` trận = số nguyên 32 bit ngẫu nhiên; mỗi người `newPlayer()`; `turn = 0`; sang lượt. `turnAt` chỉ cho thứ tự thử thách và giờ |
| sang lượt | `turn++`; `seed` của lượt là số ngẫu nhiên mới, không lấy từ `turnAt`; xóa `gained` và kết quả lượt; `startsAt = now + ESCAPE_READY_MS`; `endsAt = startsAt + limit`; pha `play`; gửi `escape.state`; hẹn hết lượt ở `endsAt + LATE_MS` |
| kết quả hợp lệ | `settle` ngay; gửi `escape.players`; mọi người chưa bị loại đã có kết quả thì hết lượt |
| hết lượt | ai còn thiếu kết quả thì `settle` là thua; pha `result` 2 s; sau đó còn từ 2 người chưa bị loại và `turn < 60` thì sang lượt, không thì `over` |
| `over` | `startsAt = endsAt = now`; `party.rest()`; gửi `escape.state` |
| mất kết nối | không có luật riêng: vẫn được chờ đến `endsAt + LATE_MS`, không có kết quả thì mất mạng. Vắng hẳn thì bị loại sau tối đa 3 lượt |
| nối lại | `escape.state` rồi `guess.feed`. Trong `play` mà chưa có kết quả thì chơi tiếp phần giờ còn lại |
| rời phòng, chưa `over` | nếu chưa bị loại thì `out = turn - 1` khi đang `play`, `out = turn` khi đang `result`. Còn dưới 2 thành viên: `over` ngay. Còn lại: kiểm tra xem lượt đã đủ kết quả chưa |
| rời phòng ở `over` | chỉ đổi trạng thái thành `left`, thứ hạng giữ nguyên |

Người bị loại vẫn là thành viên: xem, chat, bỏ phiếu chơi lại. Bị loại giữa lượt không kết thúc trận trước khi lượt đó xong, vì người còn lại có thể cũng thua.

### Chơi một mình (`web/escape.js`)

Chạy trong trình duyệt ở mọi bản (có server hay GitHub Pages), không gửi gì, không qua `party.js` (nó cần ít nhất 2 người). Vòng lặp tự tạo cùng hình dạng `escape.state` với một người chơi, `round: null`, rồi đưa cho cùng hàm hiển thị:

`play` (2 s đọc lệnh + giờ chơi) → có kết quả hoặc hết giờ: `settle` → `result` 2 s → `play` hoặc `over` khi `out !== null`. Không chờ `LATE_MS`, không giới hạn 60 lượt.

Trang bị ẩn (`visibilitychange`) khi đang `play`: bỏ lượt dở, lúc quay lại chơi lại đúng lượt đó từ phần đọc lệnh, không mất mạng. Trong phòng thì đồng hồ không dừng.

## Luật thuần (`shared/escape.js`)

Một file cho luật và phần logic của cả 8 thử thách, chỉ import `config.js`. Một file vì các thử thách dùng chung vài hàm hình học và mỗi cái chỉ 15-30 dòng. Không `Date`, `Math.random`, DOM. Phần vẽ nằm riêng ở `web/scenes.js`, vì server không cần.

```js
random(seed)               // mulberry32: hàm trả số trong [0, 1)
limitAt(turn)              // ms, bảng ở trên
turnAt(seed, turn)         // { challenge, seed, limit }: thử thách và seed riêng của lượt
newPlayer()                // { score: 0, gained: 0, lives: 3, streak: 0, out: null }
settle(p, turn, win, ms, limit) // sửa p; hết mạng thì p.out = turn
ranked(players)            // bản sao có thêm `rank`, sắp theo out (null trên cùng), rồi score; bằng cả hai thì cùng rank
CHALLENGES                 // { bridge, umbrella, shark, boat, wire, window, bee, pigeons }
begin(challenge, seed, limit) // { challenge, limit, s, done: null, at: null, last: null }
feed(play, e)              // đưa một sự kiện vào, sửa và trả play
```

`turnAt` dựng lại các túi từ đầu mỗi lần gọi; vài chục túi nên không đáng nhớ đệm. Trùng ở mép túi thì đổi chỗ phần tử đầu và cuối của túi mới.

### Giao diện của một thử thách

```js
bridge: {
  minMs: (limit) => 300,     // thắng sớm hơn mức này là không thể; chỉ server dùng
  setup: (rand, limit) => s, // object JSON thuần, mọi biến thể lấy từ rand
  on: (s, e, limit) => undefined, // sửa s; trả true là thoát, false là dính, undefined là chưa xong
}
```

Sự kiện `e`, `t` là ms tính từ `startsAt`:

| `k` | Trường | Khi nào |
|---|---|---|
| `tick` | `t` | mỗi khung hình |
| `down`, `move`, `up` | `x, y, t` | một con trỏ duy nhất, đơn vị khung |
| `key`, `keyup` | `key, t` | `key`: `left`, `right`, `up`, `down`, `ok` (`keyup` chỉ có `ok`) |

`feed` lo phần chung:

1. `play.done` đã có: bỏ qua.
2. `e.t >= limit`: `done = 'fail'`, `at = limit`.
3. `move` hay `up` khi chưa `down`: bỏ (`play.last` là điểm con trỏ gần nhất, `null` khi không nhấn). `move` được thêm `x0, y0` là điểm trước đó, để `on` xét cả đoạn thẳng.
4. Gọi `on`. Có kết quả thì `done = 'win' | 'fail'`, `at = s.at ?? round(e.t)`.
5. Thắng khi `e.t < minMs` (phím giữ sẵn, bấm mò, tay đặt sẵn): `at = minMs`, `done` vẫn `null` cho đến sự kiện đầu tiên có `t >= minMs`; trong lúc đó bỏ qua mọi thao tác. Nếu không, server sẽ bỏ kết quả và người chơi mất mạng oan. Chỉ đọc `at` khi `done` đã có.

`on` luôn xét mốc giờ trước rồi mới xét thao tác. Vị trí vật chuyển động là hàm của `t`, không cộng dồn theo khung hình, nên máy 30 Hz và 120 Hz ra cùng kết quả.

Kiểm thử bằng `node --test`: `begin(...)` rồi `feed` một mảng sự kiện, xem `done` và `at`.

## Hằng số (`shared/config.js`)

`PROTOCOL_VERSION = 4` (tab cũ mở liên kết phòng riêng của chế độ mới sẽ được báo tải lại), `MODES = ['puzzle', 'guess', 'escape']`, `ESCAPE_MAX_PLAYERS = 4`, `ESCAPE_LIVES = 3`, `ESCAPE_LIFE_STREAK = 10`, `ESCAPE_TIME_MS = 6_000`, `ESCAPE_MIN_TIME_MS = 3_000`, `ESCAPE_STEP_TURNS = 4`, `ESCAPE_READY_MS = 2_000`, `ESCAPE_RESULT_MS = 2_000`, `ESCAPE_MAX_TURNS = 60`. Dùng lại `LATE_MS` (1500).

## Client gửi

| t | Trường |
|---|---|
| `queue.join`, `room.create` | `mode: 'escape'` |
| `escape.result` | `round`, `turn` (1-60), `win` (boolean), `ms` (0-6000, số nguyên, tính từ `startsAt`) |
| `guess.say`, `guess.react`, `guess.block` | như cũ, dùng cho khung chat của phòng này |
| `room.start`, `room.leave`, `rematch` | như cũ |

`round` ở chế độ này là mã của cả trận, không đổi theo lượt; `turn` phân biệt lượt. Nhờ vậy câu chat gửi đúng lúc sang lượt không bị mất.

Client gửi `escape.result` đúng một lần mỗi lượt, ngay khi `play.done` có giá trị, kể cả thua và hết giờ. Người đã bị loại không gửi.

## Server gửi

- `welcome.state` thêm `escaping` (vào `STATES`). `searching`, `matched`, `lobby` có `mode: 'escape'`, `count` tối đa 4, `searching.savedAt` là `null`.
- `escape.state`, gửi khi đổi pha và khi nối lại:
  `{ round, turn, seat, phase, startsAt, endsAt, isPrivate, code?, players, challenge?, seed? }`
  - `phase`: `play | result | over`; `seat`: 0-3, cố định cả trận; `turn`: 1-60.
  - `play`: `startsAt`, `endsAt` là khoảng được thao tác, `endsAt - startsAt = limitAt(turn)`. Có `challenge` và `seed` (nguyên, 0 đến 2^32 - 1).
  - `result`: `startsAt < endsAt`, `endsAt` là lúc sang pha sau. Có `challenge`, không có `seed`.
  - `over`: `startsAt = endsAt`, không có `challenge` và `seed`.
- `escape.players`: `{ round, turn, players }`, gửi khi có kết quả mới hoặc đổi kết nối.
- Phòng riêng có biệt danh như Vẽ & đoán: client gửi `name` trong `room.create`, `room.join`; `lobby` có `names`. Phòng người lạ không có.
- `players`: 2-4 mục theo thứ tự ghế, `[{ seat, score, gained, lives, out, status, name? }]`. `name` chỉ có ở phòng riêng, khi người đó đã đặt.
  - `gained` 0-150, điểm của lượt này. `lives` 0-3. `out`: `null` hoặc 0-60, lượt cuối trụ được.
  - `status`, lấy mục đúng đầu tiên: `left`, `out` (đã bị loại), `offline`, `safe` (lượt này đã thoát), `hit` (lượt này đã dính), `playing`.
- `guess.said`, `guess.feed`, `rematch`, `idle`, `error` như cũ. `guess.said` ở đây chỉ có `chat` và `react`, không có `aside`.

`isServerMessage` kiểm tra đúng các ràng buộc trên, gồm trường nào có mặt ở pha nào.

## Server kiểm tra kết quả

Đặt `t = now() - startsAt`. `escape.result` bị bỏ im lặng khi: không ở `play`, sai `round` hoặc `turn`, người gửi đã bị loại, đã có kết quả của lượt này, báo thắng khi `t < minMs(limit)`, hoặc `ms > limit`. Còn lại nhận, với `ms = max(m.ms, t - LATE_MS, minMs(limit))` khi thắng.

- Người chơi thật không bị chặn oan bởi `minMs`: đồng hồ client lấy theo điểm giữa của ping, nên kết quả luôn đến ở `t` khoảng `ms + RTT / 2`.
- Đến sau `endsAt + LATE_MS`: lượt đã hết, coi như thua. Client hiện theo trạng thái của server, kể cả khi trên máy đã thấy thắng.
- Đứt mạng rồi nối lại trong cùng lượt: trang còn mở thì giữ ván dở; nếu đã có kết quả mà server vẫn báo `playing` thì gửi lại. Tải lại trang thì thử thách bắt đầu lại từ `setup`, giờ vẫn chạy.

### Giới hạn chống gian lận

Server không xem thao tác, chỉ nhận lời báo. Client bị sửa có thể báo thắng mọi lượt, nên **có thể thắng mọi trận**. Nó cũng có thể khai nhanh hơn thật tối đa 1,5 s mỗi lượt (25 điểm khi giờ là 3 s), và biết trước cách giải trong 2 s đọc lệnh.

Server giữ: thứ tự và `seed`, đồng hồ, mạng, điểm, thời điểm bị loại; mỗi người một kết quả mỗi lượt; tối đa 150 điểm một lượt; không thắng sớm hơn `minMs`. Vì vậy không ai sửa được điểm hay mạng của người khác.

Chấp nhận mức này vì không có bảng xếp hạng chung, không có phần thưởng, và phòng người lạ có nút chặn. Gửi cả chuỗi thao tác để server chạy lại chỉ làm việc gian lận khó hơn chứ không ngăn được: chuỗi thao tác cũng giả được.

Điều phải giữ kín: `seed` của trận và các lượt sau. Mỗi lượt chỉ gửi `seed` của lượt đó, và số này được tạo riêng cho từng lượt: `seed` của `turnAt` là đầu ra của một bộ sinh 32 bit, dò ngược trong chốc lát là ra `seed` của trận. Trang chơi một mình vẫn dùng `turnAt(...).seed`; trong phòng, client phải dùng đúng `challenge` và `seed` nhận được. Kỷ lục chơi một mình nằm trên máy, người chơi tự sửa được.

## Khung chat

Dùng nguyên khung chat và `isForbidden` của `server/chat.js`. Không có đáp án nên mọi câu là `chat`, cả phòng cùng thấy; không dùng `hasAnswer`.

- Server nhận `guess.say`, `guess.react` ở cả ba pha với đúng `round` của trận. Giữ một danh sách chung `FEED_KEEP` mục cuối cho cả phòng, gửi lại bằng `guess.feed` khi nối lại; trận mới thì danh sách trống. Gửi lúc đang đếm ngược chơi lại thì bị bỏ, như Vẽ & đoán. Liên kết, email, số điện thoại: `not_allowed`.
- `guess.block`: chỉ nhận `round` của trận hiện tại, người kia có thể đã rời. Dùng `store.blockPlayer` như `guess.js`.
- Giới hạn tốc độ `guesses` của hub áp dụng sẵn.
- Người còn sống đọc được tin và gửi được cảm xúc nhanh, nhưng ô nhập chữ bị ẩn, để bàn phím điện thoại không che màn chơi. Bấm nút cảm xúc không được lấy mất focus của khung chơi. Người bị loại và mọi người ở `over` có khung đầy đủ. Đây là luật hiển thị, server không chặn.
- Không lưu điểm, kết quả hay chữ xuống DB hoặc log.

## Tám thử thách

Khung vuông 1000 x 1000, gốc trên trái, y đi xuống. Trên điện thoại 390 px, khung rộng khoảng 382 px: 1 đơn vị = 0,38 px, 115 đơn vị = 44 px.

`r(a, b)` là số nguyên theo `seed` trong đoạn đó; `L` là giờ của lượt (ms); `u = t / L`. Khung bị che cho đến `startsAt`. Khi `L` ngắn lại, mọi chuyển động tính theo `u` nhanh lên tương ứng; kích thước và dung sai giữ nguyên. Các ước tính "ở 3 s" gồm khoảng 0,6 s để nhìn ra tình huống, phải đo lại bằng tay.

Quy tắc chung:

- Nét chưa đạt thì biến mất khi nhấc tay, vẽ lại được. Chỉ những chỗ ghi "dính ngay" mới thua trước khi hết giờ.
- Phân biệt đúng sai không bao giờ chỉ bằng màu.
- Bốn thử thách chọn đích (cá mập, thuyền, dây, bồ câu) dùng chung `s.pick`, chỉ số trong mảng đích: `left`/`up` về đích trước còn dùng được, `right`/`down` sang đích sau (vòng tròn), `ok` tác động như chạm vào đích. Bắt đầu ở đích dùng được đầu tiên; đích vừa xong thì tự nhảy sang đích kế tiếp. Khung chọn chỉ vẽ khi người chơi đang dùng bàn phím.

### 1. `bridge`: vẽ cầu

- **Lệnh**: "Vẽ cây cầu!" / "Draw a bridge!"
- **Cảnh**: hai bờ đất, khe ở giữa, dưới khe là đống gối. Nhân vật đứng bờ trái, nhấp nhổm muốn đi.
- **Biến thể**: mép trái `xl = r(260, 330)`, mép phải `xr = xl + r(300, 420)`, cao độ `yl = r(480, 620)`, `yr = yl + r(-80, 80)`.
- **Trạng thái**: `{ xl, xr, yl, yr, path: [x, y, ...], side, plank }`. `side`: vùng vừa chạm (`'L' | 'R' | null`); `plank`: 0-1, phần cầu dựng bằng phím.
- **Thắng**: một nét nối hai vùng, theo chiều nào cũng được. Vùng trái: `x` trong `[xl - 200, xl + 40]`, `|y - yl| <= 90`. Vùng phải: `x` trong `[xr - 40, xr + 200]`, `|y - yr| <= 90`. Lấy mẫu nét mỗi 10 đơn vị; giữa hai vùng, `y` phải nằm trong `[min(yl, yr) - 220, max(yl, yr) + 220]`, ra ngoài thì `side` về `null`. Thắng ngay khi chạm vùng thứ hai, không cần nhấc tay.
- **Thua**: chỉ khi hết giờ. `minMs`: 300.
- **Tai nạn**: nhân vật bước ra khoảng không, đứng yên một nhịp, rơi "bụp" xuống đống gối, ngoi lên với một cái lông vũ trên đầu.
- **Ở 3 s**: nét dài khoảng 115-160 px, 0,5 s; chuột tương tự.
- **Bàn phím**: mỗi lần `right` cầu dài thêm 60 đơn vị theo `x` (tối đa 7 lần, giữ phím cũng được).
- **Giảm chuyển động**: nhân vật đứng yên; tai nạn là một hình tĩnh trên đống gối.

### 2. `umbrella`: vẽ ô che thiên thạch

- **Lệnh**: "Vẽ ô che thiên thạch!" / "Draw an umbrella!"
- **Cảnh**: đồng cỏ đêm, ba viên thiên thạch nhỏ như bỏng ngô bay tới từ một phía, vệt đuôi chỉ rõ hướng.
- **Biến thể**: nhân vật ở `hx = r(300, 700)`, tâm `C = (hx, 780)`; hướng `slant` là -1, 0 hoặc 1 (lệch trái, thẳng, lệch phải).
- **Trạng thái**: `{ hx, slant, path, hits: [5 boolean] }`.
- **Thắng**: một nét cắt đủ 5 tia từ `C`, ở khoảng cách 150-480. Góc các tia so với phương thẳng đứng: `slant * 35 + (-40, -20, 0, 20, 40)` độ, dương là sang phải, hướng tia `(sin a, -cos a)`. Thắng ngay khi đủ. Nhấc tay thì xóa `hits` và `path`.
- **Thua**: chỉ khi hết giờ. Thiên thạch bay theo `u`, đến nơi đúng lúc hết giờ. `minMs`: 300.
- **Tai nạn**: thiên thạch nổ bụp thành bỏng ngô, phủ kín nhân vật, chỉ thò hai mắt đang nhai.
- **Ở 3 s**: cung dài khoảng 130 px, 0,5 s.
- **Bàn phím**: `left`, `up`, `right` mở một chiếc ô sẵn ở hướng -1, 0, 1. Đúng hướng thì thắng, sai thì bấm lại.
- **Giảm chuyển động**: thiên thạch vẫn đến gần (cần để biết giờ), bỏ vệt lấp lánh và rung.

### 3. `shark`: khoanh cá mập giả phao

- **Lệnh**: "Khoanh con cá mập!" / "Circle the shark!"
- **Cảnh**: bể bơi nhìn từ trên, 4 phao và 1 cá mập đeo phao giả vờ. Dấu hiệu: vây tam giác nhô lên, mắt liếc và hàm răng cười. Phao thật không có vây, không có mặt.
- **Biến thể**: 5 trong 6 ô có tâm `x` 200, 500, 800 và `y` 330, 700, mỗi tâm lệch `r(-40, 40)` theo hai trục; con nào là cá mập; kiểu sọc của phao.
- **Trạng thái**: `{ items: [{ x, y, shark, look }], path, pick }`, `look` 0-3. Bán kính vẽ 90.
- **Thắng**, xét khi nhấc tay: điểm cuối cách điểm đầu không quá 200; khép nét thành đa giác; đa giác (quy tắc nonzero, để khoanh hai vòng vẫn đúng) chứa tâm cá mập và không chứa tâm phao nào.
- **Dính ngay**: đa giác khép được mà chứa tâm một phao bất kỳ. Không chứa gì, hoặc chưa khép: vẽ lại. `minMs`: 400.
- **Tai nạn**: cá mập đeo kính râm, thong thả bơi đi với cây kem của nhân vật.
- **Ở 3 s**: tìm 0,6 s, vòng đường kính khoảng 90 px mất 0,8 s.
- **Bàn phím**: `pick` + `ok`; chọn nhầm phao là dính.
- **Giảm chuyển động**: không dập dềnh. Bình thường dập dềnh 15 đơn vị, chỉ là hình vẽ; phép xét luôn dùng tâm gốc.

### 4. `boat`: bịt lỗ thuyền

- **Lệnh**: "Bịt lỗ thuyền!" / "Plug the holes!"
- **Cảnh**: mặt cắt thuyền gỗ, 4 lỗ phun nước, nước trong thuyền dâng theo `u`.
- **Biến thể**: 4 trong 8 ô có tâm `x` 200, 400, 600, 800 và `y` 560, 740, lệch `r(-20, 20)`. Lỗ hiện ở `0`, `0`, `0.15L`, `0.3L`.
- **Trạng thái**: `{ holes: [{ x, y, from, plugged }], pick }`; `plugged` là `null` hoặc `t` lúc bịt.
- **Thắng**: bịt đủ 4 lỗ. Một `down` bịt lỗ đã hiện, chưa bịt, gần nhất, trong vòng 90 đơn vị.
- **Thua**: chỉ khi hết giờ; chạm hụt không sao. `minMs`: `0.25L`.
- **Tai nạn**: thuyền chìm hết 20 cm vì chỗ này nước chỉ đến mắt cá. Nhân vật ngồi bệt, cá vàng trên đầu.
- **Ở 3 s**: vùng chạm rộng khoảng 68 px; 4 lần chạm khoảng 1,5 s, lỗ cuối hiện ở 0,9 s.
- **Bàn phím**: `pick` + `ok`.
- **Giảm chuyển động**: tia nước là hình tĩnh; mực nước vẫn dâng đều.

### 5. `wire`: nối đúng dây

- **Lệnh**: "Nối đúng dây!" / "Connect the wire!"
- **Cảnh**: máy nướng bánh bên trái có đầu dây mang một ký hiệu, ba ổ cắm bên phải mang ba ký hiệu. Lát bánh trong máy nhổm dần lên theo `u`.
- **Biến thể**: 3 trong 4 ký hiệu (tròn, vuông, tam giác, sao; mỗi ký hiệu một màu), thứ tự của chúng ở các ổ `(820, 250)`, `(820, 500)`, `(820, 750)`; ký hiệu cần nối là một trong ba.
- **Trạng thái**: `{ want, sockets: [3 ký hiệu 0-3], wire, pick }`; `wire` là `null` hoặc `[x, y]` của đầu dây đang kéo; đầu dây nằm ở `(180, 500)`.
- **Thắng**: `down` trong vòng 130 quanh đầu dây, kéo, `up` trong vòng 120 quanh ổ có đúng ký hiệu.
- **Dính ngay**: `up` ở ổ sai ký hiệu. Thả chỗ khác: dây bật về, kéo lại. `minMs`: 300.
- **Tai nạn**: bánh bật lên như pháo, lộn vòng, đáp xuống đầu nhân vật thành cái mũ, kèm một cục bơ. Không có tia điện.
- **Ở 3 s**: kéo khoảng 245-265 px, 0,7 s.
- **Bàn phím**: `pick` trong 3 ổ + `ok`.
- **Giảm chuyển động**: máy không rung; bánh ở ngay vị trí cuối.

### 6. `window`: lau kính cho phi công

- **Lệnh**: "Lau kính máy bay!" / "Wipe the window!"
- **Cảnh**: buồng lái nhìn từ ngoài, kính `x` 150-850, `y` 250-750 dính mứt; phi công ló mắt qua chỗ đã sạch.
- **Biến thể**: lưới 7 cột x 5 hàng, tâm ô `(200 + 100 * cột, 300 + 100 * hàng)`; 25 trong 35 ô bị bẩn.
- **Trạng thái**: `{ dirty: [35 boolean], left, sponge }`; ô thứ `hàng * 7 + cột`; `left` là số ô còn phải lau, bắt đầu ở 20 (80% của 25); `sponge` là `null` hoặc `[x, y]`.
- **Thắng**: `left` về 0. Một ô sạch khi điểm nhấn hoặc đoạn kéo đi qua trong vòng 80 đơn vị quanh tâm ô.
- **Thua**: chỉ khi hết giờ. `minMs`: 500.
- **Tai nạn**: máy bay đáp êm qua dây phơi, mũi trùm một chiếc tất khổng lồ và quần đùi chấm bi.
- **Ở 3 s**: 2-3 đường quét ngang, tổng khoảng 700 px, trong 2,4 s; tốc độ ngón tay 300 px/s. Chuột phải giữ nút.
- **Bàn phím**: miếng lau nằm ở cột 1, 3, 5 và hàng 1, 3, mỗi mũi tên đi một nấc và lau khối 3 x 3 ô quanh nó. Phím đầu tiên lau luôn khối (1, 1) rồi mới đi. Năm lần bấm là phủ hết.
- **Giảm chuyển động**: mây ngoài kính đứng yên.

### 7. `bee`: giữ yên

- **Lệnh**: "Giữ mũi, đừng nhúc nhích!" / "Hold the nose still!"
- **Cảnh**: mặt nhân vật cỡ lớn, mũi tròn to; con ong đáp xuống lúc `0.35L`, đi dạo, bay đi lúc `0.8L`.
- **Biến thể**: mũi ở `(r(350, 650), r(400, 600))`, bán kính 110; ong đến từ trái hay phải.
- **Trạng thái**: `{ x, y, fromLeft, held, at }`; `held` là `null` hoặc `[x, y]` điểm đang giữ.
- **Thắng**: đang nhấn trên mũi từ trước `0.35L` và giữ đến `0.8L`. `at = 0.8L`, nên ai thắng cũng được đúng 110 điểm, không phụ thuộc khung hình.
- **Trước `0.35L`**: nhấn, nhấc, dời thoải mái; ra ngoài mũi thì `held = null`.
- **Dính ngay**: đến `0.35L` mà chưa giữ; sau đó nhấc tay, hoặc dời quá 70 đơn vị so với điểm giữ lúc ong đáp. `minMs`: `0.75L`.
- **Tai nạn**: nhân vật hắt xì, bay mất bộ ria giả; ong che ô nhìn đầy trách móc. Không ai bị đốt.
- **Ở 3 s**: có 1,05 s để đặt tay lên đích rộng khoảng 84 px, rồi giữ 1,35 s; dung sai rung tay 27 px.
- **Bàn phím**: giữ `ok`.
- **Giảm chuyển động**: ong đứng yên trên mũi, không vo ve quanh.

### 8. `pigeons`: đuổi bồ câu

- **Lệnh**: "Đuổi bồ câu!" / "Shoo the pigeons!"
- **Cảnh**: bánh mì giữa một đĩa dã ngoại rộng (bán kính khoảng 250), tâm `(500, 760)`; 4 con bồ câu lần lượt sà xuống.
- **Biến thể**: 4 trong 6 điểm xuất phát `(0, 200)`, `(0, 550)`, `(250, 0)`, `(750, 0)`, `(1000, 200)`, `(1000, 550)`, thứ tự ngẫu nhiên. Con thứ `i` (0-3) xuất hiện lúc `(0.05 + 0.15 * i) * L`, bay thẳng trong `0.4L` tới mép đĩa, cách tâm bánh 270 đơn vị (hơn 2 x 130, nên giữ hay chà tay trên bánh không đuổi được con nào).
- **Trạng thái**: `{ birds: [{ x0, y0, x1, y1, from, gone }], pick, at }`; `at` là `null` hoặc lúc con đầu tiên đến mép đĩa; `gone` là `null` hoặc `t` lúc bị đuổi; vị trí là nội suy thẳng giữa hai điểm theo `t`.
- **Thắng**: đuổi đủ 4. Chạm hoặc quẹt (điểm nhấn hay đoạn kéo) trong vòng 130 đơn vị quanh con đang bay là đuổi được; một đường quẹt đuổi được nhiều con.
- **Dính ngay**: một con đến được mép đĩa. `minMs`: `0.45L`.
- **Tai nạn**: bồ câu xách bánh bay đi, để lại một đồng xu và tờ hóa đơn.
- **Ở 3 s**: mỗi con thấy được 1,2 s, cách nhau 0,45 s, vùng chạm rộng khoảng 100 px. Đây là cái khó nhất ở mức sàn.
- **Bàn phím**: `ok` đuổi con ở `pick`; `pick` mặc định là con sớm nhất đang bay.
- **Giảm chuyển động**: chim không đập cánh, vẫn trượt tới (cần để chơi).

## Vẽ (`web/scenes.js`)

```js
SCENES[id](ctx, s, v)  // ctx đã đổi sang đơn vị khung; vẽ lại toàn bộ
// v: { t, limit, done, after, hero, still, keys }
drawHero(ctx, who, mood) // chân ở (0, 0), cao 200; mood: 'calm' | 'worried' | 'happy' | 'oops' | 'locked' (bóng đen của nhân vật chưa mở)
```

- `t` vẫn chạy tiếp sau khi có kết quả, và `after = t - at`; đứng `t` lại thì cảnh bị lùi.
- `after`: ms từ lúc có kết quả, 0 nếu chưa. Hoạt cảnh thoát hay tai nạn chạy trong 1200 ms đầu rồi giữ hình cuối. `still`: người chơi chọn giảm chuyển động, vẽ thẳng hình cuối. `keys`: đang dùng bàn phím.
- Không chữ trong canvas, để khỏi phải dịch. Lời kể tai nạn là chữ HTML bên dưới lệnh.
- Không nháy sáng toàn khung, không rung màn, không âm thanh.
- Màu trong khung giống nhau ở cả ba theme: `COLORS` cộng vài màu nền khai báo đầu file (trời, nước, đất, kim loại). Vật cần thao tác có viền đen từ 8 đơn vị, tương phản với nền ít nhất 3:1.

### Nhân vật mở khóa

Sáu nhân vật vẽ bằng vài đường cong, dùng chung mắt, miệng, tay chân. Mở theo điểm cao nhất trên máy, nên chỉ cần lưu một số (`localStorage['escape-best']`; không đọc ghi được thì giữ trong bộ nhớ). Điểm của mình ở `over` tính cho cả chơi một mình và chơi phòng.

| `who` | Từ điểm | vi / en | Hình |
|---|---|---|---|
| 0 | 0 | Bút Cụt / Stubby | mẩu bút chì ngắn, đầu tẩy hồng |
| 1 | 500 | Củ Cải / Radish | củ tròn đỏ trắng, chùm lá dựng |
| 2 | 1200 | Ấm Trà / Teapot | ấm lùn, nắp đội như mũ, vòi là mũi |
| 3 | 2500 | Mây Con / Puff | cụm mây, chân lơ lửng |
| 4 | 4500 | Tất Lẻ / Odd Sock | chiếc tất sọc, gót thò ra |
| 5 | 7000 | Đèn Ngủ / Night Light | chao đèn hình nấm, bụng sáng |

Trang đầu, khi chọn chế độ này, thay bốn ô trang trí bằng một canvas cho cả nhóm đứng cạnh nhau; ai chưa mở là bóng đen có viền. Nhân vật mở gần nhất đóng vai chính trong các cảnh. Không có màn chọn nhân vật.

## Màn hình

Hai màn mới: `eplay` và `eover`. Một màn duy nhất cho cả lượt, để khung không nhảy chỗ giữa các pha.

### Trang đầu

Thêm thẻ radio thứ ba `value="escape"`. `setMode` nhận mọi giá trị trong `MODES`, `modeField` gửi `mode` khi khác `puzzle`. Khi chọn `escape`: dòng kỷ lục và người bạn kế tiếp hiện trên nút.

| Bản | `#play` | `#invite` | `#solo` |
|---|---|---|---|
| có server | tìm người lạ | tạo phòng | hiện: chơi một mình |
| Pages, có `ONLINE` | sang `ONLINE/#play-escape` | sang `ONLINE/#invite-escape` | hiện: chơi một mình tại chỗ |
| Pages, không `ONLINE` | chơi một mình (chữ `soloEscape`) | ẩn | ẩn |

Bản Pages không `ONLINE` nay phải hiện khối chọn chế độ với `puzzle` và `escape`; chỉ ẩn thẻ `guess`. `#pitch` hiện khi đang chọn `puzzle`. Biểu thức đọc `location.hash` nhận thêm `-escape`. `#solo` của `puzzle` và `guess` giữ như cũ.

### `eplay`

Từ trên xuống: đầu màn (đồng hồ; lệnh là `h1`, dưới là một dòng nhỏ; nút rời), thanh giờ, khung vuông, danh sách người chơi (chơi một mình: một ô mạng và điểm), khung chat (không có khi chơi một mình).

| Lúc | Khung | Dòng nhỏ dưới lệnh |
|---|---|---|
| đọc lệnh | tấm che với lệnh cỡ lớn, đếm bằng thanh giờ | cách chơi `how.*`; máy có chuột thêm `keys.*` |
| đang chơi | cảnh | như trên |
| đã có kết quả | hoạt cảnh, dấu "✓" hoặc "✕" ở góc khung | `escSafe` hoặc `oops.*`; phòng chưa xong thì thêm `escWait` |
| `result` | giữ hình cuối | điểm nhận được theo server; thêm mạng thì `escLifeUp` |
| đọc lệnh, khi giờ vừa ngắn hơn lượt trước | tấm che có thêm dòng `escFaster` | như lúc đọc lệnh |
| đã bị loại | vẫn chơi ké cùng `seed`, không gửi kết quả | `escOut` |

- Mạng hiện bằng "♥♥♡" kèm chữ cho trình đọc màn hình. Mỗi ô người chơi: tên, mạng, điểm, trạng thái; đổi ngay khi có `escape.players`.
- Người bị loại chơi ké vì hình ảnh của người khác không được truyền đi, và như vậy không cần thêm màn xem. Kết quả của người còn sống thấy ở danh sách.
- Giờ: khi nhận lượt mới, ghi `base = performance.now() + (startsAt - net.now())`; sau đó `t = performance.now() - base`. Đồng hồ server chỉnh lại giữa lượt không làm nhảy hình. Nhận muộn thì bỏ tấm che, chơi ngay phần còn lại.
- Con trỏ: `setPointerCapture`, một con trỏ, `touch-action: none`, chặn chọn chữ và menu nhấn giữ; `pointercancel` coi là `up`. Tọa độ kẹp trong [-100, 1100]. Tay đang nhấn sẵn lúc `startsAt` thì tạo một `down` tại chỗ đó.
- Phím: mũi tên, `Space` và `Enter` là `ok`; bỏ qua khi đang ở ô nhập hoặc nút. `ok` bỏ sự kiện lặp, mũi tên thì không. Đầu mỗi lượt, người còn sống được đưa focus vào canvas; không giành focus của người bị loại đang gõ.
- `requestAnimationFrame` gửi `tick` rồi vẽ. Mỗi lượt đọc lệnh bằng `announce`; có kết quả thì đọc kết quả.

Trò này cần nhìn thấy cảnh. Người dùng trình đọc màn hình nghe được lệnh, kết quả, điểm và chat được, nhưng không chơi được các thử thách. Đây là giới hạn đã biết.

### `eover`

- Phòng: bảng `ranked`, người thắng, chặn người lạ, chat, bỏ phiếu chơi lại, tìm phòng mới, về trang đầu; hành vi như `gover`.
- Một mình: điểm, số lượt đã qua, kỷ lục (báo khi phá), nút "Chơi lại" bắt đầu ngay và "Về trang đầu".
- Cả hai: nhân vật vừa mở thì hiện hình và tên.

### Ba theme

Khung, đồng hồ, thanh giờ, nút, danh sách dùng biến màu có sẵn. Mỗi theme tối đa vài dòng cho tấm che: dùng đúng chất liệu của theme (rèm ở `a`, giấy dán ở `b`, tấm lật ở `c`) bằng CSS, không thêm ảnh.

### Nối vào phần web đang có

- `createChat` chuyển từ `guess.js` ra `app.js`, một bản duy nhất, đưa vào cả hai chế độ; `onMute` gọi `render` của chế độ đang chơi. `fitViewport` cũng ra `app.js` và bật khi một trong hai chế độ đang có trận. Đang gõ mà màn thấp thì ẩn khung chơi, giữ chat.
- `item` và `fill` (dòng người chơi, giữ focus) chuyển sang `chat.js` để dùng chung.
- `show()`: màn tên bắt đầu bằng `e` thuộc chế độ này. Vào màn của chế độ nào thì chỉ `reset` chế độ kia; `chat.reset()` chỉ khi rời hẳn trận hoặc đổi chế độ, không phải khi `eplay` sang `eover`.
- `chat.update` nhận trạng thái không có `turns`: không vẽ vạch ngăn lượt. Tiêu đề là `chatPlain`.
- `guess.said`, `guess.feed`, `rematch`, lỗi của khung chat: đưa cho chế độ đang có trận. `idle` và `welcome` xử lý `eover` như `gover`, `eplay` như `gwatch`.
- Đang chơi một mình: `welcome`, mất kết nối và `idle.replaced` không được cắt ngang. Ẩn dải báo mất kết nối, và hoãn thông báo "đang mở ở tab khác" đến khi về trang đầu.

## Chữ (`web/i18n.js`)

Dùng lại `playGuess`, `invite`, `searchingGuess`, `needTwo`, `lobbyCount`, `lobbyHost`, `person`, `youShort`, `points`, `seconds`, `leave`, `ranking`, `youWin`, `wins`, `tie`, `rematch`, `votes`, `voted`, `next`, `home`, `blockPlayer`, `hintChat`.

| Khóa | vi | en |
|---|---|---|
| `modeEscape` | Thoát nạn | Close Call |
| `modeEscapeWhy` | Thử thách vài giây, ba mạng, càng lúc càng nhanh. | Tiny challenges, three lives, faster and faster. |
| `soloEscape` | Chơi một mình | Play alone |
| `escBest` | Kỷ lục: {n} | Best: {n} |
| `escNext` | Còn {n} điểm nữa để gặp bạn mới. | {n} points to meet a new friend. |
| `escAll` | Bạn đã gặp đủ cả nhóm. | You have met the whole gang. |
| `escCast` | Nhóm bạn: đã gặp {n} trên {of} | The gang: {n} of {of} met |
| `escCanvas` | Khung thử thách | Challenge canvas |
| `escTurn` | Lượt {n} | Round {n} |
| `escFaster` | Nhanh hơn nào! | Faster now! |
| `escLives` | {n} trên {of} mạng | {n} of {of} lives |
| `escSafe` | Thoát rồi! | Safe! |
| `escGained` | +{n} điểm | +{n} pts |
| `escWait` | Chờ những người khác. | Waiting for the others. |
| `escLifeUp` | 10 lần liền! Thêm một mạng. | 10 in a row! One life back. |
| `escOut` | Bạn đã hết mạng. Chơi ké và trò chuyện nhé. | You are out. Play along and chat. |
| `escOver` | Hết mạng! | Out of lives! |
| `escScore` | {n} điểm, qua {turns} lượt | {n} pts, {turns} rounds |
| `escRecord` | Kỷ lục mới! | New best! |
| `escFriend` | Bạn mới: {who} | New friend: {who} |
| `escAgain` | Chơi lại | Play again |
| `chatPlain` | Trò chuyện | Chat |
| `estatus.playing` | đang chơi | playing |
| `estatus.safe` | ✓ thoát | ✓ safe |
| `estatus.hit` | ✕ dính | ✕ hit |
| `estatus.out` | hết mạng | out |
| `estatus.offline` | mất mạng (kết nối) | offline |
| `estatus.left` | đã rời | left |
| `cast.0` ... `cast.5` | tên ở bảng nhân vật | tên ở bảng nhân vật |

| Khóa | `cmd.*` vi / en | `how.*` vi / en | `keys.*` vi / en | `oops.*` vi / en |
|---|---|---|---|---|
| `bridge` | Vẽ cây cầu! / Draw a bridge! | Kéo một nét nối hai bờ. / Drag one line across the gap. | Phím → / → key | Gối êm thật. / Soft landing. |
| `umbrella` | Vẽ ô che thiên thạch! / Draw an umbrella! | Kéo một đường cong về phía thiên thạch. / Drag a curve facing the meteors. | Phím ←, ↑, → / ←, ↑ or → key | Hóa ra là bỏng ngô. / It was popcorn. |
| `shark` | Khoanh con cá mập! / Circle the shark! | Vẽ vòng quanh con có vây. / Draw a loop around the one with a fin. | Mũi tên, rồi Enter / Arrows, then Enter | Cây kem đi rồi. / There goes the ice cream. |
| `boat` | Bịt lỗ thuyền! / Plug the holes! | Chạm từng lỗ. / Tap every hole. | Mũi tên, rồi Enter / Arrows, then Enter | Nước đến tận mắt cá. / Ankle deep! |
| `wire` | Nối đúng dây! / Connect the wire! | Kéo dây tới ổ cùng hình. / Drag it to the matching shape. | Mũi tên, rồi Enter / Arrows, then Enter | Mũ bánh mì, hợp đấy. / Nice toast hat. |
| `window` | Lau kính máy bay! / Wipe the window! | Kéo qua lại để lau. / Drag back and forth. | Các mũi tên / Arrow keys | Đáp trúng dây phơi. / Laundry landing. |
| `bee` | Giữ mũi, đừng nhúc nhích! / Hold the nose still! | Nhấn vào mũi và giữ yên. / Press the nose and hold. | Giữ phím cách / Hold Space | Hắt xì! / Achoo! |
| `pigeons` | Đuổi bồ câu! / Shoo the pigeons! | Chạm hoặc quẹt vào chim. / Tap or swipe the birds. | Phím Enter / Enter key | Ít ra chúng trả tiền. / At least they paid. |

Ký hiệu trong bảng là khóa đầy đủ, ví dụ `cmd.bridge`. `mất mạng (kết nối)` ghi rõ vì "mạng" ở chế độ này còn là lượt sống.

## 30 màn khó (chơi một mình)

Nút "30 màn khó" ở trang đầu (chỉ khi chọn Thoát nạn) mở màn chọn màn. Bảng màn cố định ở `shared/levels.js`; chạy trong trình duyệt, không cần server, không đổi luật phòng.

- Mỗi màn là một chuỗi 3-8 thử thách với `seed`, `limit` và `hard` định sẵn. Hỏng thì đi tiếp bước sau, không chơi lại; quá `spare` lần thì thua màn. Hết chuỗi là qua màn. Không dùng mạng, `turnAt` hay `limitAt`.
- Càng lên cao: `hard` từ 1 đến 3, `limit` từ 5400 xuống 3000 ms, `spare` từ 2 xuống 0.
- Màn n mở khi đã qua màn n-1. `localStorage['escape-levels']` lưu số màn cao nhất đã qua. Không ghi vào `escape-best`.
- `begin(challenge, seed, limit, hard)`: không truyền `hard` thì như luật ở trên. Truyền `hard` 1-3 thì dùng bản khó của từng thử thách (phần `HARD` trong `shared/escape.js`): đích nhỏ hoặc nhiều hơn, một số thử thách đổi luật, và có câu cách chơi riêng `lvHow.*`.
- Ô che (`umbrella`): được vẽ hay bấm sai hướng 1, 1, 0 lần ở `hard` 1, 2, 3, quá số đó là thua bước. Nét quét lệch quá 65 độ so với hướng thiên thạch cũng tính là sai.
- Bồ câu (`pigeons`): bằng con trỏ chỉ cú chạm mới đuổi được chim, quẹt không tính; bàn phím vẫn dùng mũi tên và `ok`.
- Khi chơi theo màn, phím mũi tên tự lặp do giữ phím bị bỏ qua.

## Chia việc

Bắt đầu sau khi phần khung chat đang làm đã vào nhánh chính.

| Người A: luật và server | Người B: web |
|---|---|
| `shared/config.js`, `shared/escape.js` (mới), `shared/protocol.js` | `web/escape.js` (mới): màn, vòng chơi một mình, thao tác |
| `server/escape.js` (mới), `server/hub.js` (bảng chế độ → hàm tạo phòng) | `web/scenes.js` (mới): 8 cảnh, 6 nhân vật |
| `scripts/load.js` nếu client giả cần biết message mới | `web/app.js`, `web/guess.js`, `web/chat.js`, `web/index.html`, `web/i18n.js` |
| `test/escape.test.js`, `test/escape-server.test.js` (mới), `test/shared.test.js` | `web/base.css`, `web/themes/*.css` |
| `README.md` | `test/i18n.test.js`, `test/pages.test.js` |

- Phần dùng chung của khung chat ở server: `keep` (giữ `FEED_KEEP` mục cuối) ở `chat.js`, `block` ở `party.js`.
- `matchmaker.js`, `limits.js`, `pages/net.js`, `scripts/build-pages.js`: không cần sửa. Bản dựng Pages đã chép cả `web/` và `shared/`.
- A đẩy `shared/` trước, vì B cần để chạy bản một mình. Trong lúc chờ, B vẽ cảnh từ các bảng "Trạng thái" ở trên. Tên trường ở đó và chữ ký ở "Luật thuần" là hợp đồng: muốn đổi thì sửa tài liệu này trước.

## Kiểm thử

`test/escape.test.js`:

- `limitAt` đúng bảng, gồm lượt 4, 5, 28, 29, 200. Mỗi túi đủ 8, mép túi không lặp, cùng `seed` cùng chuỗi, với 1000 `seed`.
- `settle`: điểm ở `ms` 0 và `limit`; mạng về 0 đặt `out`; lần thắng 10 và 20 thêm mạng, không quá 3; thua xóa chuỗi. `ranked`: trụ lâu hơn, hơn điểm, đồng hạng, tất cả bị loại cùng lượt.
- Mỗi thử thách, với 200 `seed`, ở 6000 và 3000 ms: một lời giải viết sẵn bằng con trỏ thắng trong 80% giờ (riêng `bee` đúng `0.8L`), và một lời giải bằng phím thắng; không làm gì thì thua; mọi đích nằm trong khung và không chồng nhau; kết quả giống nhau khi `tick` cách 8 ms và 33 ms; `at >= minMs` khi thắng; `setup` là JSON thuần.
- Trường hợp riêng: cầu vẽ từ phải sang; nét dở không cộng vào nét sau; khoanh hai vòng; khoanh cả bể thì dính; thả sai ổ; ong khi dời 70 và 71 đơn vị; chim đến nơi cùng lúc bị chạm thì dính.

`test/escape-server.test.js`, đồng hồ tăng tốc như `guess-server.test.js`:

- Trọn trận 2, 3 và 4 người; phòng riêng, người lạ, chơi lại. Mọi message qua `isServerMessage`; không message nào chứa `seed` của lượt sau.
- Kết quả đến hai lần, sai lượt, quá sớm, quá muộn, `ms` khai quá nhỏ, từ người đã bị loại.
- Mất kết nối cả trận, nối lại trước và sau khi có kết quả, rời trong `play` và `result`, bị loại cùng lượt, còn một người, đủ 60 lượt.
- Hàng đợi `escape` không ghép với hai chế độ kia; chat ở cả ba pha, qua lúc đổi lượt, `guess.feed` khi nối lại, `not_allowed`, chặn. `escape.result` gửi vào phòng chế độ khác không làm hỏng phòng.

Web: `i18n.test.js` thêm hai file mới vào các danh sách quét và kiểm tra đủ `cmd`, `how`, `keys`, `oops`, `estatus`, `cast`; `pages.test.js` kiểm tra bản dựng có `escape.js`, `scenes.js`, `shared/escape.js`.

### Nghiệm thu

1. Pages không có server: chơi một mình từ lượt 1 đến hết mạng, tải lại vẫn còn kỷ lục.
2. Khung 390 x 844 và 360 x 640: không cuộn, không phải phóng to; thắng được từng thử thách ở 3 s bằng cảm ứng. Máy tính: thắng được bằng chuột, rồi chỉ bằng bàn phím.
3. Hai máy thật trong một phòng, một máy trễ 300 ms: cùng cảnh, cùng thứ tự, không mất mạng oan.
4. Tắt mạng một máy giữa lượt rồi bật lại: vào đúng lượt; tắt hẳn: trận vẫn kết thúc.
5. Người bị loại gõ chat được trên điện thoại, người còn sống không bị bàn phím che.
6. Ba theme, hai ngôn ngữ, giảm chuyển động: đọc được, không tràn chữ. Hai chế độ cũ vẫn chạy như trước, gồm lịch sử chat của Vẽ & đoán.
7. Người chưa biết trò này đọc lệnh và chơi được mà không cần giải thích. Ít nhất 3 người thử; ghi tỉ lệ thắng từng thử thách ở 6 s và 3 s để chỉnh số.

## Chưa làm ở bản đầu

- Truyền hình của người đang chơi cho người xem; server chạy lại thao tác; bảng xếp hạng chung.
- Âm thanh, rung, nghiêng máy, chọn nhân vật, nhân vật hiện cho người khác thấy.
- Độ khó thay đổi ngoài giờ; thử thách riêng theo theme; phòng trên 4 người; điểm thưởng ngẫu nhiên.
