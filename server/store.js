// Nơi duy nhất có SQL. Thời gian (epoch ms) do bên gọi truyền vào. playerId chỉ dùng trong server.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes as cryptoBytes } from 'node:crypto';
import { isOps, isSavableHalf } from '../shared/ops.js';

const DAY = 86_400_000;
const REPORT_KEEP_MS = 90 * DAY;
const PLAYER_KEEP_MS = 180 * DAY;

// saved_half_id khác NULL: mảnh mượn từ kho. NULL: người chơi tự vẽ (kể cả sau khi gỡ).
// Nửa mẫu: source_picture_id NULL. Nửa 'withdrawn'/'removed' không còn nét.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash BLOB NOT NULL UNIQUE,
  last_seen INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS pictures (
  id TEXT PRIMARY KEY,
  layout INTEGER NOT NULL CHECK (layout IN (2, 3, 4)),
  prompt_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'deleted'))
) STRICT;
CREATE TABLE IF NOT EXISTS saved_halves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_picture_id TEXT REFERENCES pictures(id),
  player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  prompt_id TEXT NOT NULL,
  side INTEGER NOT NULL CHECK (side IN (0, 1)),
  ops TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'withdrawn', 'removed')),
  uses INTEGER NOT NULL DEFAULT 0,
  UNIQUE (source_picture_id, side),
  CHECK (status IN ('active', 'hidden') OR ops = '[]')
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS seed_once ON saved_halves(prompt_id, side) WHERE source_picture_id IS NULL;
CREATE INDEX IF NOT EXISTS halves_player ON saved_halves(player_id);
CREATE TABLE IF NOT EXISTS pieces (
  picture_id TEXT NOT NULL REFERENCES pictures(id),
  seat INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
  player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('live', 'left', 'saved', 'seed', 'removed')),
  ops TEXT NOT NULL,
  saved_half_id INTEGER REFERENCES saved_halves(id),
  PRIMARY KEY (picture_id, seat),
  CHECK (kind <> 'removed' OR ops = '[]')
) STRICT;
CREATE INDEX IF NOT EXISTS pieces_player ON pieces(player_id);
CREATE INDEX IF NOT EXISTS pieces_half ON pieces(saved_half_id);
CREATE TABLE IF NOT EXISTS seen_halves (
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  half_id INTEGER NOT NULL REFERENCES saved_halves(id) ON DELETE CASCADE,
  PRIMARY KEY (player_id, half_id)
) STRICT;
CREATE TABLE IF NOT EXISTS blocks (
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (player_id, blocked_id),
  CHECK (player_id <> blocked_id)
) STRICT;
CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
CREATE TABLE IF NOT EXISTS reports (
  picture_id TEXT NOT NULL,
  seat INTEGER NOT NULL,
  reporter_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (picture_id, seat) REFERENCES pieces(picture_id, seat)
) STRICT;
CREATE INDEX IF NOT EXISTS reports_picture ON reports(picture_id, seat);
`;

// Nửa người khác vẽ, không dính chặn.
const ELIGIBLE = `FROM saved_halves h WHERE h.status = 'active' AND h.player_id IS NOT :me
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = :me AND b.blocked_id = h.player_id)
    OR (b.blocked_id = :me AND b.player_id = h.player_id))`;

const hash = (token) => createHash('sha256').update(token).digest();

export function openStore(path, { random = Math.random, randomBytes = cryptoBytes } = {}) {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5_000 });
  // secure_delete ghi đè nội dung bị xóa; journal DELETE để không còn bản cũ nằm trong -wal.
  db.exec('PRAGMA secure_delete = ON; PRAGMA journal_mode = DELETE;');
  db.exec(SCHEMA);

  const cache = new Map();
  const q = (sql) => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw e;
    }
  };

  const picture = (id) => q("SELECT * FROM pictures WHERE id = ? AND status <> 'deleted'").get(id);
  const piece = (id, seat) => q('SELECT * FROM pieces WHERE picture_id = ? AND seat = ?').get(id, seat);
  // Mảnh do chính người này vẽ trong tranh.
  const ownPiece = (id, playerId) =>
    q('SELECT * FROM pieces WHERE picture_id = ? AND player_id = ? AND saved_half_id IS NULL').get(id, playerId ?? null);
  const halfFrom = (id, seat) => q('SELECT * FROM saved_halves WHERE source_picture_id = ? AND side = ?').get(id, seat);
  // Nửa còn bị báo cáo qua một tranh đang ẩn đã mượn nó.
  const flagged = (halfId) => !!q(`SELECT 1 FROM reports r
    JOIN pieces p ON p.picture_id = r.picture_id AND p.seat = r.seat
    JOIN pictures x ON x.id = r.picture_id AND x.status = 'hidden'
    WHERE p.saved_half_id = ?`).get(halfId);

  function canSave(pic, mine) {
    if (pic.layout !== 2 || pic.status !== 'visible' || !mine || !['live', 'left'].includes(mine.kind)) return false;
    const half = halfFrom(pic.id, mine.seat);
    if (half && (half.status !== 'withdrawn' || flagged(half.id))) return false;
    return isSavableHalf(JSON.parse(mine.ops));
  }

  // Xóa nét của nửa và của mọi tranh đã ghép với nó. Trả id các tranh đó.
  function eraseHalf(halfId) {
    q("UPDATE saved_halves SET status = 'removed', ops = '[]' WHERE id = ?").run(halfId);
    const used = q('SELECT picture_id FROM pieces WHERE saved_half_id = ?').all(halfId).map((r) => r.picture_id);
    q("UPDATE pieces SET kind = 'removed', ops = '[]' WHERE saved_half_id = ?").run(halfId);
    return used;
  }

  return {
    close: () => db.close(),

    createPlayer(now) {
      const token = randomBytes(32).toString('base64url');
      const { lastInsertRowid } = q('INSERT INTO players (token_hash, last_seen) VALUES (?, ?)').run(hash(token), now);
      return { playerId: Number(lastInsertRowid), token };
    },

    authenticate(token, now) {
      if (typeof token !== 'string') return null;
      return q('UPDATE players SET last_seen = ? WHERE token_hash = ? RETURNING id').get(now, hash(token))?.id ?? null;
    },

    isBlocked: (a, b) =>
      !!q('SELECT 1 FROM blocks WHERE (player_id = ?1 AND blocked_id = ?2) OR (player_id = ?2 AND blocked_id = ?1)').get(a, b),

    // pieces theo seat: {playerId, kind: 'live'|'left', ops} hoặc {savedHalfId, ops}.
    savePicture({ id, layout, promptId, pieces }, now) {
      if (pieces.length !== layout) throw new Error('pieces phải đủ theo layout');
      tx(() => {
        q('INSERT INTO pictures (id, layout, prompt_id, created_at) VALUES (?, ?, ?, ?)').run(id, layout, promptId, now);
        const insert = q('INSERT INTO pieces (picture_id, seat, player_id, kind, ops, saved_half_id) VALUES (?, ?, ?, ?, ?, ?)');
        pieces.forEach((p, seat) => {
          if (!isOps(p.ops, layout)) throw new Error('ops không hợp lệ');
          let { playerId = null, kind, savedHalfId = null, ops } = p;
          if (savedHalfId !== null) {
            const half = q('SELECT * FROM saved_halves WHERE id = ?').get(savedHalfId);
            playerId = half.player_id;
            kind = half.source_picture_id === null ? 'seed' : 'saved';
            if (half.status === 'removed') { kind = 'removed'; ops = []; } // bị gỡ giữa vòng
          } else if (kind !== 'live' && kind !== 'left') throw new Error('kind không hợp lệ');
          insert.run(id, seat, playerId, kind, JSON.stringify(ops), savedHalfId);
        });
      });
    },

    // Message `reveal` trừ `t`, với promptId thay cho prompt. null nếu không có hoặc đang ẩn.
    getPicture(id, playerId, { includeHidden = false } = {}) {
      const pic = picture(id);
      if (!pic || (pic.status === 'hidden' && !includeHidden)) return null;
      const mine = ownPiece(id, playerId);
      let half = 'none';
      if (mine) {
        const status = halfFrom(id, mine.seat)?.status;
        if (status === 'active' || status === 'hidden') half = 'saved';
        else if (canSave(pic, mine)) half = 'can_save';
      }
      return {
        round: id,
        layout: pic.layout,
        promptId: pic.prompt_id,
        seat: mine?.seat ?? null,
        half,
        pieces: q('SELECT seat, kind, ops FROM pieces WHERE picture_id = ? ORDER BY seat').all(id)
          .map((p) => ({ seat: p.seat, kind: p.kind, ops: JSON.parse(p.ops) })),
      };
    },

    seedHalves(seeds) {
      tx(() => {
        for (const { prompt, side, ops } of seeds) {
          if (!isOps(ops, 2)) throw new Error('ops không hợp lệ');
          q('INSERT INTO saved_halves (prompt_id, side, ops) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
            .run(prompt, side, JSON.stringify(ops));
        }
      });
    },

    // Đồng ý lưu mảnh của mình trong tranh này.
    saveHalf(pictureId, playerId) {
      return tx(() => {
        const pic = picture(pictureId);
        const mine = pic && ownPiece(pictureId, playerId);
        if (!mine || !canSave(pic, mine)) return false;
        const { id } = q(`INSERT INTO saved_halves (source_picture_id, player_id, prompt_id, side, ops) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (source_picture_id, side) DO UPDATE SET status = 'active', ops = excluded.ops RETURNING id`)
          .get(pictureId, playerId, pic.prompt_id, mine.seat, mine.ops);
        // người vẽ cùng tranh đã gặp nửa này
        q(`INSERT OR IGNORE INTO seen_halves (player_id, half_id)
          SELECT player_id, ? FROM pieces WHERE picture_id = ? AND player_id <> ? AND saved_half_id IS NULL`)
          .run(id, pictureId, playerId);
        return true;
      });
    },

    withdrawHalf: (pictureId, playerId) =>
      q(`UPDATE saved_halves SET status = 'withdrawn', ops = '[]'
        WHERE source_picture_id = ? AND player_id = ? AND status IN ('active', 'hidden')`).run(pictureId, playerId).changes > 0,

    hasHalf: (playerId) => !!q(`SELECT 1 ${ELIGIBLE}`).get({ me: playerId }),

    // Chọn nửa và ghi luôn là đã gặp, đã dùng. null nếu kho không có nửa nào hợp.
    chooseHalf(playerId) {
      return tx(() => {
        const rows = q(`SELECT h.id, h.prompt_id, h.side, h.source_picture_id, h.uses,
          EXISTS (SELECT 1 FROM seen_halves s WHERE s.player_id = :me AND s.half_id = h.id) AS seen
          ${ELIGIBLE} ORDER BY seen, h.uses, h.id`).all({ me: playerId });
        if (!rows.length) return null;
        const best = rows.filter((r) => r.seen === rows[0].seen && r.uses === rows[0].uses);
        const h = best[Math.floor(random() * best.length)];
        q('UPDATE saved_halves SET uses = uses + 1 WHERE id = ?').run(h.id);
        q('INSERT OR IGNORE INTO seen_halves (player_id, half_id) VALUES (?, ?)').run(playerId, h.id);
        return {
          savedHalfId: h.id,
          kind: h.source_picture_id === null ? 'seed' : 'saved',
          promptId: h.prompt_id,
          side: h.side,
          ops: JSON.parse(q('SELECT ops FROM saved_halves WHERE id = ?').get(h.id).ops), // không đọc nét của cả kho
        };
      });
    },

    // Gỡ mảnh của mình. null nếu không có quyền.
    removePiece(pictureId, playerId) {
      return tx(() => {
        const mine = picture(pictureId) && ownPiece(pictureId, playerId);
        if (!mine) return null;
        q("UPDATE pieces SET kind = 'removed', ops = '[]' WHERE picture_id = ? AND seat = ?").run(pictureId, mine.seat);
        const half = halfFrom(pictureId, mine.seat);
        const used = half ? eraseHalf(half.id) : [];
        return { pictureIds: [pictureId, ...used], savedHalfId: half?.id ?? null };
      });
    },

    block(pictureId, playerId, seat) {
      return tx(() => {
        if (!picture(pictureId) || !ownPiece(pictureId, playerId)) return false;
        const other = piece(pictureId, seat)?.player_id;
        if (other == null || other === playerId) return false;
        q('INSERT OR IGNORE INTO blocks (player_id, blocked_id) VALUES (?, ?)').run(playerId, other);
        return true;
      });
    },

    // Vẽ & đoán không có tranh trong DB: phòng tự kiểm tra hai người đã chơi cùng nhau. Đã chặn rồi thì thôi.
    blockPlayer(playerId, otherId) {
      q('INSERT OR IGNORE INTO blocks (player_id, blocked_id) VALUES (?, ?)').run(playerId, otherId);
    },

    // Ẩn ngay tranh, các nửa lưu từ nó và nửa bị báo cáo (trừ hình mẫu).
    report(pictureId, reporterId, seat, reason, now) {
      return tx(() => {
        const target = picture(pictureId) && piece(pictureId, seat);
        if (!target) return false;
        q('INSERT INTO reports (picture_id, seat, reporter_id, reason, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(pictureId, seat, reporterId, reason, now);
        q("UPDATE pictures SET status = 'hidden' WHERE id = ?").run(pictureId);
        q(`UPDATE saved_halves SET status = 'hidden' WHERE status = 'active'
          AND source_picture_id IS NOT NULL AND (source_picture_id = ? OR id = ?)`).run(pictureId, target.saved_half_id);
        return true;
      });
    },

    // Mọi tranh đang ẩn; reports rỗng nếu báo cáo đã quá hạn giữ.
    listReported: () =>
      q("SELECT id FROM pictures WHERE status = 'hidden' ORDER BY created_at, id").all().map(({ id }) => ({
        pictureId: id,
        reports: q('SELECT seat, reason, created_at AS createdAt FROM reports WHERE picture_id = ? ORDER BY created_at')
          .all(id).map((r) => ({ ...r })),
      })),

    restorePicture(pictureId) {
      return tx(() => {
        if (!q("UPDATE pictures SET status = 'visible' WHERE id = ? AND status = 'hidden'").run(pictureId).changes) return false;
        const halves = q(`SELECT h.id FROM saved_halves h LEFT JOIN pictures src ON src.id = h.source_picture_id
          WHERE h.status = 'hidden' AND src.status = 'visible'
          AND (h.source_picture_id = :id OR h.id IN (SELECT saved_half_id FROM pieces WHERE picture_id = :id))`)
          .all({ id: pictureId });
        q('DELETE FROM reports WHERE picture_id = ?').run(pictureId);
        for (const { id } of halves) {
          if (!flagged(id)) q("UPDATE saved_halves SET status = 'active' WHERE id = ?").run(id);
        }
        return true;
      });
    },

    // Người vận hành xóa: mọi nét của tranh, nửa lưu từ nó và nửa bị báo cáo, ở mọi nơi.
    deletePicture(pictureId) {
      return tx(() => {
        if (!picture(pictureId)) return false;
        const halves = q(`SELECT id, source_picture_id AS src, side FROM saved_halves
          WHERE source_picture_id = :id OR (source_picture_id IS NOT NULL AND id IN (
            SELECT p.saved_half_id FROM reports r JOIN pieces p ON p.picture_id = r.picture_id AND p.seat = r.seat
            WHERE r.picture_id = :id))`).all({ id: pictureId });
        for (const h of halves) {
          eraseHalf(h.id);
          q("UPDATE pieces SET kind = 'removed', ops = '[]' WHERE picture_id = ? AND seat = ?").run(h.src, h.side);
        }
        q("UPDATE pieces SET kind = 'removed', ops = '[]' WHERE picture_id = ?").run(pictureId);
        q('DELETE FROM reports WHERE picture_id = ?').run(pictureId);
        q("UPDATE pictures SET status = 'deleted' WHERE id = ?").run(pictureId);
        return true;
      });
    },

    // Chỉ xóa khi đã QUÁ hạn (đúng mốc vẫn giữ).
    cleanup(now) {
      return tx(() => ({
        reports: Number(q('DELETE FROM reports WHERE created_at < ?').run(now - REPORT_KEEP_MS).changes),
        players: Number(q('DELETE FROM players WHERE last_seen < ?').run(now - PLAYER_KEEP_MS).changes),
      }));
    },
  };
}
