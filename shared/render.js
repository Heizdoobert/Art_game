import { COLORS, BRUSHES } from './palette.js';

// Vẽ một mảnh vào `rect` (đơn vị của ctx; muốn phóng to thu nhỏ thì đặt transform trước).
// Tọa độ trong op tính từ góc trên trái của rect; nét tràn ra ngoài bị cắt.
// Luôn tô giấy trước, nên mảnh rỗng (hoặc đã gỡ) là ô màu giấy và nét tẩy là nét màu giấy.
export function drawPiece(ctx, ops, rect) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.fillStyle = COLORS[0];
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.translate(rect.x, rect.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Mọi thứ trước lần xóa hết cuối cùng không còn thấy.
  for (let i = ops.findLastIndex((op) => op.clear) + 1; i < ops.length; i++) drawStroke(ctx, ops[i]);
  ctx.restore();
}

// Đường cong qua trung điểm cho nét mềm; bắt đầu và kết thúc đúng điểm đầu, điểm cuối,
// nên nét bị tách (điểm đầu trùng điểm cuối nét trước) không hở.
function drawStroke(ctx, { c, w, p }) {
  ctx.beginPath();
  if (p.length === 2) {
    ctx.fillStyle = COLORS[c];
    ctx.arc(p[0], p[1], BRUSHES[w] / 2, 0, 2 * Math.PI);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = COLORS[c];
  ctx.lineWidth = BRUSHES[w];
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length - 2; i += 2) {
    ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  }
  ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  ctx.stroke();
}
