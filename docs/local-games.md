# 30 màn khó và 3 trò chơi tại máy: hợp đồng chung

Thêm vào, không đổi luật phòng online của ba chế độ cũ. Tất cả chạy trong trình duyệt, không cần server, có trong bản GitHub Pages.

## Luật chung

- Luật thuần ở `shared/` (không DOM, chạy được trong Node), giao diện ở `web/`.
- Chữ có đủ vi và en. Chú thích bằng tiếng Việt.
- Ba theme (`web/themes/a|b|c.css`), chơi được bằng bàn phím, vừa 390x844 và 360x640 không phải cuộn, tôn trọng reduced motion.
- CSP: không `style=` hay script inline trong HTML, không `innerHTML` / `insertAdjacentHTML`.
- File JS mới đặt thẳng trong `web/`, import dạng `'../shared/x.js'` (nháy đơn, để `build-pages.js` đổi đường dẫn). Không đặt tên `room.js`, `party.js`, `net.js`.
- Không thêm gói npm.
- `MODES` và `CHALLENGES` giữ nguyên khóa: `turnAt` xáo túi từ `Object.keys(CHALLENGES)`.

## 30 màn (chế độ Thoát nạn, chơi một mình)

Độ khó không lấy từ việc giảm giờ (3000 ms đã là sàn). Thêm tham số `hard` tùy chọn:

```js
begin(challenge, seed, limit, hard)      // hard: undefined | 1 | 2 | 3
CHALLENGES[id].setup(rand, limit, hard)
CHALLENGES[id].on(s, e, limit, hard)     // minMs(limit, hard) nếu cần
```

Không truyền `hard`: hành vi giống hệt trước, từng byte của `s` (cùng thứ tự gọi `rand()`, không thêm trường). `web/scenes.js` phải vẽ đúng thứ mà luật kiểm.

Bảng cố định ở `shared/levels.js`:

```js
export const LEVELS = [ // đúng 30
  { id: 1, spare: 1, steps: [{ challenge: 'bridge', seed: 123, limit: 4400, hard: 1 }, ...] },
];
```

- Một màn là chuỗi 3-8 thử thách. Được hỏng tối đa `spare` lần (bước hỏng không chơi lại, đi tiếp); quá thì màn thua. Qua hết chuỗi là qua màn.
- Độ khó tăng dần, không giảm: số bước và `hard` không giảm, `spare` và `limit` không tăng; `limit` >= 3000. Cả 8 thử thách đều xuất hiện.
- Màn n mở khi đã qua màn n-1. Lưu `localStorage['escape-levels']` = số màn cao nhất đã qua. Không ghi vào `escape-best`.
- Lời giải phải làm được bằng tay người: phản ứng >= 250 ms, phím cách nhau >= 120 ms, con trỏ <= 3 đơn vị/ms. Vùng nhận thao tác không nhỏ hơn 60 đơn vị (bán kính hoặc nửa bề cao; khung rộng 1000 đơn vị, nên khung 360 px thì khoảng 22 px).

Giao diện (`web/escape.js`): `createEscape(...)` thêm `levels()` mở màn chọn. Đường chơi theo màn không dùng `turnAt`/`limitAt` (kể cả nhãn "Nhanh hơn"), không gọi `finishMatch`, nút chơi lại ở `eover` là chơi lại màn hoặc màn tiếp. `isSolo` đúng khi đang chơi một màn.

Người tích hợp thêm vào `index.html`:

```html
<button type="button" class="btn quiet" id="e-campaign" data-i18n="lvPlay" hidden></button>  <!-- trong .dock của home -->
<section class="screen screen-elevels" data-screen="elevels" hidden></section>
```

`web/escape.js` tự dựng nội dung section, tự gắn `onclick` cho `#e-campaign` và hiện/ẩn nó theo chế độ (dùng `?.` để không vỡ khi chưa có). `show()` không gọi `escape.reset()` cho màn tên bắt đầu bằng `e`, nên tự reset khi về màn chọn.

## Trò chơi tại máy

Danh sách riêng, không nằm trong `MODES`: `LOCAL_GAMES = ['blocks', 'xo', 'caro']` (người tích hợp thêm vào `shared/config.js`). Nút `#arcade-open` ("Trò chơi khác" / "More games") trên thanh đầu (`.topbar`), chỉ hiện ở trang chủ, mở màn `arcade` liệt kê ba trò.

Mỗi giao diện:

```js
export function createBlocks({ root, show, announce, back })  // web/blocks.js
export function createDuel({ root, show, announce, back })    // web/duel.js
// trả { open(game?), render(), stop() }; game là 'xo' | 'caro' cho duel
```

- `root` là `<section class="screen screen-blocks" data-screen="blocks">` hoặc `...duel` rỗng; module tự dựng DOM bên trong một lần.
- `open()` gọi `show('blocks' | 'duel')`. `render()` vẽ lại chữ khi đổi ngôn ngữ. `stop()` hủy timer (bot), người tích hợp gọi khi rời màn. `back()` về `arcade`.
- Dùng `t`, `say` từ `./i18n.js`. Chữ ở `web/blocks-text.js` (`BLOCKS_TEXT`, khóa `blk...`) và `web/duel-text.js` (`DUEL_TEXT`, khóa `duel...`), cùng dạng `{ vi: {}, en: {} }` như `escape-text.js`; người tích hợp gộp vào `i18n.js`. Tên mọi trò: `blkName`, `duelName.xo`, `duelName.caro`, kèm một dòng giải thích `blkWhy`, `duelWhy.xo`, `duelWhy.caro`.
- CSS riêng `web/blocks.css`, `web/duel.css`, chỉ dùng biến màu của theme / `base.css`.

### Xếp khối (bản gốc)

Tên: "Lát Sân" / "Courtyard". Không chép tên, hình, bảng màu, bộ khối hay nhận diện của Block Blast. Sân 9x9, tay 3 mảnh, không xoay; đầy hàng hoặc cột thì dọn. Hết chỗ đặt thì hết ván. Bộ mảnh, cách tính điểm, hình vẽ do người làm chọn (gạch lát sân). Điểm cao nhất lưu `localStorage['blocks-best']`. `shared/blocks.js` thuần, có seed.

### XO và caro

`shared/grid.js`: `{ size, need, cells, turn, winner, line }`, `cells[i]` là 0 | 1 | 2, `winner` là 0 (chưa) | 1 | 2 | 'draw'.

- XO: 3x3, đủ 3.
- Caro: 15x15, thắng khi có chuỗi **từ 5 trở lên** đi qua nước vừa đánh, trừ khi **cả hai đầu** đều là quân đối phương. Mép sân không tính là chặn.
- Hai kiểu: đấu máy, hoặc 2 người trên một máy. Máy gọi chính hàm thắng ở trên, nước đi < 500 ms.
- Sân caro 15x15 trên 360 px là ô khoảng 23 px: cần con trỏ phím mũi tên và Enter, và cách chạm không lỡ tay (ví dụ chạm chọn, chạm lần nữa để đặt).

## Chia việc (file không trùng nhau)

| Người | Sở hữu |
|---|---|
| Màn | `shared/escape.js`, `shared/levels.js`, `web/escape.js`, `web/scenes.js`, `web/escape-text.js`, `web/escape.css`, `test/levels.test.js`, `test/escape.test.js` |
| Xếp khối | `shared/blocks.js`, `web/blocks.js`, `web/blocks.css`, `web/blocks-text.js`, `test/blocks.test.js` |
| XO + caro | `shared/grid.js`, `web/duel.js`, `web/duel.css`, `web/duel-text.js`, `test/duel.test.js` |
| Bảo trì | `server/`, `test/guess-server.test.js`, `test/privacy.test.js`, `test/server.test.js`, `test/store.test.js`, `package.json` |
| Tích hợp (sau cùng) | `web/app.js`, `web/index.html`, `web/i18n.js`, `shared/config.js`, `web/base.css`, `web/themes/`, `test/i18n.test.js`, `test/pages.test.js`, `scripts/build-pages.js`, `README.md`, tài liệu này |

Việc bắt buộc khi tích hợp: nới các chỗ chặn `escape.isSolo` trong `app.js` thành "đang chơi tại máy" (gồm `arcade`, `blocks`, `duel`, `elevels`) để rớt socket hay `idle` không đá người chơi khỏi trò; `renderLang` vẽ lại trò đang mở; thêm file mới vào danh sách trong `i18n.test.js`, `pages.test.js`.
