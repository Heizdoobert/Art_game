# Kế hoạch kỹ thuật: game vẽ ghép mảnh

Trạng thái: **chờ duyệt**, chưa có code. Ngày 2026-12-22.
Đầu vào: [spec-mechanics.md](file:///mnt/second_drive/art_game_draw/docs/spec-mechanics.md). Chỉ dùng lại ý tưởng cơ chế; tên, đề bài, bảng màu, chữ và code đều làm mới.

## 0. Tóm tắt

2–4 người nhận cùng một đề, mỗi người vẽ một mảnh trong 40 giây mà không thấy mảnh của người khác, sau đó các mảnh được ghép lại. Bản đầu là web app chạy trên máy local: một tiến trình Node, một file SQLite, một dependency (`ws`).

**Đã chốt:** ghép ngẫu nhiên theo số người đang chờ; phòng 2–4 người; vẽ 40 giây; không có ai thì ghép với nửa tranh đã lưu và nói rõ cho người chơi.

**Giả định, duyệt plan là đồng ý:**

| # | Giả định |
|---|---|
| A1 | 40 giây cho mọi cỡ phòng. Không thấy lý do để khác đi; chơi thử rồi mới chỉnh |
| A2 | 2 người: trái/phải. 3 người: trên/giữa/dưới. 4 người: lưới 2x2 |
| A3 | Nửa đã lưu chỉ dùng cho người chơi lẻ, trong tranh 2 mảnh |
| A4 | Tẩy là nét màu giấy, không có công cụ đổ màu. Nhờ vậy tranh hoàn toàn là vector |
| A5 | Tranh ở trạng thái unlisted: ai có link thì xem được, không có trang liệt kê |

**Ngoài phạm vi:** voice, chat chữ, bảng xếp hạng, tài khoản, đa ngôn ngữ, quảng cáo, deploy.

## 1. Ghép phòng

### Luật

Server chạy `planRooms(waiting, now, isBlocked)` mỗi 500 ms. Gọi `n` là số người đang chờ, `age` là thời gian chờ của người lâu nhất.

| n | Khi nào bắt đầu |
|---|---|
| ≥ 4 | Ngay |
| 3 | `age` ≥ 5 giây |
| 2 | `age` ≥ 8 giây |
| 1 | Sau 12 giây thì ghép với nửa đã lưu |

**Chia phòng:** số phòng = `ceil(n / 4)`, chia người đều nhất có thể. Với n ≥ 2, cách này không bao giờ tạo phòng 1 người (khi không có cặp chặn nhau). Người chờ lâu được xếp trước.

Đây là các số khởi điểm, để trong `shared/config.js` và chỉnh sau khi chơi thử.

### Ví dụ

| Đang chờ | Kết quả |
|---|---|
| 1 | A vào lúc 0s. Có người đến trước 12s thì ghép người thật, không thì dùng nửa đã lưu |
| 2 | A lúc 0s, B lúc 3s: phòng 2 ở giây 8. Nếu B đến ở giây 10 thì bắt đầu ngay |
| 3 | A 0s, B 3s, C 4s: phòng 3 ở giây 5. Nếu C đến ở giây 6 thì bắt đầu ngay |
| 4 | Phòng 4 ngay |
| 5 | 3 + 2, không phải 4 + 1 |
| 7 | 4 + 3 |

Trường hợp 5 và 7 chỉ xảy ra khi nhiều người vào trong cùng một nhịp 500 ms. Nếu người thứ 5 đến sau khi phòng 4 đã chạy thì họ chờ như n = 1; ta không giữ 4 người lại để đợi.

### Cặp chặn nhau

1. Xếp từng phòng từ người chờ lâu nhất, chỉ thêm người không chặn và không bị chặn bởi ai trong phòng.
2. Người còn dư: thử đưa vào phòng còn chỗ; nếu không được, lấy một người hợp từ phòng ≥ 3 để ghép cặp với họ.
3. Vẫn dư thì chờ tiếp, đủ 12 giây thì dùng nửa đã lưu. Hai người duy nhất đang chờ mà chặn nhau thì mỗi người nhận một nửa đã lưu; không ai được báo là bị chặn.

### Hủy hoặc mất kết nối khi phòng đang hình thành

- **Đang chờ:** hủy hoặc mất socket thì ra khỏi hàng đợi. Client nối lại sẽ tự xin vào lại, tính giờ lại từ đầu.
- **Đếm ngược 3 giây:** màn hình chỉ báo "đã tìm thấy N người", chưa hiện đề và mảnh. Hết đếm ngược, server mới chốt danh sách người còn kết nối, rồi chọn layout và đề.
- Khi chốt còn ≥ 2 người thì chơi với số đó. Còn 1 thì người đó về hàng đợi và **giữ nguyên thời gian đã chờ**.
- Mỗi người chơi chỉ có một socket hoạt động; tab mới thay tab cũ, nên không thể tự ghép với chính mình.

## 2. Nửa tranh đã lưu

- **Nguồn đầu tiên:** 12 nửa mẫu (6 đề, mỗi đề đủ trái và phải) do ta tự làm, lưu trong `data/seed-halves.json`, ghi nhãn "hình mẫu của game". Sau đó kho lớn dần từ người chơi đồng ý.
- **Khi nào được lưu:** vòng 2 mảnh đã tới reveal, nửa đó có ≥ 3 nét và ≥ 60 điểm, và tác giả bấm đồng ý **cho đúng bức đó**. Mặc định là không lưu.
- **Câu hỏi đồng ý (ý chính):** "Cho người chơi một mình ghép với nửa này? Nửa tranh sẽ hiện ẩn danh; bạn gỡ được bất cứ lúc nào từ trình duyệt này."
- **Ghép:** mỗi nửa gắn với `prompt_id` và `side`. Người chơi lẻ nhận đúng đề đó và vẽ bên còn lại. Bỏ qua nửa của chính mình, của người có quan hệ chặn, và nửa đã gặp; ưu tiên nửa ít được dùng nhất. Hết nửa mới thì cho lặp lại.
- **Báo cho người chơi:** màn hình chờ nói trước mốc 12 giây; khi vẽ và khi reveal đều có nhãn "ghép với nửa tranh đã lưu", không hiện như người thật đang online.
- **Kho trống:** nói rõ là chưa có nửa nào và tiếp tục chờ người thật.
- **Báo cáo:** một báo cáo là ẩn ngay khỏi kho. Người vận hành xem lại bằng `node scripts/moderate.js` để khôi phục hoặc xóa.

## 3. Vòng chơi và giao thức

### State machine

```
idle -> queued -> starting(3s) -> drawing(40s) -> closing(tối đa 1.5s) -> reveal -> closed
idle -> lobby (phòng riêng) -> starting              reveal -> starting (rematch)
```

Server giữ đồng hồ và gửi `startsAt`, `endsAt` theo epoch ms. Client đo lệch giờ bằng 3 lần `ping`, lấy mẫu có RTT nhỏ nhất.

- **Xong sớm:** `done` bật/tắt được. Mọi người đang kết nối đều `done` thì reveal ngay.
- **Nét đến muộn:** nhận đến `endsAt + 1.5s`. Sau đó, hoặc nếu sai `round`, thì bỏ. Client khóa canvas ở giây 40 rồi gửi `draw.final`; đủ `draw.final` thì không cần đợi hết 1.5 giây.

### Có người rời giữa vòng

Layout **không đổi** sau khi bắt đầu.

| Phòng | Xử lý |
|---|---|
| 2 | Người còn lại được báo, vẽ tiếp đến hết. Mảnh kia giữ phần đã vẽ, có nhãn "đã rời" |
| 3, 4 | Như trên. Kể cả khi chỉ còn 1 người, vòng vẫn chạy đến reveal |
| Tất cả chủ động rời | Hủy vòng, không lưu |

Mất kết nối khác với chủ động rời: chỗ được giữ đến hết vòng. Khi xét `done`, người mất kết nối được đợi tối đa 10 giây.

### Nối lại

Server nhận ra người chơi qua cookie và gửi lại toàn bộ trạng thái. Nếu trang chưa tải lại, client gửi bản trong bộ nhớ bằng `draw.sync`; nếu đã tải lại, client lấy bản của server. Reveal giữ trong RAM 5 phút, sau đó vẫn xem được qua link.

### Rematch và phòng riêng

- Phiếu đầu tiên mở cửa sổ 15 giây. Bắt đầu khi mọi người còn ở phòng đều đồng ý, hoặc hết 15 giây mà có ≥ 2 phiếu. Layout theo số người đồng ý; đề mới, đổi vị trí mảnh. Người không bỏ phiếu về trang đầu, tranh vẫn còn link.
- Chỉ còn 1 phiếu thì báo không đủ người và mời tìm phòng mới. Vòng với nửa đã lưu không có rematch, chỉ có "tiếp".
- Phòng riêng `/r/CODE`: mã ngẫu nhiên 8 ký tự, sống 15 phút nếu chưa bắt đầu. Chủ phòng bấm bắt đầu khi có ≥ 2 người; đủ 4 thì tự chạy. Chủ rời thì người kế tiếp làm chủ. Phòng đầy, hết hạn, đang chơi hoặc có quan hệ chặn đều trả về **cùng một lỗi**.

### Message (JSON qua `/ws`, trường `t` là loại)

| Client gửi | Server gửi |
|---|---|
| `hello {v}`, `ping {id}` | `welcome {now, state}`, `pong {id, now}` |
| `queue.join`, `queue.leave` | `searching {since, savedAt}`, `matched {count, startsAt}` |
| `room.create`, `room.join {code}`, `room.start`, `room.leave` | `lobby {code, count, isHost, expiresAt}` |
| `draw.set {round, i, op}`: ghi đè op thứ `i` | `round {round, layout, seat, prompt, startsAt, endsAt, partner, ops?}` |
| `draw.trim {round, n}`: undo | `peers {seats: [{seat, status}]}` |
| `draw.sync {round, ops}`, `draw.final {round}` | `reveal {round, layout, prompt, pieces: [{seat, kind, ops}]}` |
| `done {round, value}`, `rematch {round}` | `rematch {votes, of, deadline}`, `idle {reason}`, `error {code}` |

`peers` chỉ có `drawing/done/offline/left`. **Không message nào chứa nét của người khác trước `reveal`**, nên việc giấu mảnh nằm ở giao thức chứ không ở giao diện.

HTTP: `GET /api/pictures/:id`, `DELETE /api/pictures/:id`, `POST /api/pictures/:id/report|block`, `POST` và `DELETE /api/pictures/:id/saved-half`. `:id` chính là `round`, 128 bit ngẫu nhiên.

## 4. Dữ liệu nét vẽ và hiển thị

```js
{ c: 3, w: 1, p: [x0, y0, x1, y1, ...] }  // c: màu (0 = giấy, tức tẩy), w: cỡ cọ 0..3
{ clear: 1 }                             // xóa hết cũng là một op, nên undo được
```

| Layout | Bảng (đơn vị) | Mỗi mảnh |
|---|---|---|
| 2 | 2880 x 2160 | 1440 x 2160 |
| 3 | 2160 x 2880 | 2160 x 960 |
| 4 | 2400 x 2400 | 1200 x 1200 |

- Tọa độ là số nguyên theo góc trên trái của mảnh, cho phép tràn 200 đơn vị ra ngoài rồi bị cắt ở mép. Cỡ cọ: 14, 28, 52, 96 đơn vị.
- **Giới hạn mỗi mảnh:** 300 op, 1000 điểm mỗi nét, 6000 điểm tổng. Client lấy tối đa 125 điểm/giây, nên vẽ liên tục 40 giây là 5000 điểm. Nét quá 1000 điểm được client tự tách.
- Op đang vẽ được gửi mỗi 250 ms và khi nhấc bút, nên nét dài không bị mất. Op sai định dạng thì từ chối op đó, không hủy cả mảnh.
- **Một hàm `drawPiece(ctx, ops, rect)` trong `shared/render.js`** dùng cho canvas khi vẽ, reveal, trang link và PNG. Khung luôn giữ đúng tỉ lệ, phần thừa của màn hình để trống.
- PNG do trình duyệt vẽ lại từ nét của server, 1 đơn vị = 1 px. Server không nhận ảnh từ client. Hình học giống nhau trên mọi máy; khử răng cưa có thể lệch vài pixel giữa các trình duyệt.
- `c` và `w` là id cố định: có thể chỉnh màu trước khi có tranh thật, sau đó chỉ được thêm.

**Hạn chế:** gửi link vào ứng dụng chat sẽ chưa có ảnh xem trước, vì việc đó cần server vẽ PNG. Làm khi chuẩn bị đưa lên mạng.

## 5. Stack

| Phần | Chọn | Lý do |
|---|---|---|
| Server | Node 24, `node:http` | Chỉ có vài route, không cần framework |
| Realtime | `ws` 8.23.4, **dependency duy nhất** | Node có sẵn WebSocket client nhưng không có server; tự viết giao thức là rủi ro không đáng |
| Lưu trữ | `node:sqlite` | Có sẵn, không cần cờ. Ở v24.19 là release candidate (stability 1.2), nên mọi SQL gom vào `server/store.js` để dễ đổi |
| Client | HTML, CSS, ES modules, Canvas 2D | Không build step; server và client dùng chung `shared/` |
| Test | `node --test` | Ổn định, có sẵn. WebSocket client có sẵn dùng để giả lập người chơi |

Ổ đĩa dự án là `fuseblk`, nên SQLite dùng journal mặc định thay vì WAL; một tiến trình không cần WAL.

**Khi cần hơn một tiến trình:** hàng đợi, phòng, rate limit và socket đang nằm trong RAM. Phải chuyển hàng đợi và rate limit sang kho chung (ví dụ Redis), định tuyến mọi người cùng phòng về một tiến trình, và đổi SQLite sang Postgres. Ở bản đầu, restart server làm mất vòng đang chơi; tranh đã reveal vẫn còn.

## 6. Lưu trữ, danh tính, an toàn

**Bảng:** `players(id, token_hash, last_seen)`, `pictures(id, layout, prompt_id, created_at, status)`, `pieces(picture_id, seat, player_id, kind, ops)`, `saved_halves(id, source_picture_id, player_id, prompt_id, side, ops, status, uses)`, `seen_halves`, `blocks(player_id, blocked_id)`, `reports(picture_id, seat, reporter_id, reason, created_at)`.

- **Danh tính:** server cấp token 256 bit trong cookie `HttpOnly; SameSite=Lax` (thêm `Secure` khi chạy HTTPS); DB chỉ lưu hash. Mất cookie là thành người mới.
- **Không lộ id:** người khác chỉ thấy `seat` 0–3 của vòng đó. Chặn và báo cáo gửi `{picture, seat}`, server tự tra ra người. Có test quét mọi message và response để bảo đảm.
- **Chặn:** chỉ người trong tranh mới chặn được, áp dụng hai chiều. **Báo cáo:** ai có link cũng gửi được, theo lý do chọn sẵn; tranh và nửa đã lưu từ nó bị ẩn ngay chờ xem lại.
- **Gỡ tranh:** bất kỳ người chơi nào trong tranh cũng gỡ được link, áp dụng cho cả bức. Mỗi người tự rút nửa đã lưu của mình.

| Dữ liệu | Giữ bao lâu |
|---|---|
| Tranh và link | Đến khi bị gỡ |
| Nửa đã lưu | Đến khi tác giả rút hoặc bị xóa do báo cáo |
| Báo cáo | 90 ngày |
| Người chơi không quay lại | Xóa sau 180 ngày cùng danh sách chặn; tranh còn nhưng không gắn với ai |
| IP | Chỉ trong RAM cho rate limit, không ghi DB hay log |

**Giới hạn:** message ≤ 96 KB; 20 message/giây (burst 40) và 128 KB/giây (burst 256 KB) mỗi socket; 20 socket mỗi IP; 10 lần nhập mã phòng/phút; 5 báo cáo/giờ. Kiểm tra `Origin` cho WebSocket và mọi POST/DELETE. Trang có CSP; chữ luôn chèn bằng `textContent`.

**Phải làm trước khi mở công khai:** HTTPS, duyệt nửa tranh trước khi đưa vào kho, ảnh xem trước cho link, chính sách riêng tư, và xem xét pháp lý về ý tưởng.

## 7. Công việc

Mỗi task do một sub-agent làm, chỉ sửa file trong cột của mình. Hai task cùng đợt chạy song song và không chung file. Kết thúc mỗi đợt chạy `npm test` toàn bộ.

| Đợt | Task | File | Phụ thuộc |
|---|---|---|---|
| 1 | **T1** Khung và hợp đồng chung | `package.json`, `.gitignore`, `shared/{config,layouts,palette,ops,protocol}.js`, `test/shared.test.js` | – |
| 2 | **T2** Ghép phòng | `server/matchmaker.js`, `test/matchmaker.test.js` | T1 |
| 2 | **T3** Lưu trữ | `server/store.js`, `test/store.test.js` | T1 |
| 3 | **T4** Vòng chơi | `server/room.js`, `test/room.test.js` | T1 |
| 3 | **T5** Canvas và render | `shared/render.js`, `web/draw.js`, `web/dev-draw.html`, `test/render.test.js` | T1 |
| 4 | **T6** Server | `server/{index,http,hub,limits}.js`, `test/server.test.js` | T2, T3, T4 |
| 4 | **T7** Đề bài và nửa mẫu | `data/{prompts,seed-halves}.json`, `test/data.test.js` | T5 |
| 5 | **T8** Giao diện chưa trang trí | `web/{index.html,app.js,net.js,reveal.js,picture.js,base.css}`, `web/theme.css` rỗng | T5, T6 |
| 5 | **T9** Giả lập nhiều client | `test/sim.test.js`, `scripts/load.js` | T6, T7 |
| 6 | **T10** Kiểm duyệt | `scripts/moderate.js`, `test/moderate.test.js` | T3, T6 |
| 6 | **T11** Trang trí | `web/theme.css`, `web/assets/`, giá trị màu trong `shared/palette.js` | T8 và **thiết kế đã chọn** |
| 7 | **T12** Kiểm tra cuối | `README.md`, `test/privacy.test.js`; lỗi giao lại cho task sở hữu file | Tất cả |

T8 tạo sẵn `web/theme.css` rỗng và nạp nó, nên T11 không phải sửa HTML. T1 chốt định dạng của hai file trong `data/`; T6 test bằng dữ liệu mẫu riêng nên không phải đợi T7. Nếu thiết kế chưa chọn xong, T11 dời lại, các task khác vẫn chạy. Sau đợt 5 có **bản chơi được đầu tiên** để bạn thử.

### Tiêu chí hoàn thành

Lệnh kiểm tra là `node --test test/<tên>.test.js` với file test của task, trừ khi ghi khác.

- **T1:** kiểm tra được mọi message, op và định dạng file `data/`; từ chối op vượt từng giới hạn ở mục 4, nhận đúng ở biên. Các mảnh của mỗi layout phủ kín bảng, không chồng nhau. `ws` khóa đúng phiên bản.
- **T2:** hàm thuần, thời gian truyền vào. Test đủ các dòng ở bảng ví dụ và các mốc 5/8/12 giây; n từ 2 đến 40 không có phòng 1 hay quá 4 người; các trường hợp chặn, gồm bước lấy người từ phòng ≥ 3.
- **T3:** tạo được DB mới và mở lại DB cũ; chọn nửa đúng luật ở mục 2; gỡ tranh, rút nửa và chặn hoạt động; DB không chứa token gốc; `cleanup(now)` dọn đúng mốc 90 và 180 ngày.
- **T4:** thời gian giả. Test rời ở phòng 2/3/4, nét muộn trong và sau 1.5 giây, nối lại, `done` bật rồi tắt, rematch 4 còn 3 còn 1, và người chốt danh sách khi hết đếm ngược.
- **T5:** test chuỗi lệnh canvas bằng context giả. Mở `dev-draw.html`: 4 cỡ cọ, tẩy, undo, clear rồi undo, chuột và cảm ứng; đổi cỡ cửa sổ không méo hình.
- **T6:** `npm start` chạy ở `localhost:3000`, nạp nửa mẫu một lần, gọi `cleanup` khi khởi động và mỗi ngày; sai `Origin`, message quá lớn hoặc quá nhanh đều bị chặn mà server không sập; hủy tìm phòng hoạt động.
- **T7:** ≥ 60 đề tự viết, mỗi đề ghi layout phù hợp, ít nhất 25 đề cho mỗi layout; 12 nửa mẫu hợp lệ theo `shared/ops.js` và đủ cặp trái/phải.
- **T8:** chơi trọn vòng bằng 2 trình duyệt; tìm phòng có nút hủy; tải lại trang giữa vòng không mất tranh; tải PNG, mở link, báo cáo, chặn và đồng ý lưu nửa đều dùng được; điều khiển được bằng bàn phím và có nhãn cho trình đọc màn hình.
- **T9:** server thật, thời lượng rút ngắn, client WebSocket thật. Phòng 2, 3, 4; 5 và 7 người vào cùng lúc; người lẻ nhận nửa đã lưu; rời, rớt mạng và nối lại; rematch; **không ai nhận nét người khác trước reveal**. `node scripts/load.js 200`: 200 client chơi xong, không lỗi, in ra độ trễ.
- **T10:** liệt kê, khôi phục, xóa mục bị báo cáo.
- **T11:** khớp thiết kế đã chọn ở khổ điện thoại và máy tính; độ tương phản đạt WCAG AA; `npm test` vẫn qua.
- **T12:** `npm test` qua; test quét không thấy id hay token; review bảo mật không còn lỗi nghiêm trọng; README đủ để chạy từ đầu.

**Thử trên một máy:** hai tab cùng trình duyệt là cùng một người chơi. Muốn đủ 4 người, dùng Chrome, Chrome ẩn danh, Firefox và Firefox ẩn danh, hoặc điện thoại cùng mạng LAN.

## 8. Cần bạn quyết định

1. **Ngôn ngữ của giao diện và đề bài.** Bản đầu chỉ có một ngôn ngữ. Đề xuất: tiếng Việt. Cần trước T7.
2. **Lưu nửa tranh chỉ khi tác giả bấm đồng ý từng bức.** Đề xuất: có. Đổi lại, kho lớn chậm và thời gian đầu người chơi lẻ sẽ gặp lại 12 hình mẫu.
3. **Ai trong tranh cũng gỡ được cả bức.** Đề xuất: có, ưu tiên riêng tư; nghĩa là link "vĩnh viễn" có thể mất do người cùng vẽ gỡ.
