// Mọi chữ giao diện của hai ngôn ngữ. Phần tử mang khóa trong data-i18n (chữ) hoặc data-i18n-label
// (aria-label và title); tham số nằm trong data-i18n-params, giá trị '@pos...' được dịch tiếp.
// Gợi ý trong ô nhập: data-i18n-placeholder.
import { LANGS } from '../shared/config.js';
import { BLOCKS_TEXT } from './blocks-text.js';
import { DUEL_TEXT } from './duel-text.js';
import { ESCAPE_TEXT } from './escape-text.js';
import { FARM_TEXT } from './farm-text.js';

export const STR = {
  vi: {
    lang: 'Ngôn ngữ', loading: 'Đang kết nối...',
    reconnecting: 'Mất kết nối. Đang thử lại...',
    lead: 'Mỗi người tự vẽ một mảnh.',
    pitch: 'Mỗi người vẽ một mảnh của cùng một bức tranh, hết giờ mới thấy cả bức.',
    pitchGuess: 'Lần lượt từng người vẽ một từ, những người khác gõ đáp án.',
    play: 'Ghép tranh cùng người lạ', playNow: 'Chơi ngay', invite: 'Rủ bạn bè vào phòng riêng', noSignup: 'Không cần đăng ký.',
    pitchSolo: 'Bản chơi một mình: bạn vẽ một nửa, nửa kia là hình mẫu của game. Hết giờ mới thấy cả bức.', playSolo: 'Vẽ ngay', soloPlay: 'Vẽ một mình',
    soloExplain: 'Bản này chơi một mình, nên {pos} là hình mẫu của game.', noLinkSolo: 'Tranh chỉ có trên máy bạn. Muốn giữ thì tải ảnh về.',
    modeAsk: 'Chọn kiểu chơi', modePuzzle: 'Ghép tranh',
    openRoom: 'Vào', badCode: 'Mã phòng gồm 8 chữ và số. Hãy xem lại mã.',
    aloneHint: 'Bạn bè cần mở liên kết trên máy khác, trình duyệt khác hoặc cửa sổ riêng tư.',
    leaveAsk: 'Rời trận đang chơi?', stay: 'Ở lại', leavePuzzle: 'Bạn sẽ không quay lại được vòng này.',
    leaveStrangers: 'Bạn sẽ không quay lại được trận này.', leavePrivate: 'Khi phòng còn mở, bạn quay lại được bằng liên kết mời.',
    leftRoom: 'Bạn đã rời phòng.', backToRoom: 'Quay lại phòng', copyInvite: 'Chép liên kết mời', inviteIs: 'Liên kết mời: {link}',
    modeGuess: 'Vẽ & đoán', playGuess: 'Vẽ & đoán cùng người lạ',
    modeFarm: 'Nông trại', modeFarmWhy: 'Trồng trọt, tưới tiêu, hái sấy. 4 người cùng tạo nông trại.',
    searchingGuess: 'Đang tìm người chơi cùng', needTwo: 'Cần ít nhất 2 người. Bạn sẽ chờ đến khi có người vào.',
    lobbyCountGuess: 'Đang có {count} trên 8 người', lobbyHostGuess: 'Bạn là chủ phòng. Cần ít nhất 2 người để bắt đầu.',
    person: 'Người {n}', youShort: 'bạn', points: '{n} điểm', turnOf: 'Lượt {turn}/{turns}', yourTurn: 'Bạn vẽ',
    pickWord: 'Chọn một từ để vẽ', choosing: '{who} đang chọn từ', drawThis: 'Đến lượt bạn vẽ: {word}',
    drawingNow: '{who} đang vẽ', maskSay: 'Số chữ cái từng tiếng: {n}', guessCanvas: 'Tranh người khác đang vẽ',
    sendGuess: 'Gửi', chatTitle: 'Trò chuyện & đoán', chatInput: 'Tin nhắn hoặc đáp án', chatLog: 'Tin nhắn trong phòng',
    hintGuess: 'Đoán hoặc nhắn tin…', hintAside: 'Nhắn cho người đã biết đáp án…', hintChat: 'Nhắn tin…', hintClosed: 'Phòng đã đóng',
    asideNote: 'Người chưa đoán ra không thấy tin này.', asideTag: 'Riêng: người biết đáp án', openedTag: 'Người biết đáp án nhắn riêng, giờ mới mở',
    nextHint: 'gợi ý sau {s} giây', topicSay: 'Gợi ý: {topic}.', letterSay: 'Chữ đã hiện: {list}.', voteCleared: 'Chưa đủ người muốn chơi lại. Bạn vẫn ở trong phòng.',
    'topic.animal': 'Con vật', 'topic.food': 'Đồ ăn', 'topic.object': 'Đồ vật', 'topic.clothing': 'Quần áo, phụ kiện', 'topic.place': 'Địa điểm',
    'topic.nature': 'Thiên nhiên', 'topic.job': 'Nghề nghiệp', 'topic.activity': 'Hoạt động', 'topic.vehicle': 'Xe cộ, tàu bè',
    nameLabel: 'Tên ở phòng riêng', nameHint: 'Không bắt buộc', badName: 'Tên dài tối đa {n} ký tự và không có ký tự ẩn.', twiceNote: '2-3 người chơi thì mỗi người vẽ hai lượt.', rightTag: '✓ Đúng', closeTag: '≈ Gần đúng',
    newMessages: 'Tin mới ↓', chatOpen: 'Mở khung chat', chatClose: 'Đóng', pastTurn: 'Lượt trước',
    muteHint: 'Chạm tên để ẩn tin.', mutedNow: 'Đang ẩn: {who}', muteLabel: 'Ẩn tin của {who}', mutedShort: 'đang ẩn', mute: 'Ẩn tin', unmute: 'Hiện lại tin',
    personHint: 'Chạm tên để ẩn hoặc chặn.', personLabel: 'Ẩn tin hoặc chặn {who}', blockWhy: 'Chặn là không bao giờ ghép với người này nữa, và ẩn tin của họ.',
    'react.0': 'Thích', 'react.1': 'Buồn cười', 'react.2': 'Ngạc nhiên', 'react.3': 'Thả tim',
    close: 'gần đúng', youRight: 'Bạn đã đoán đúng', saidRight: '{who} đã đoán đúng', saidClose: '{who} đoán gần đúng', saidWrong: '{who} đoán sai',
    solvedCount: '{n} người đã đoán đúng', nobodyYet: 'Chưa ai đoán đúng',
    'gstatus.drawing': 'đang vẽ', 'gstatus.guessing': 'đang đoán', 'gstatus.solved': '\u2713 đúng', 'gstatus.offline': 'mất mạng', 'gstatus.left': 'đã rời',
    playerLeft: '{who} đã rời.', playerOffline: '{who} mất kết nối.', playerJoined: '{who} đã vào phòng.',
    noWord: 'Chưa chọn từ', youDrew: 'Bạn đã vẽ.', drewBy: '{who} đã vẽ.', wordWas: 'Từ là: {word}', resultCanvas: 'Tranh của lượt này',
    ranking: 'Xếp hạng', youWin: 'Bạn đứng đầu!', wins: '{who} đứng đầu.', tie: 'Đồng hạng nhất với {n} điểm.',
    blockPlayer: 'Chặn', blockedShort: 'Đã chặn', blockedGuess: 'Đã chặn. Bạn sẽ không được ghép với người này nữa.',
    saveLast: 'Tải tranh cuối',
    home: 'Về trang đầu', dismiss: 'Đóng thông báo',
    searching: 'Đang tìm người vẽ cùng', waitedFor: 'Đã chờ {s} giây',
    savedSoon: 'Nếu không ai vào trong {s} giây nữa, bạn sẽ được ghép với nửa tranh đã lưu (không phải người đang online).',
    savedNow: 'Đang lấy một nửa tranh đã lưu cho bạn (không phải người đang online).',
    noSaved: 'Chưa có nửa tranh nào được lưu, nên bạn sẽ chờ người thật.',
    cancel: 'Hủy', you: 'Bạn', waiting: 'Đang chờ', player: 'Người chơi',
    lobby: 'Phòng riêng', roomCode: 'Mã phòng', roomLink: 'Liên kết mời', copy: 'Sao chép', copied: 'Đã sao chép liên kết.',
    copyFailed: 'Không sao chép được. Hãy chọn liên kết và sao chép.',
    lobbyCount: 'Đang có {count} trên 4 người', lobbyHost: 'Bạn là chủ phòng. Bấm bắt đầu khi có từ 2 người.',
    lobbyGuest: 'Chờ chủ phòng bắt đầu.', lobbyExpires: 'Phòng hết hạn sau {time}', start: 'Bắt đầu', leave: 'Rời phòng',
    found: 'Đã tìm thấy {count} người', startsIn: 'Bắt đầu sau {s}',
    seconds: 'giây', tenLeft: 'Còn 10 giây.', timeUp: 'Hết giờ.',
    roundStart: 'Bắt đầu vẽ. Đề: {prompt}. Mảnh của bạn: {pos}.',
    yourPiece: 'Bạn: {pos}', canvas: 'Khung vẽ mảnh của bạn. Vẽ bằng chuột, bút hoặc ngón tay.',
    dashed: 'Cạnh gạch đứt nối với mảnh khác',
    withSaved: 'Ghép với nửa tranh đã lưu', withSeed: 'Ghép với hình mẫu của game',
    savedTag: 'Nửa đã lưu', seedTag: 'Hình mẫu',
    'pos.2.0': 'nửa trái', 'pos.2.1': 'nửa phải', 'pos.3.0': 'dải trên', 'pos.3.1': 'dải giữa', 'pos.3.2': 'dải dưới',
    'pos.4.0': 'trên trái', 'pos.4.1': 'trên phải', 'pos.4.2': 'dưới trái', 'pos.4.3': 'dưới phải',
    colours: 'Màu', brushes: 'Cỡ cọ', brush: 'Cọ cỡ {n}', eraser: 'Tẩy', undo: 'Hoàn tác', clear: 'Xóa hết',
    'color.1': 'Đen', 'color.2': 'Đỏ', 'color.3': 'Cam', 'color.4': 'Vàng', 'color.5': 'Xanh lá', 'color.6': 'Xanh dương', 'color.7': 'Hồng', 'color.8': 'Nâu',
    done: 'Tôi vẽ xong', notDone: 'Vẽ tiếp', players: 'Người trong phòng',
    'status.drawing': 'đang vẽ', 'status.done': 'đã xong', 'status.offline': 'mất kết nối', 'status.left': 'đã rời',
    waitOthers: 'Bạn đã xong. Đang chờ người khác.', closing: 'Hết giờ. Đang ghép tranh...',
    someoneLeft: 'Một người đã rời. Bạn cứ vẽ tiếp.',
    limit: 'Đã hết chỗ cho nét mới. Hoàn tác để lấy lại chỗ.',
    byStrangers: '{count} người cùng vẽ.', yours: 'Mảnh của bạn: {pos}.',
    savedExplain: 'Không có người đang chờ, nên {pos} là tranh đã lưu của một người chơi trước đây.',
    seedExplain: 'Không có người đang chờ, nên {pos} là hình mẫu của game.',
    'kind.left': 'Đã rời', 'kind.removed': 'Mảnh đã gỡ', allRemoved: 'Mọi mảnh của tranh này đã được gỡ.',
    picture: 'Tranh ghép của đề: {prompt}', linkTitle: 'Tranh đã ghép',
    rematch: 'Chơi lại', next: 'Tiếp', votes: '{votes}/{of} người muốn chơi lại. Còn {s} giây.', voted: 'Đang chờ người khác',
    download: 'Tải ảnh PNG', share: 'Chia sẻ liên kết', report: 'Báo cáo', block: 'Chặn người vẽ {pos}', blockTitle: 'Không muốn gặp lại?',
    blocked: 'Đã chặn. Hai người sẽ không được ghép với nhau nữa.',
    remove: 'Gỡ mảnh của tôi', removeAsk: 'Gỡ hẳn mảnh của bạn? Không hoàn tác được.',
    removeMore: 'Nét vẽ bị xóa ở mọi nơi, kể cả tranh đã ghép với nửa bạn cho lưu. PNG người khác đã tải thì không thu hồi được.',
    removeYes: 'Gỡ hẳn', removed: 'Đã gỡ mảnh của bạn. Ai mở liên kết cũng chỉ thấy khung trống.',
    reuse: 'Cho phép dùng lại nửa tranh của tôi',
    reuseWhy: 'Người chơi một mình có thể được ghép với nửa này, hiện ẩn danh. Bạn rút được bất cứ lúc nào từ trình duyệt này.',
    reuseDiff: 'Rút chỉ dừng việc dùng tiếp, tranh đã ghép giữ nguyên. Muốn xóa nét ở mọi nơi thì dùng "Gỡ mảnh của tôi".',
    halfSaved: 'Đã lưu nửa tranh của bạn.', halfWithdrawn: 'Đã rút. Nửa này không còn được dùng cho người mới.',
    noLink: 'Tranh này không có liên kết (chưa lưu được hoặc đang bị ẩn). Bạn vẫn tải ảnh về được.',
    reportTitle: 'Báo cáo tranh này', reportPiece: 'Mảnh nào', reportReason: 'Lý do', send: 'Gửi báo cáo',
    reported: 'Đã gửi báo cáo. Tranh được ẩn chờ xem lại.',
    'reason.sexual': 'Nội dung tình dục', 'reason.hate': 'Thù ghét', 'reason.harassment': 'Quấy rối', 'reason.personal_info': 'Thông tin cá nhân', 'reason.other': 'Lý do khác',
    'idle.cancelled': 'Đã hủy.', 'idle.replaced': 'Trò chơi đang mở ở tab khác. Muốn mời bạn cùng chơi thì dùng máy khác, trình duyệt khác hoặc cửa sổ riêng tư.',
    'idle.rematch_failed': 'Không đủ người chơi lại.',
    'idle.rematch_missed': 'Những người khác đã chơi tiếp.', 'idle.expired': 'Phòng đã hết hạn.',
    'error.version': 'Trò chơi vừa được cập nhật. Hãy tải lại trang.',
    'error.bad_message': 'Có lỗi khi gửi dữ liệu. Hãy tải lại trang.',
    'error.bad_op': 'Một nét chưa gửi được. Đang gửi lại.',
    'error.wrong_state': 'Lúc này không làm được việc đó.',
    'error.rate_limited': 'Bạn thao tác quá nhanh. Chờ một chút.',
    'error.not_allowed': 'Không gửi được liên kết, email hay số điện thoại.',
    'error.room_unavailable': 'Không vào được phòng này.',
    'error.bad_request': 'Yêu cầu không hợp lệ.', 'error.forbidden': 'Bạn không có quyền làm việc đó.',
    'error.not_found': 'Không tìm thấy tranh này.', 'error.network': 'Không kết nối được máy chủ. Hãy thử lại.',
    // Farm-specific error codes
    'error.wrong_phase': 'Không được làm trong giai đoạn này.',
    'error.not_your_tile': 'Ô này không thuộc về bạn.',
    'error.bad_tile': 'Ô không hợp lệ.',
    'error.tile_occupied': 'Ô đã bị chiếm.',
    'error.bad_crop': 'Cây trồng không hợp lệ.',
    'error.wrong_season': 'Không phù hợp với mùa này.',
    'error.already_harvested': 'Ô đã thu hoạch rồi.',
    'error.not_ready': 'Ô chưa sẵn sàng.',
    'error.cooldown': 'Vui lòng đợi trước khi tưới lại.',
    lost: 'Vòng chơi không còn nữa.', lastPicture: 'Xem bức tranh vừa rồi', useHere: 'Chơi ở tab này', reload: 'Tải lại',
    arcadeOpen: 'Trò chơi khác', arcadeTitle: 'Trò chơi tại máy',
  },
  en: {
    lang: 'Language', loading: 'Connecting...',
    reconnecting: 'Connection lost. Trying again...',
    lead: 'So everyone draws one piece, alone.',
    pitch: 'Everyone draws one piece of the same picture. You see it all when time is up.',
    pitchGuess: 'Players take turns drawing a word while the others type their guesses.',
    play: 'Join the pieces with strangers', playNow: 'Play now', invite: 'Invite friends to a room', noSignup: 'No signup.',
    pitchSolo: 'Solo version: you draw one half, the other is a sample from the game. You see it all when time is up.', playSolo: 'Draw now', soloPlay: 'Draw alone',
    soloExplain: 'This version is for one player, so the {pos} is a sample drawing from the game.', noLinkSolo: 'This picture is only on your device. Download it to keep it.',
    modeAsk: 'Choose a game', modePuzzle: 'Join the pieces',
    modeFarm: 'Farm', modeFarmWhy: 'Plant, water, harvest. 4 players growing a farm together.',
    openRoom: 'Join', badCode: 'A room code has 8 letters and digits. Please check it.',
    aloneHint: 'Friends need to open the link on another device, in another browser or in a private window.',
    leaveAsk: 'Leave this game?', stay: 'Stay', leavePuzzle: 'You cannot come back to this round.',
    leaveStrangers: 'You cannot come back to this game.', leavePrivate: 'While the room is open, the invite link lets you come back.',
    leftRoom: 'You left the room.', backToRoom: 'Back to the room', copyInvite: 'Copy invite link', inviteIs: 'Invite link: {link}',
    modeGuess: 'Draw & guess', playGuess: 'Draw & guess with strangers',
    searchingGuess: 'Looking for people to play with', needTwo: 'At least 2 people are needed. You will wait until someone joins.',
    lobbyCountGuess: '{count} of 8 are here', lobbyHostGuess: 'You are the host. At least 2 people are needed to start.',
    person: 'Player {n}', youShort: 'you', points: '{n} pts', turnOf: 'Turn {turn}/{turns}', yourTurn: 'You draw',
    pickWord: 'Pick a word to draw', choosing: '{who} is picking a word', drawThis: 'Your turn to draw: {word}',
    drawingNow: '{who} is drawing', maskSay: 'Letters per word: {n}', guessCanvas: 'The drawing in progress',
    sendGuess: 'Send', chatTitle: 'Chat & guess', chatInput: 'Message or answer', chatLog: 'Room messages',
    hintGuess: 'Guess or chat…', hintAside: 'Chat with those who know…', hintChat: 'Say something…', hintClosed: 'The room is closed',
    asideNote: 'Players still guessing will not see this.', asideTag: 'Only those who know the word', openedTag: 'Private among those who knew, shown now',
    nextHint: 'hint in {s} s', topicSay: 'Hint: {topic}.', letterSay: 'Letters shown: {list}.', voteCleared: 'Not enough players want a rematch yet. You are still in the room.',
    'topic.animal': 'Animal', 'topic.food': 'Food', 'topic.object': 'Object', 'topic.clothing': 'Clothing', 'topic.place': 'Place',
    'topic.nature': 'Nature', 'topic.job': 'Job', 'topic.activity': 'Activity', 'topic.vehicle': 'Vehicle',
    nameLabel: 'Name in private rooms', nameHint: 'Optional', badName: 'A name has up to {n} characters, none of them hidden.', twiceNote: 'With 2-3 players, everyone draws twice.', rightTag: '✓ Correct', closeTag: '≈ Close',
    newMessages: 'New messages ↓', chatOpen: 'Open the chat', chatClose: 'Close', pastTurn: 'Earlier turn',
    muteHint: 'Tap a name to hide them.', mutedNow: 'Hidden: {who}', muteLabel: 'Hide messages from {who}', mutedShort: 'hidden', mute: 'Hide messages', unmute: 'Show messages',
    personHint: 'Tap a name to hide or block.', personLabel: 'Hide or block {who}', blockWhy: 'Blocking means you are never matched with this person again, and hides their messages.',
    'react.0': 'Like', 'react.1': 'Funny', 'react.2': 'Wow', 'react.3': 'Love',
    close: 'close', youRight: 'You got it', saidRight: '{who} got it', saidClose: '{who} is close', saidWrong: '{who} guessed wrong',
    solvedCount: '{n} got it', nobodyYet: 'Nobody has it yet',
    'gstatus.drawing': 'drawing', 'gstatus.guessing': 'guessing', 'gstatus.solved': '\u2713 got it', 'gstatus.offline': 'offline', 'gstatus.left': 'left',
    playerLeft: '{who} left.', playerOffline: '{who} lost the connection.', playerJoined: '{who} joined.',
    noWord: 'No word was picked', youDrew: 'You drew.', drewBy: '{who} drew.', wordWas: 'The word was: {word}', resultCanvas: "This turn's drawing",
    ranking: 'Ranking', youWin: 'You came first!', wins: '{who} came first.', tie: 'Tie for first with {n} pts.',
    blockPlayer: 'Block', blockedShort: 'Blocked', blockedGuess: 'Blocked. You will not be matched with this person again.',
    saveLast: 'Save last drawing',
    home: 'Home', dismiss: 'Dismiss',
    searching: 'Looking for people to draw with', waitedFor: 'Waiting for {s} s',
    savedSoon: 'If nobody joins in {s} s you get a saved half (not a person who is online).',
    savedNow: 'Fetching a saved half for you (not a person who is online).',
    noSaved: 'No half has been saved yet, so you will wait for real people.',
    cancel: 'Cancel', you: 'You', waiting: 'Waiting', player: 'Player',
    lobby: 'Private room', roomCode: 'Room code', roomLink: 'Invite link', copy: 'Copy', copied: 'Link copied.',
    copyFailed: 'Could not copy. Select the link and copy it.',
    lobbyCount: '{count} of 4 are here', lobbyHost: 'You are the host. Start when at least 2 are here.',
    lobbyGuest: 'Waiting for the host to start.', lobbyExpires: 'Room expires in {time}', start: 'Start', leave: 'Leave room',
    found: 'Found {count} players', startsIn: 'Starting in {s}',
    seconds: 'sec', tenLeft: '10 seconds left.', timeUp: 'Time is up.',
    roundStart: 'Draw now. Prompt: {prompt}. Your piece: {pos}.',
    yourPiece: 'You: {pos}', canvas: 'Canvas for your piece. Draw with a mouse, pen or finger.',
    dashed: 'Dashed edges meet the other pieces',
    withSaved: 'Paired with a saved half', withSeed: 'Paired with a game sample',
    savedTag: 'Saved half', seedTag: 'Sample',
    'pos.2.0': 'left half', 'pos.2.1': 'right half', 'pos.3.0': 'top strip', 'pos.3.1': 'middle strip', 'pos.3.2': 'bottom strip',
    'pos.4.0': 'top left', 'pos.4.1': 'top right', 'pos.4.2': 'bottom left', 'pos.4.3': 'bottom right',
    colours: 'Colour', brushes: 'Brush size', brush: 'Brush {n}', eraser: 'Eraser', undo: 'Undo', clear: 'Clear',
    'color.1': 'Black', 'color.2': 'Red', 'color.3': 'Orange', 'color.4': 'Yellow', 'color.5': 'Green', 'color.6': 'Blue', 'color.7': 'Pink', 'color.8': 'Brown',
    done: 'I am done', notDone: 'Keep drawing', players: 'Players',
    'status.drawing': 'drawing', 'status.done': 'done', 'status.offline': 'disconnected', 'status.left': 'left',
    waitOthers: 'You are done. Waiting for the others.', closing: 'Time is up. Joining the pieces...',
    someoneLeft: 'Someone left. Keep drawing.',
    limit: 'No room for more strokes. Undo to free some.',
    byStrangers: 'Drawn by {count}.', yours: 'Yours is the {pos}.',
    savedExplain: 'Nobody else was waiting, so the {pos} is a saved drawing from an earlier player.',
    seedExplain: 'Nobody else was waiting, so the {pos} is a sample drawing from the game.',
    'kind.left': 'Left early', 'kind.removed': 'Piece removed', allRemoved: 'Every piece of this picture was removed.',
    picture: 'Joined picture for: {prompt}', linkTitle: 'A joined picture',
    rematch: 'Rematch', next: 'Next', votes: '{votes}/{of} want a rematch. {s} s left.', voted: 'Waiting for others',
    download: 'Download PNG', share: 'Share link', report: 'Report', block: 'Block who drew the {pos}', blockTitle: 'Rather not meet again?',
    blocked: 'Blocked. You two will not be matched again.',
    remove: 'Remove my piece', removeAsk: 'Remove your piece for good? This cannot be undone.',
    removeMore: 'The strokes are deleted everywhere, including pictures paired with your saved half. PNG files others downloaded cannot be recalled.',
    removeYes: 'Remove for good', removed: 'Your piece is removed. Anyone opening the link sees the blank.',
    reuse: 'Let my half be reused',
    reuseWhy: 'A player on their own may be paired with it, shown anonymously. You can withdraw it any time from this browser.',
    reuseDiff: 'Withdrawing only stops further use; pictures already made stay. To erase the strokes everywhere, use "Remove my piece".',
    halfSaved: 'Your half is saved.', halfWithdrawn: 'Withdrawn. It will not be used for anyone new.',
    noLink: 'This picture has no link (it could not be saved, or it is hidden). You can still download it.',
    reportTitle: 'Report this picture', reportPiece: 'Which piece', reportReason: 'Reason', send: 'Send report',
    reported: 'Report sent. The picture is hidden until reviewed.',
    'reason.sexual': 'Sexual content', 'reason.hate': 'Hate', 'reason.harassment': 'Harassment', 'reason.personal_info': 'Personal information', 'reason.other': 'Something else',
    'idle.cancelled': 'Cancelled.', 'idle.replaced': 'The game is open in another tab. To play with a friend, use another device, another browser or a private window.',
    'idle.rematch_failed': 'Not enough players for a rematch.',
    'idle.rematch_missed': 'The others played on.', 'idle.expired': 'The room has expired.',
    'error.version': 'The game was just updated. Please reload the page.',
    'error.bad_message': 'Something went wrong while sending. Please reload the page.',
    'error.bad_op': 'A stroke did not get through. Sending it again.',
    'error.wrong_state': 'That cannot be done right now.',
    'error.rate_limited': 'You are going too fast. Wait a moment.',
    'error.not_allowed': 'Links, email addresses and phone numbers cannot be sent.',
    'error.room_unavailable': 'You cannot join this room.',
    'error.bad_request': 'That request was not valid.', 'error.forbidden': 'You are not allowed to do that.',
    'error.not_found': 'This picture was not found.', 'error.network': 'Cannot reach the server. Please try again.',
    // Farm-specific error codes
    'error.wrong_phase': 'Cannot do that during this phase.',
    'error.not_your_tile': 'That tile is not yours.',
    'error.bad_tile': 'Invalid tile.',
    'error.tile_occupied': 'Tile is occupied.',
    'error.bad_crop': 'Invalid crop.',
    'error.wrong_season': 'Not the right season.',
    'error.already_harvested': 'Tile already harvested.',
    'error.not_ready': 'Crop not ready.',
    'error.cooldown': 'Please wait before watering again.',
    lost: 'That round no longer exists.', lastPicture: 'See the last picture', useHere: 'Play in this tab', reload: 'Reload',
    arcadeOpen: 'More games', arcadeTitle: 'Games on this device',
  },
};
for (const id of LANGS) Object.assign(STR[id], ESCAPE_TEXT[id], BLOCKS_TEXT[id], DUEL_TEXT[id], FARM_TEXT[id]);

const stored = () => { try { return localStorage.getItem('lang'); } catch { return null; } };

export function pickLang(saved, preferred = '') {
  if (LANGS.includes(saved)) return saved;
  return preferred.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

export let lang = pickLang(stored(), globalThis.navigator?.language);

export function t(key, params = {}) {
  return (STR[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, name) => {
    const v = params[name] ?? '';
    // Chỉ tham số `pos` là khóa: tên người chơi cũng có thể bắt đầu bằng '@'.
    return name === 'pos' && String(v).startsWith('@') ? t(v.slice(1)) : String(v);
  });
}

function fill(el) {
  const params = el.dataset.i18nParams ? JSON.parse(el.dataset.i18nParams) : {};
  if (el.dataset.i18n) {
    const text = t(el.dataset.i18n, params);
    if (el.textContent !== text) el.textContent = text;
  }
  if (el.dataset.i18nLabel) {
    const text = t(el.dataset.i18nLabel, params);
    el.setAttribute('aria-label', text);
    el.title = text;
  }
  if (el.dataset.i18nPlaceholder) el.placeholder = t(el.dataset.i18nPlaceholder, params);
}

// Gắn khóa chữ vào phần tử. Khóa rỗng là xóa chữ.
export function say(el, key, params, attr = 'i18n') {
  if (params) el.dataset.i18nParams = JSON.stringify(params);
  else delete el.dataset.i18nParams;
  if (key) el.dataset[attr] = key;
  else {
    delete el.dataset[attr];
    el.textContent = '';
  }
  fill(el);
}

export function translate(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n], [data-i18n-label], [data-i18n-placeholder]')) fill(el);
}

export function setLang(next) {
  lang = pickLang(next);
  try { localStorage.setItem('lang', lang); } catch { /* chế độ riêng tư */ }
  translate();
}
