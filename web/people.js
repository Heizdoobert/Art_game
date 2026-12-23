// Phần hai chế độ có trận nhiều lượt (guess.js, escape.js) dùng chung: khung chat duy nhất, dòng người chơi,
// ẩn tin và chặn, báo ai rời, co trang khi bàn phím điện thoại mở.
import { badge, createChat } from './chat.js';
import { say, t } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);

export function createPeople({ net, screen, notify, announce }) {
  let state = null; // `guess.state` hoặc `escape.state` của trận đang có
  let render = () => {}; // vẽ lại màn của chế độ đang có trận
  const blocked = new Set();

  // Biệt danh, hoặc "Người 3". Hai người trùng tên thì thêm số ghế.
  const person = (seat) => {
    const name = state?.players[seat]?.name;
    if (!name) return t('person', { n: seat + 1 });
    return state.players.some((p) => p.seat !== seat && p.name === name) ? `${name} (${seat + 1})` : name;
  };
  const chat = createChat({ net, announce, person, nameButton, onMute: () => render() });

  // Phòng bạn bè: nút bật/tắt. Phòng người lạ: mở hộp thoại ẩn tin hoặc chặn.
  function nameButton(el, seat) {
    el.dataset.mute = seat;
    el.setAttribute('aria-label', t(state.isPrivate ? 'muteLabel' : 'personLabel', { who: person(seat) }));
    if (state.isPrivate) el.setAttribute('aria-pressed', String(chat.muted(seat)));
    else el.setAttribute('aria-haspopup', 'dialog');
    el.onclick = () => onPerson(seat);
  }

  // Một dòng người chơi; chạm tên người khác để ẩn/hiện tin của họ.
  function item(p, detail) {
    const li = make('li');
    const own = p.seat === state.seat;
    const hidden = chat.muted(p.seat);
    Object.assign(li.dataset, { status: p.status });
    if (own) li.dataset.me = '';
    if (hidden) li.dataset.muted = '';
    const who = make(own ? 'span' : 'button', { className: 'who' });
    who.append(badge(p.seat), make('b', { textContent: person(p.seat) }));
    if (!own) {
      who.type = 'button';
      nameButton(who, p.seat);
    }
    li.append(who, make('span', { className: 'detail', textContent: [...detail, blocked.has(p.seat) ? t('blockedShort') : hidden && t('mutedShort')].filter(Boolean).join(' · ') }));
    return li;
  }

  // Chạm tên. Phòng bạn bè: ẩn/hiện tin ngay. Phòng người lạ: hỏi ẩn tin hay chặn, ở mọi pha.
  let chosen = null; // { seat, round }
  const dialog = $('#person');
  function onPerson(seat) {
    if (state.isPrivate) return chat.toggle(seat);
    chosen = { seat, round: state.round };
    $('#person-name').textContent = person(seat);
    say($('#person-mute'), chat.muted(seat) ? 'unmute' : 'mute');
    say($('#person-block'), blocked.has(seat) ? 'blockedShort' : 'blockPlayer');
    $('#person-block').disabled = blocked.has(seat);
    dialog.returnValue = '';
    dialog.showModal();
  }
  dialog.onclose = () => {
    if (!state || !chosen) return;
    const { seat, round } = chosen;
    if (dialog.returnValue === 'block' && net.send({ t: 'guess.block', round, seat })) {
      blocked.add(seat);
      notify('blockedGuess');
      if (chat.muted(seat)) render();
      else chat.toggle(seat);
    } else if (dialog.returnValue === 'mute') chat.toggle(seat);
    // Nút tên có thể đã được vẽ lại trong lúc hộp thoại mở.
    if (document.activeElement === document.body || dialog.contains(document.activeElement)) $(`.screen-${screen()} [data-mute="${seat}"]`)?.focus({ preventScroll: true });
  };

  // Vẽ lại danh sách mà không làm mất focus bàn phím.
  function fill(list, items) {
    const seat = list.contains(document.activeElement) && document.activeElement.dataset.mute;
    list.replaceChildren(...items);
    if (seat) list.querySelector(`[data-mute="${seat}"]`)?.focus({ preventScroll: true });
  }

  // Ai vừa rời hay mất kết nối; server có thể báo qua `*.players` hoặc gộp vào `*.state`.
  function presence(before) {
    const was = (seat) => before.find((p) => p.seat === seat)?.status;
    const gone = state.players.find((p) => p.status === 'left' && was(p.seat) !== 'left');
    const dropped = state.players.find((p) => p.status === 'offline' && was(p.seat) !== 'offline');
    const joined = state.players.find((p) => p.status !== 'left' && [undefined, 'left'].includes(was(p.seat)));
    if (gone) notify('playerLeft', { ms: 5000, params: { who: person(gone.seat) } });
    else if (dropped) notify('playerOffline', { ms: 5000, params: { who: person(dropped.seat) } });
    else if (joined) notify('playerJoined', { ms: 5000, params: { who: person(joined.seat) } });
  }

  // Bàn phím điện thoại che phần dưới: co trang theo phần còn nhìn thấy, để khung chat và ô nhập cùng hiện.
  function fitViewport() {
    const on = Boolean(state);
    const height = window.visualViewport?.height ?? innerHeight;
    // Màn đoán luôn gọn khi thấp; màn khác chỉ gọn khi đang gõ.
    const short = on && height < 520 && (screen() === 'gwatch' || chat.typing);
    document.body.toggleAttribute('data-match', on);
    document.body.toggleAttribute('data-short', short);
    if (!on) return document.documentElement.style.removeProperty('--vvh');
    document.documentElement.style.setProperty('--vvh', `${height}px`);
    scrollTo(0, 0);
  }
  window.visualViewport?.addEventListener('resize', fitViewport);
  $('#g-input').addEventListener('focus', fitViewport);
  // Chờ cú chạm xong rồi mới dựng lại bố cục, kẻo nút vừa bấm chạy đi chỗ khác.
  $('#g-input').addEventListener('blur', () => setTimeout(fitViewport, 250));

  return {
    chat, person, item, fill, presence, fitViewport,
    // Chế độ đang có trận đưa trạng thái mới vào. Gọi sau show(), vì show() cho chế độ kia rời trận.
    use(next, draw) {
      state = next;
      render = draw;
    },
    newMatch() {
      chat.reset();
      blocked.clear();
    },
    leave() {
      state = null;
      dialog.close();
      chat.reset();
      fitViewport();
    },
  };
}
