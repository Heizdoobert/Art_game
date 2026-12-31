# Thoát nạn: 50 màn và 8 thử thách mới

Bổ sung cho `docs/escape-mode.md`; chỗ nào không nói ở đây thì theo file đó. Các con số đã chỉnh theo người chơi mô phỏng (`test/escape.test.js`), chưa thử với người thật; đổi thì sửa lại ở đây.

## 50 màn (chơi một mình, không cần server)

- `shared/levels.js` xuất `LEVELS`, mảng 50 phần tử `{ limit, lives, challenges }`: giờ mỗi thử thách (ms, 3000-6000), số mạng (1-3), danh sách id thử thách theo thứ tự. Màn số `n` là `LEVELS[n - 1]`.
- Cũng xuất `starsFor(misses)`: 0 lần hỏng được 3 sao, 1 lần được 2, còn lại 1. Chỉ gọi khi đã qua màn.
- Qua màn: làm hết danh sách mà còn mạng. Hỏng một thử thách thì mất một mạng và sang thử thách kế, không chơi lại. Hết mạng: chưa qua màn.
- Thứ tự thử thách cố định; `seed` của từng thử thách ngẫu nhiên mỗi lần chơi, nên không học thuộc được.
- Độ khó: 3 thử thách ở màn 1, tăng dần đến 10; giờ giảm từ 6000 xuống 3000. Màn 1-8 chỉ dùng 8 thử thách cũ, mỗi màn từ 9 đến 16 giới thiệu một thử thách mới, đứng đầu danh sách. Màn chia hết cho 10 là màn thử sức: dài hơn hai màn bên cạnh. Không có hai thử thách giống nhau liền nhau. Màn sau một màn thử sức được dễ lại một chút. Màn 1-39 có 3 mạng, từ màn 40 có 2 mạng (qua được màn 2 mạng thì ít nhất 2 sao).
- Màn 1 mở sẵn; qua màn `n` thì mở `n + 1`. Chơi lại được mọi màn đã mở, chỉ ghi khi nhiều sao hơn.
- Lưu ở máy: `localStorage['escape-levels']`, chuỗi chữ số `0`-`3`, ký tự thứ `n` là số sao của màn `n`. Dữ liệu hỏng hay thiếu thì coi là 0 từ chỗ hỏng.
- Điểm trong màn dùng `settle()` như cũ nhưng không tính vào kỷ lục và không thưởng thêm mạng. Chế độ chơi không dừng cũ giữ nguyên.

## 8 thử thách mới

Thêm vào `CHALLENGES`, nên phòng nhiều người và chế độ không dừng cũng gặp chúng (túi 16). Cùng khung 1000 x 1000, cùng sự kiện, cùng kiểu trả về. Thứ gì chạy theo thời gian thì luật ghi vào `s` ở mỗi sự kiện (kể cả `tick`), phần vẽ chỉ đọc `s`, không tính lại luật. Thắng được bằng chuột, chạm và bàn phím ở mọi `limit` từ 3000 đến 6000. Không dựa riêng vào màu.

| id | Lệnh vi / en | Luật | `s` (phần vẽ cần) | minMs |
|---|---|---|---|---|
| `pump` | Dừng bơm đúng vạch! / Stop in the zone! | Kim đi lên, xuống, rồi lên giữa 0 và 1, mỗi lượt đi một phần ba `limit`. Nhấn hay `ok` khi kim trong vùng thì thắng, ngoài vùng thì thua | `{ from, to, needle }`, vùng rộng 0,24, nằm trong 0,3-0,9 | 300 |
| `raft` | Thổi phao! / Blow up the raft! | Nhấn liên tiếp ở bất kỳ đâu, hoặc `ok`, đủ 8 lần | `{ need: 8, count }` | 600 |
| `jump` | Nhảy qua dưa hấu! / Jump the melons! | 3 quả lăn tới chân nhân vật ở khoảng 0,35, 0,6 và 0,85 `limit` (mỗi quả lệch tối đa 0,01), lăn từ x = 1100 trong 0,3 `limit`. Nhấn hay `ok` thì bay 0,17 `limit`, đang bay thì nhấn không tính. Quả tới mà đang đứng thì thua, qua quả cuối thì thắng | `{ hits: [ms], up: ms hoặc null, height: 0-1, melons: [x], passed, at }`, nhân vật ở x = 300, đất y = 760; dưa chưa ra thì x > 1100, đã qua thì x < 300 và giảm tiếp | 0,8 `limit` |
| `stones` | Nhảy theo số! / Hop in order! | 5 phiến đá mang số 1-5; `limit` dưới 4000 thì chỉ 4 phiến. Chạm đúng thứ tự (vòng 110 quanh tâm); chạm sai phiến thì thua, chạm nước hay phiến đã qua thì bỏ qua. Bàn phím: mũi tên đi theo vị trí (trái sang phải, trên xuống dưới, vòng lại) qua các phiến còn lại, `ok` để nhảy; bắt đầu ở phiến số 1 | `{ stones: [{ x, y }], next, pick }`, phiến thứ i mang số i + 1; `next` là chỉ số phiến phải chạm, `pick` là chỉ số phiến đang chọn | 500 |
| `plates` | Đỡ chồng đĩa! / Balance the plates! | Chồng đĩa trôi ngang êm quanh x = 500, biên độ 230-280, chu kỳ 0,9-1,1 `limit`; giữ tay (x của con trỏ, hoặc trái/phải mỗi lần 140) dưới chồng đĩa, lệch không quá 180. Từ 0,2 đến 0,85 `limit`, tổng thời gian lệch quá 0,12 `limit` thì thua, tới 0,85 thì thắng. Nhấc tay thì tay ở lại chỗ cũ | `{ x, hand, off: 0-1, amp, period, now, at }`, phần vẽ chỉ cần ba trường đầu; đĩa y = 420, tay y = 700 | 0,8 `limit` |
| `dodge` | Né gối! / Dodge the pillows! | 3 làn x = 200, 500, 800. Ba đợt gối rơi tới nơi ở 0,4, 0,62 và 0,84 `limit`, mỗi đợt che 2 làn, làn trống luôn khác làn trống đợt trước (đợt đầu: khác làn giữa). Con trỏ chọn làn gần nhất, mũi tên đổi một làn. Đứng ở làn bị che lúc gối tới thì thua | `{ waves: [{ at, lanes: [bool x 3], y }], lane, passed, at }`; `true` là bị che; gối vào khung (y = -100) trước 0,3 `limit`, tới ở y = 700 rồi y tăng tiếp | 0,8 `limit` |
| `faucet` | Vặn vòi nước! / Turn off the tap! | Xoay quanh tâm theo chiều mũi tên, cộng dồn 540 độ (nhiều nét được); ngược chiều thì trừ, không dưới 0. Bàn phím: `right` (thuận chiều kim đồng hồ) hoặc `left`, mỗi lần 90 độ | `{ x, y, dir: 1 hoặc -1, turn: 0-540, angle }`, `angle` là độ tay vặn đã xoay, thuận chiều là dương; quá gần tâm (< 60) thì không tính | 500 |
| `maze` | Dắt vịt về ao! / Lead the duck home! | Kéo dọc lối đi 4 đoạn vuông góc (240-360 mỗi đoạn), nửa bề rộng 85, bắt đầu cách vịt không quá 110. Ra ngoài hay nhấc tay thì vịt đứng lại ở mốc gần nhất đã qua và kéo tiếp được từ đó. Bàn phím: mũi tên đúng hướng đi một đoạn, sai hướng thì bỏ qua | `{ line: [[x, y] x 5], step: 0-4, duck: [x, y], held }`; `step` là số đoạn đã qua, mốc hiện tại là `line[step]` | 400 |

`s.at` là mốc có kết quả hoặc `null`, `passed` là số dưa hay đợt gối đã qua; phần vẽ không cần. `s.pick` chỉ có ở `stones`. Khi có kết quả, `s` giữ đúng cảnh cuối để phần vẽ dựng hoạt cảnh.

Tai nạn buồn cười, vô hại, đứng dậy ngay (không máu, không đau): `pump` bóng bay kéo nhân vật bay lòng vòng; `raft` ngồi trên phao xẹp như bánh tráng; `jump` đội vỏ dưa làm mũ; `stones` ướt sũng với con ếch trên đầu; `plates` đĩa hóa ra bằng nhựa, nảy tưng tưng; `dodge` ngập trong lông vũ; `faucet` bồn tắm bọt giữa phòng; `maze` vịt dắt ngược nhân vật đi.

## Giao diện

- Trang đầu, chế độ Thoát nạn: nút "50 màn" mở bản đồ (`data-screen="emap"`), cạnh nút chơi không dừng. Có ở cả bản Pages không server.
- Bản đồ: lưới số 1-50, mỗi ô ghi số và sao; ô khóa có hình khóa và `disabled`; mở ra thì cuộn tới và focus màn mới nhất đã mở. Dòng tổng "x/150 sao". Nút về trang đầu.
- Đang chơi màn: dùng lại màn `eplay`, thêm "Màn n · i/số thử thách". Xong: màn kết quả có sao, nút "Màn tiếp" (khi qua và còn màn), "Chơi lại", "Bản đồ". Qua màn 50 có lời chúc riêng.
- Đọc được bằng trình đọc màn hình ("Màn 7, 2 trên 3 sao", "Màn 8, chưa mở").

## Chia việc

| Người | File |
|---|---|
| Luật | `shared/escape.js`, `shared/levels.js`, `shared/config.js`, `shared/protocol.js`, `server/`, `scripts/`, `test/escape*.test.js`, `test/shared.test.js`, `test/levels.test.js`, `docs/`, `README.md` |
| Vẽ | `web/scenes.js` |
| Giao diện | `web/` trừ `scenes.js`, `pages/`, `test/i18n.test.js`, `test/pages.test.js` |

`PROTOCOL_VERSION` lên 5, vì client cũ không vẽ được thử thách mới.
