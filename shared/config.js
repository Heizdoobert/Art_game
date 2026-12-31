// Số khởi điểm, chỉnh sau khi chơi thử. Mọi thời lượng tính bằng ms.

export const PROTOCOL_VERSION = 5;

export const MODES = ['puzzle', 'guess', 'relay', 'escape']; // ghép tranh, vẽ & đoán, relay, thoát nạn; client không gửi thì là puzzle
export const LOCAL_GAMES = ['blocks', 'xo', 'caro']; // chơi ngay trên máy, không thuộc MODES

export const LANGS = ['vi', 'en'];

export const GAME_NAME = 'Guess What'; // tên duy nhất người chơi thấy, ở mọi theme và ngôn ngữ

// Chỉ client dùng: server và giao thức không biết theme. Giá trị là tên nội bộ, không hiện cho người chơi.
export const THEMES = { a: 'Blinds Up', b: 'Paste Crew', c: 'Clack' };

// Ghép phòng
export const MATCH_TICK_MS = 500;
export const MATCH_WAIT_MS = { 2: 8_000, 3: 5_000, 4: 0 }; // số người chờ (4 = từ 4 trở lên) -> tuổi tối thiểu
export const SAVED_HALF_AFTER_MS = 12_000;

// Vòng chơi
export const COUNTDOWN_MS = 3_000;
export const DRAW_MS = 40_000;
export const LATE_MS = 1_500;
export const OFFLINE_DONE_WAIT_MS = 10_000;
export const REVEAL_KEEP_MS = 5 * 60_000;
export const REMATCH_MS = 15_000;

// Vẽ & đoán
export const GUESS_LAYOUT = 4; // khung vẽ là một mảnh của layout 4
export const GUESS_PICK_MS = 10_000;
export const GUESS_DRAW_MS = 60_000;
export const GUESS_RESULT_MS = 8_000;
export const GUESS_MAX_PLAYERS = 8; // phòng riêng; ghép ngẫu nhiên vẫn tối đa 4
export const MAX_GUESS_LENGTH = 80;
export const REACTIONS = 4; // số cảm xúc nhanh
export const FEED_KEEP = 40; // số mục khung chat gửi lại khi nối lại
export const GUESS_TWICE_MAX = 3; // trận bắt đầu với tối đa chừng này người thì mỗi người vẽ hai lượt
export const GUESS_HINT_MS = 10_000;
export const GUESS_HINTS = 5; // chủ đề, rồi 4 lần thêm chữ cái
export const TOPICS = ['animal', 'food', 'object', 'clothing', 'place', 'nature', 'job', 'activity', 'vehicle'];

// Phòng riêng
export const MAX_NAME_LENGTH = 16;
export const LOBBY_TTL_MS = 15 * 60_000;
export const ROOM_CODE_LENGTH = 8;
export const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // bỏ 0 O 1 I L

// Nét vẽ, giới hạn cho mỗi mảnh
export const MAX_OPS = 300;
export const MAX_STROKE_POINTS = 1_000;
export const MAX_POINTS = 6_000;
export const OVERFLOW = 200;
export const POINTS_PER_SECOND = 125;
export const SEND_EVERY_MS = 250;

// Nửa tranh đủ nội dung để lưu
export const HALF_MIN_STROKES = 3;
export const HALF_MIN_POINTS = 60;

export const MAX_MESSAGE_BYTES = 96 * 1024;

// Thoát nạn
export const ESCAPE_MAX_PLAYERS = 4;
export const ESCAPE_LIVES = 3;
export const ESCAPE_LIFE_STREAK = 10; // thắng liền ngần này lượt thì thêm một mạng
export const ESCAPE_TIME_MS = 6_000;
export const ESCAPE_MIN_TIME_MS = 3_000;
export const ESCAPE_STEP_TURNS = 4; // cứ ngần này lượt thì giờ ngắn đi 10%
export const ESCAPE_READY_MS = 2_000;
export const ESCAPE_RESULT_MS = 2_000;
export const ESCAPE_MAX_TURNS = 60; // chỉ cho phòng

// Relay Rush
export const RELAY_MAX_PLAYERS = 4;
export const RELAY_MIN_PLAYERS = 2;
export const RELAY_ROUNDS = 4;
export const RELAY_TURN_MS = 30_000;
export const RELAY_LAYOUT = 4;
