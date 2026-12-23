// Chữ của XO và caro (docs/local-games.md), i18n.js gộp vào STR.
export const DUEL_TEXT = {
  vi: {
    'duelName.xo': 'XO', 'duelName.caro': 'Caro',
    'duelWhy.xo': 'Sân 3x3, đủ 3 quân thẳng hàng là thắng.',
    'duelWhy.caro': 'Sân 15x15, đủ 5 quân trở lên là thắng, trừ khi bị chặn cả hai đầu.',
    duelMode: 'Kiểu chơi', duelBot: 'Đấu máy', duelPair: '2 người', duelNew: 'Ván mới', duelBack: 'Quay lại',
    duelPlace: 'Đặt quân', duelBoard: 'Sân {game}. Dùng phím mũi tên để chọn ô, Enter để đặt.',
    duelCell: 'Hàng {row}, cột {col}: {what}', duelEmpty: 'trống', duelPicked: 'đang chọn',
    duelWinCell: 'thuộc chuỗi thắng', duelLastCell: 'nước vừa đánh',
    duelTurn: 'Lượt của {mark}', duelYou: 'Lượt của bạn (X)', duelThinking: 'Máy đang nghĩ…',
    duelWin: '{mark} thắng!', duelYouWin: 'Bạn thắng!', duelBotWin: 'Máy thắng.', duelDraw: 'Hòa.',
    duelMoved: '{mark} vào hàng {row}, cột {col}. {status}',
    duelChosen: 'Đã chọn hàng {row}, cột {col}. Chạm lần nữa để đặt.',
  },
  en: {
    'duelName.xo': 'Tic-tac-toe', 'duelName.caro': 'Caro',
    'duelWhy.xo': '3x3 board. Three in a row wins.',
    'duelWhy.caro': '15x15 board. Five or more in a row wins, unless both ends are blocked.',
    duelMode: 'Opponent', duelBot: 'Vs computer', duelPair: '2 players', duelNew: 'New game', duelBack: 'Back',
    duelPlace: 'Place', duelBoard: '{game} board. Use the arrow keys to pick a cell, Enter to place.',
    duelCell: 'Row {row}, column {col}: {what}', duelEmpty: 'empty', duelPicked: 'selected',
    duelWinCell: 'part of the winning line', duelLastCell: 'last move',
    duelTurn: '{mark} to play', duelYou: 'Your turn (X)', duelThinking: 'Computer is thinking…',
    duelWin: '{mark} wins!', duelYouWin: 'You win!', duelBotWin: 'The computer wins.', duelDraw: 'Draw.',
    duelMoved: '{mark} to row {row}, column {col}. {status}',
    duelChosen: 'Row {row}, column {col} selected. Tap again to place.',
  },
};
