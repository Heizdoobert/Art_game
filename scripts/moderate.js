// Công cụ cho người vận hành, chạy trên máy server (server đang chạy cũng được).
// Không có SQL ở đây: mọi dữ liệu qua server/store.js. Không in id hay token của người chơi.
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { openStore } from '../server/store.js';
import { LAYOUTS } from '../shared/layouts.js';
import { isRoundId } from '../shared/protocol.js';
import { drawPiece } from '../shared/render.js';

const USAGE = `Dùng: node scripts/moderate.js <lệnh> [--db <file>]
  list                                  tranh đang bị ẩn và lý do báo cáo
  show <mã tranh> --out <file.svg>      xuất tranh ra SVG để xem (--force: ghi đè file có sẵn)
  restore <mã tranh>                    hiện lại tranh
  delete <mã tranh> --yes               xóa hẳn nét, KHÔNG hoàn tác được
Database: --db, không có thì biến môi trường DB_PATH, không có nữa thì data/game.sqlite (như server).`;

class Fail extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

// Giả làm canvas context để drawPiece ghi ra SVG: làm mượt giống hệt lúc chơi, không chép lại.
function pieceSvg(ops, { w, h }) {
  const out = [];
  let d = '';
  let dot;
  const ctx = {
    save() {}, restore() {}, rect() {}, clip() {}, translate() {}, // <svg> con đã đặt chỗ và cắt
    fillRect(x, y, width, height) { out.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${this.fillStyle}"/>`); },
    beginPath() { d = ''; dot = null; },
    moveTo(x, y) { d += `M${x} ${y}`; },
    lineTo(x, y) { d += `L${x} ${y}`; },
    quadraticCurveTo(cx, cy, x, y) { d += `Q${cx} ${cy} ${x} ${y}`; },
    arc(x, y, r) { dot = `cx="${x}" cy="${y}" r="${r}"`; },
    fill() { out.push(`<circle ${dot} fill="${this.fillStyle}"/>`); },
    stroke() {
      out.push(`<path d="${d}" fill="none" stroke="${this.strokeStyle}" stroke-width="${this.lineWidth}" stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}"/>`);
    },
  };
  drawPiece(ctx, ops, { x: 0, y: 0, w, h });
  return out.join('\n');
}

function toSvg({ layout, pieces }) {
  const { w, h, pieces: rects } = LAYOUTS[layout];
  const body = pieces.map(({ seat, ops }) => {
    const r = rects[seat];
    return `<svg x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}">\n${pieceSvg(ops, r)}\n</svg>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w / 4}" height="${h / 4}">\n${body.join('\n')}\n</svg>\n`;
}

function run(argv) {
  // Mã tranh là base64url nên có thể bắt đầu bằng '-': tách ra trước khi parseArgs.
  const at = argv.findIndex((a, i) => isRoundId(a) && !['--db', '--out'].includes(argv[i - 1]));
  const id = at < 0 ? undefined : argv[at];
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv.filter((_, i) => i !== at),
      allowPositionals: true,
      options: { db: { type: 'string' }, out: { type: 'string' }, force: { type: 'boolean' }, yes: { type: 'boolean' } },
    }));
  } catch (e) {
    throw new Fail(`${e.message}\n${USAGE}`, 2);
  }
  const [command] = positionals;
  const needsId = ['show', 'restore', 'delete'].includes(command);
  if (positionals.length !== 1 || (!needsId && command !== 'list') || needsId !== (id !== undefined) || (command === 'show' && !values.out)) {
    throw new Fail(USAGE, 2);
  }

  const dbPath = values.db || process.env.DB_PATH || join(import.meta.dirname, '..', 'data', 'game.sqlite');
  // openStore sẽ tạo file mới, nên phải kiểm tra trước.
  if (!existsSync(dbPath) || !statSync(dbPath).size) {
    throw new Fail(`Không có database ở ${dbPath} (chỉ đường dẫn bằng --db hoặc DB_PATH).`);
  }
  const store = openStore(dbPath);
  try {
    const missing = () => new Fail(`Không tìm thấy tranh ${id} (sai mã hoặc đã xóa).`);
    const find = () => {
      const picture = store.getPicture(id, null, { includeHidden: true });
      if (!picture) throw missing();
      return picture;
    };

    if (command === 'list') {
      const list = store.listReported();
      if (!list.length) return console.log('Không có tranh nào đang chờ xem lại.');
      for (const { pictureId, reports } of list) {
        const { layout, promptId } = store.getPicture(pictureId, null, { includeHidden: true }) ?? {};
        console.log(`${pictureId}  đề ${promptId}, ${layout} mảnh`);
        for (const { seat, reason, createdAt } of reports) {
          console.log(`  mảnh ${seat}: ${reason} (${new Date(createdAt).toISOString()})`);
        }
        if (!reports.length) console.log('  báo cáo đã quá hạn giữ, tranh vẫn đang ẩn');
      }
    } else if (command === 'show') {
      const picture = find();
      const out = statSync(values.out, { throwIfNoEntry: false });
      const db = statSync(dbPath);
      if (out && out.ino === db.ino && out.dev === db.dev) throw new Fail('--out trỏ vào chính database.');
      try {
        writeFileSync(values.out, toSvg(picture), { flag: values.force ? 'w' : 'wx' });
      } catch (e) {
        if (e.code === 'EEXIST') throw new Fail(`${values.out} đã có, thêm --force nếu muốn ghi đè.`);
        throw e;
      }
      console.log(`Đã ghi ${values.out}. Các mảnh: ${picture.pieces.map((p) => `${p.seat}=${p.kind}`).join(', ')}`);
    } else if (command === 'restore') {
      if (!store.restorePicture(id)) {
        find();
        throw new Fail(`Tranh ${id} không bị ẩn, không cần khôi phục.`);
      }
      console.log(`Đã khôi phục ${id}.`);
    } else {
      find();
      if (!values.yes) {
        throw new Fail(`Xóa ${id} là KHÔNG hoàn tác được: mất mọi nét của tranh, của nửa đã lưu từ nó hoặc bị báo cáo trong nó, `
          + 'kể cả trong tranh khác đã ghép với nửa đó. Xem bằng `show` trước, rồi chạy lại với --yes.');
      }
      if (!store.deletePicture(id)) throw missing();
      console.log(`Đã xóa ${id}. Không hoàn tác được.`);
    }
  } finally {
    store.close();
  }
}

try {
  run(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Fail ? e.message : `Lỗi: ${e.message}`);
  process.exitCode = e instanceof Fail ? e.code : 1;
}
