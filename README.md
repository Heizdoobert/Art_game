# Guess What

**English:** Guess What is a web drawing party game for 2–4 people. Everyone draws one piece of the same picture in 40 seconds without seeing the others, then the pieces are joined. It needs a Node 24 server (one dependency, `ws`; SQLite via `node:sqlite`), so online play needs a server. A second mode, draw & guess (2–4 strangers or 2–8 friends), has one player draw while the others guess the word. A third mode, Close Call (2–4 players, or solo in the browser without a server), is a chain of challenges a few seconds long where a failure costs one of three lives. A single-player build runs on GitHub Pages. Close Call also has a solo campaign of 30 hard levels, and there are three local games (Courtyard, tic-tac-toe, caro) that run entirely in the browser.

## Trò chơi

Có ba chế độ, mỗi chế độ ghép người riêng.

**Ghép tranh**

- 2–4 người nhận cùng một đề. Mỗi người vẽ một mảnh trong 40 giây, không thấy mảnh của người khác. Hết giờ, hoặc khi mọi người bấm xong, các mảnh được ghép lại.
- Chơi với người lạ, hoặc tạo phòng riêng và gửi mã hay link cho bạn bè.
- Người chơi lẻ, chờ 12 giây không có ai, được ghép với một nửa tranh đã lưu. Nửa đó luôn có nhãn: của người chơi trước (chỉ khi tác giả đồng ý), hoặc hình mẫu của game.

**Vẽ & đoán**

- 2–4 người lạ, hoặc phòng riêng 2–8 người. Bắt đầu với 2–3 người thì mỗi người vẽ hai lượt, từ 4 người thì một lượt; những người khác thấy nét ngay và gõ câu đoán.
- Người vẽ có 10 giây chọn 1 trong 3 từ, rồi 60 giây để vẽ. Đoán bằng tiếng Việt hoặc tiếng Anh đều được, gõ thiếu dấu cũng được, gõ sai dấu thì chỉ tính là gần đúng.
- Cứ 10 giây có thêm một gợi ý: chủ đề, rồi dần dần một số chữ cái, không bao giờ quá nửa.
- Phòng riêng: đặt được biệt danh, và liên kết vẫn vào được khi trận đang diễn ra.
- Đoán đúng được 50–100 điểm, càng sớm càng nhiều. Người vẽ được tối đa 100 điểm, theo tỉ lệ người đoán đúng.
- Đoán và trò chuyện chung một khung chat, mở suốt trận, kèm 4 cảm xúc nhanh. Câu đoán sai hiện cho cả phòng, ở phòng riêng lẫn phòng người lạ. Chữ của câu đúng, gần đúng hoặc có chứa đáp án không bao giờ đến người chưa đoán ra.
- Trong lúc vẽ, người vẽ và người đã đoán đúng nói chuyện riêng với nhau; người chưa đoán ra chỉ thấy khi hết lượt.
- Câu có liên kết, email hoặc dãy từ 8 chữ số trở lên bị từ chối.
- Chặn được người cùng trận: hai bên không bị ghép với nhau nữa. Một mình thì chờ tiếp, chế độ này không có tranh lưu sẵn.

**Thoát nạn**

- Một chuỗi thử thách vài giây, mỗi thử thách một câu lệnh. Làm sai hoặc hết giờ thì gặp một tai nạn buồn cười vô hại và mất 1 trong 3 mạng; hết mạng thì bị loại.
- 2–4 người lạ, hoặc phòng riêng 2–4 người: cả phòng chơi cùng một thử thách, cùng lúc. Trận hết khi còn tối đa 1 người chưa bị loại, hoặc sau 60 lượt. Ai trụ lâu hơn đứng trên, trụ bằng nhau thì hơn điểm đứng trên. Cả phòng chung khung chat và cảm xúc nhanh, phòng riêng đặt được biệt danh.
- Chơi một mình thì chơi không dừng đến khi hết mạng, hoặc qua 50 màn khó dần, mỗi màn tối đa 3 sao, lưu trên máy. Cả hai chạy luôn trong trình duyệt, không cần server.
- Có 16 thử thách; gặp đủ cả 16 rồi mới lặp lại (riêng 50 màn có thứ tự định sẵn). Xem docs/escape-levels.md để biết chi tiết.
- Cứ 4 lượt, giờ ngắn đi 10%: từ 6 giây xuống không dưới 3 giây. Thắng được 100–150 điểm, càng nhanh càng nhiều; thắng liền 10 lần được thêm 1 mạng, tối đa 3.
- **30 màn khó** (nút trong chế độ Thoát nạn, chơi một mình, chi tiết xem docs/escape-levels.md): mỗi màn là một chuỗi thử thách bản khó, được hỏng tối đa 0–2 lần; qua màn này mới mở màn sau. Tiến độ lưu trên máy, không tính vào kỷ lục điểm.

**Trò chơi tại máy (offline)**

Nút "Trò chơi khác" trên thanh đầu của trang chủ mở màn liệt kê ba trò. Cả ba chạy trong trình duyệt, không cần server, có cả trên bản GitHub Pages. Chi tiết: docs/local-games.md.

- **Lát Sân** (Courtyard): sân 9x9, tay 3 mảng gạch, không xoay. Đầy hàng hoặc cột thì dọn; hết chỗ đặt thì hết ván. Điểm cao nhất lưu trên máy.
- **XO**: 3x3, đủ 3 thì thắng.
- **Caro**: 15x15, chuỗi từ 5 quân trở lên là thắng, trừ khi cả hai đầu đều là quân đối phương. Mép sân không tính là chặn.
- XO và caro: đấu máy, hoặc 2 người trên một máy.

**Chung**

- Giao diện và đề bài có tiếng Việt và tiếng Anh.
- Có ba giao diện, chọn ngẫu nhiên mỗi lần tải trang. Thêm `?theme=a`, `?theme=b` hoặc `?theme=c` để ép một giao diện.

## Cập nhật

Bản mới nhất từ remote thêm các trò chơi (Block Blast / caro / tic-tac-toe / duel) — xem docs/local-games.md. Chúng chạy trong trình duyệt, không cần server.

## Chạy trên máy mình

Cần Node 24 trở lên.

```sh
npm ci
npm start
```

Mở http://localhost:3000. Dừng bằng Ctrl+C.

- Hai người chơi trên cùng một máy cần hai hồ sơ trình duyệt khác nhau (hoặc một cửa sổ thường và một cửa sổ ẩn danh, hoặc hai trình duyệt). Hai tab cùng hồ sơ là cùng một người chơi.
- Dữ liệu nằm ở `data/game.sqlite`. Mỗi lần ghi database chặn server, nên đặt file trên ổ đĩa cục bộ, nhanh:

```sh
DB_PATH="$HOME/guess-what.sqlite" npm start
```

## Chơi trong mạng LAN

```sh
HOST=0.0.0.0 npm start
```

Máy khác mở `http://<địa chỉ IP của máy chạy server>:3000`. Phải dùng địa chỉ IP: khi chưa đặt `PUBLIC_ORIGIN`, server từ chối kết nối game đi qua tên máy hay tên miền. **Ai trong cùng mạng cũng vào chơi được**, nên chỉ bật ở mạng bạn tin.

## Biến môi trường

Đều không bắt buộc.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3000` | Số nguyên 0–65535 (0: hệ điều hành chọn cổng). Giá trị khác thì server báo lỗi và thoát |
| `HOST` | `127.0.0.1` (trong image: `0.0.0.0`) | Địa chỉ lắng nghe. `127.0.0.1` là chỉ máy này. Đừng đặt chuỗi rỗng: server sẽ lắng nghe trên mọi địa chỉ |
| `DB_PATH` | `data/game.sqlite` trong thư mục dự án (trong image: `/data/game.sqlite`) | File SQLite. Thư mục chứa nó phải có sẵn. Đường dẫn tương đối tính từ thư mục đang đứng. Nên để tên có `.sqlite` để git bỏ qua |
| `PUBLIC_ORIGIN` | không đặt | Địa chỉ người chơi mở, ví dụ `https://ve.example`: có `http` hoặc `https`, viết thường, không có đường dẫn, dấu `/` cuối hay cổng mặc định. Đặt rồi thì **chỉ** địa chỉ này chơi được, kể cả `localhost` và IP cũng bị từ chối. `https` thì cookie có `Secure`. Không đặt thì chỉ nhận `http://localhost` hoặc `http://<IP>` |
| `TRUST_PROXY` | tắt | Chỉ giá trị `1` mới bật: lấy địa chỉ người chơi từ mục cuối của `X-Forwarded-For` |

## Test và thử tải

```sh
npm test
node scripts/load.js 200
node scripts/load.js 200 guess
node scripts/load.js 200 escape
```

`load.js` tự chạy một server riêng với database tạm, cho 200 client giả chơi một vòng ghép tranh và in độ trễ. Thêm `guess` thì chơi trọn một trận Vẽ & đoán (khoảng một phút), `both` thì chia đôi cho Ghép tranh và Vẽ & đoán, `escape` thì chơi trọn một trận Thoát nạn (khoảng một phút). Đổi số để thử mức khác. Lệnh thoát với mã 1 nếu có lỗi.

## Docker

```sh
docker build -t guess-what .
docker run -d --name guess-what -p 127.0.0.1:3000:3000 -v guess-what-data:/data guess-what
docker stop guess-what
docker start guess-what
```

- Mở http://127.0.0.1:3000. Để máy khác trong mạng vào được, đổi `-p` thành `-p 3000:3000`.
- Dữ liệu nằm trong volume `guess-what-data`, còn nguyên khi dừng hay tạo lại container. Container chạy bằng user `node` (uid 1000); nếu gắn thư mục của máy vào `/data` thì user này phải ghi được.
- Biến môi trường truyền bằng `-e`, ví dụ `-e PUBLIC_ORIGIN=https://ve.example -e TRUST_PROXY=1`.

## Đưa lên máy chủ

Áp dụng cho mọi nơi chạy được tiến trình Node 24 hoặc container:

- **Chỉ chạy một bản (instance).** Hàng chờ, phòng và giới hạn tần suất nằm trong RAM. Khởi động lại thì mất các vòng đang chơi; tranh đã ghép xong vẫn còn.
- **HTTPS có hỗ trợ WebSocket** (đường dẫn `/ws`).
- Đặt `PUBLIC_ORIGIN` đúng địa chỉ công khai.
- `TRUST_PROXY=1` **chỉ khi** có đúng một reverse proxy đứng trước, proxy đó ghi `X-Forwarded-For`, và không ai gọi thẳng vào server được. Sai thì người chơi giả được địa chỉ, hoặc mọi người bị tính chung một địa chỉ (tối đa 20 kết nối).
- **Ổ đĩa bền** cho `/data` (hoặc thư mục chứa `DB_PATH`), và tự sao lưu file database.
- Trước khi mở công khai, lưu ý: nửa tranh được đồng ý lưu vào kho ngay, chưa qua duyệt; game chưa có trang chính sách riêng tư.

### Render

`render.yaml` có sẵn cấu hình: mở https://render.com/deploy?repo=https://github.com/Heizdoobert/Art_game và đăng nhập. Địa chỉ công khai và địa chỉ người chơi được tự nhận, không cần đặt biến nào. Gói miễn phí ngủ khi không ai chơi (lần vào sau phải chờ khởi động) và không có ổ đĩa bền, nên tranh đã lưu và link tranh mất mỗi lần ngủ.

## Bản chơi một mình trên GitHub Pages

Pages chỉ phục vụ file tĩnh, nên bản ở đó chạy luật chơi ngay trong trình duyệt: một người vẽ một nửa, nửa kia là hình mẫu. Không có ghép người lạ, phòng riêng, link chia sẻ hay kho tranh; những thứ đó cần server. Thoát nạn chơi một mình, 30 màn khó và ba trò chơi tại máy cũng chạy trên bản này.

```sh
node scripts/build-pages.js dist
```

Đặt `ONLINE_URL=https://<địa chỉ server>` khi dựng thì trang có thêm nút vẽ cùng người lạ và rủ bạn bè, dẫn sang server đó. Trên GitHub, đặt nó ở Settings > Secrets and variables > Actions > Variables rồi chạy lại workflow.

Workflow `.github/workflows/static.yml` tự dựng và đăng bản này mỗi lần push vào `feat/draw-game/base`.

## Kiểm duyệt

Ai có link cũng báo cáo được một tranh; tranh bị ẩn ngay. Người vận hành xem lại trên máy chạy server (server đang chạy cũng được):

```sh
node scripts/moderate.js list
node scripts/moderate.js show <mã tranh> --out tranh.svg
node scripts/moderate.js restore <mã tranh>
node scripts/moderate.js delete <mã tranh> --yes
```

`delete` không hoàn tác được. `show` không ghi đè file có sẵn, trừ khi thêm `--force`. Database lấy từ `--db <file>`, rồi `DB_PATH`, rồi `data/game.sqlite`.

Với Docker:

```sh
docker exec guess-what node scripts/moderate.js list
docker exec guess-what node scripts/moderate.js show <mã tranh> --out /data/tranh.svg
docker cp guess-what:/data/tranh.svg .
```

## Dữ liệu được lưu

Không có tài khoản, không hỏi tên hay email. Trình duyệt giữ một cookie ngẫu nhiên (`HttpOnly`, hạn 180 ngày, gia hạn khi quay lại); database chỉ lưu mã băm của nó. Ngôn ngữ đã chọn, kỷ lục Thoát nạn, số màn đã qua và điểm cao nhất của Lát Sân nhớ trong trình duyệt.

| Dữ liệu | Giữ bao lâu |
|---|---|
| Người chơi: mã băm của cookie, lần cuối ghé | Xóa sau hơn 180 ngày không quay lại, cùng danh sách chặn và danh sách nửa tranh đã gặp. Tranh còn lại nhưng không gắn với ai |
| Tranh và nét vẽ (mã tranh, đề, thời điểm, ai vẽ mảnh nào) | Không hết hạn. Tác giả gỡ được mảnh của mình; người vận hành xóa được tranh (khi đó chỉ còn dòng thông tin, không còn nét) |
| Nửa tranh đã lưu để ghép cho người chơi lẻ | Đến khi tác giả rút hoặc gỡ, hoặc người vận hành xóa |
| Báo cáo (mảnh, lý do, thời điểm, người báo) | Hơn 90 ngày thì xóa. Tranh đang ẩn vẫn ẩn cho đến khi người vận hành xử lý |
| Chặn người chơi (ai chặn ai) | Đến khi một trong hai người chơi bị xóa |
| Chế độ Vẽ & đoán và Thoát nạn: từ, nét vẽ, câu đoán, trò chuyện, điểm, mạng | Chỉ trong RAM đến khi phòng đóng, không ghi xuống database hay log. Hai chế độ này chỉ lưu việc chặn |
| Địa chỉ IP | Chỉ trong RAM để giới hạn tần suất, không ghi xuống database hay log |

Việc dọn dữ liệu cũ chạy lúc server khởi động và mỗi ngày một lần. Ai có link đều xem được tranh; không có trang liệt kê tranh. Ảnh người khác đã tải về thì không thu hồi được. Mất cookie thì không còn gỡ hay rút được.

## Thư mục

| Thư mục | Nội dung |
|---|---|
| `server/` | HTTP, WebSocket, ghép phòng, vòng chơi, database |
| `shared/` | Luật, giao thức và cách vẽ, dùng chung cho server và trình duyệt |
| `web/` | Giao diện; `themes/` và `assets/` cho ba giao diện |
| `pages/` | Phần thay kết nối server trong bản GitHub Pages |
| `data/` | Đề bài song ngữ, từ của chế độ Vẽ & đoán và các nửa tranh mẫu |
| `scripts/` | Kiểm duyệt và thử tải |
| `test/` | Test (`node --test`) |
| `docs/` | Ghi chép thiết kế |

## Font

Các font trong `web/assets/` (Fraunces, Nunito, Big Shoulders Display, Overpass, Baloo 2, Lexend) theo giấy phép SIL Open Font License 1.1; bản giấy phép nằm cạnh từng font (`*-OFL.txt`).
