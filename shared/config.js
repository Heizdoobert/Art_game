// Số khởi điểm, chỉnh sau khi chơi thử. Mọi thời lượng tính bằng ms.

export const PROTOCOL_VERSION = 5;

export const MODES = ['puzzle', 'guess', 'relay', 'escape', 'farm']; // ghép tranh, vẽ & đoán, relay, thoát nạn; client không gửi thì là puzzle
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

// Farm Mode (Stardew Valley inspired)
export const FARM_MAX_PLAYERS = 4;
export const FARM_MIN_PLAYERS = 2;
export const FARM_LAYOUT = 4;           // 2×2 lưới, mỗi người 1 góc
export const FARM_GRID_TILES = 100;     // 10×10 mỗi góc
export const FARM_TILES_PER_ROW = 10;   // 10 ô trên mỗi hàng
export const FARM_TILE_SIZE = 120;      // 1200px canvas / 10 tiles = 120px/tile

// Thời gian
export const FARM_DAY_MS = 70_000;      // 1 ngày = 70s (20+30+20)
export const FARM_SEASON_DAYS = 7;      // 7 ngày mỗi mùa
export const FARM_YEAR_SEASONS = 4;     // xuân, hạ, thu, đông
export const FARM_TICK_MS = 1_000;      // tick máy chủ = 1s

// Giai đoạn (khớp với FARM_DAY_MS)
export const FARM_MORNING_MS = 20_000;  // 20s chọn cây
export const FARM_GROWING_MS = 30_000;  // 30s trồng/cầm
export const FARM_HARVEST_MS = 20_000;  // 20s thu hoạch
export const FARM_FESTIVAL_MS = 30_000; // 30s lễ hội cuối mùa

// Cây trồng — 12 cây, 3 cây mỗi mùa
// Tất cả = 7.0 pts/day base. In-season ×1.2 = 8.4, off-season ×0.8 = 5.6
// Phân biệt qua chất lượng (tưới) không phải base score. Đông không còn "chết".
export const FARM_CROPS = {
  // Spring
  parsnip:       { days: 1, baseScore: 7,  season: 'spring' },
  potato:        { days: 3, baseScore: 21, season: 'spring' },
  cauliflower:   { days: 4, baseScore: 28, season: 'spring' },
  // Summer
  tomato:        { days: 3, baseScore: 21, season: 'summer' },
  corn:          { days: 4, baseScore: 28, season: 'summer' },
  melon:         { days: 7, baseScore: 49, season: 'summer' },
  // Fall
  pumpkin:       { days: 7, baseScore: 49, season: 'fall' },
  eggplant:      { days: 5, baseScore: 35, season: 'fall' },
  yam:           { days: 4, baseScore: 28, season: 'fall' },
  // Winter (all 7-day crops, same earning potential)
  winter_root:   { days: 7, baseScore: 49, season: 'winter' },
  snow_yam:      { days: 7, baseScore: 49, season: 'winter' },
  crocus:        { days: 7, baseScore: 49, season: 'winter' },
};

// Hệ số chất lượng
export const FARM_QUALITY = {
  normal: 1.0,
  silver: 1.25,
  gold:   1.5,
  star:   2.0,
};

// Tưới biên
export const FARM_WATER_BOOST = 2.0;      // cây đã tưới tăng 2× tốc độ
export const FARM_WATER_COOLDOWN_MS = 5_000;  // có thể tưới lại cùng một ô sau 5s
export const FARM_ACTION_COOLDOWN_MS = 500;   // giới hạn tốc độ trồng/thu hoạch

// Hệ số điểm theo mùa
export const FARM_SEASON_SCORE_MULT = {
  spring: 1.0,
  summer: 1.1,
  fall:   1.2,
  winter: 1.0,
};

// Biến thể năm ngắn cho matchmaking
export const FARM_SHORT_SEASON_DAYS = 3;    // 3 ngày/mùa = 12 phút năm
