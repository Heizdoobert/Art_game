// Màn reveal và trang link: tranh, tải PNG, chia sẻ, báo cáo, chặn, gỡ mảnh, lưu và rút nửa.
import { GAME_NAME } from '../shared/config.js';
import { LAYOUTS } from '../shared/layouts.js';
import { REPORT_REASONS } from '../shared/protocol.js';
import { say, lang, t } from './i18n.js';
import { SOLO, api } from './net.js';
import { showPicture, toPng } from './reveal.js';

const $ = (sel) => document.querySelector(sel);

export function createPictureView({ notify }) {
  let message = null; // message `reveal` đang hiện
  let full = null; // canvas tranh liền
  let hasLink = false;
  let removedNow = false;

  const url = () => `${location.origin}/p/${message.round}`;
  const promptText = () => message.prompt[lang];
  const pos = (seat) => `@pos.${message.layout}.${seat}`;
  const fail = (code) => notify(`error.${code}`, { tone: 'error' });

  function renderPrompt() {
    if (!message) return;
    const el = $('#rv-prompt');
    el.textContent = promptText();
    el.classList.toggle('long', el.textContent.length > 36);
    $('#rv-pic').setAttribute('aria-label', t('picture', { prompt: promptText() }));
  }

  function renderActions() {
    const { layout, seat, half, pieces } = message;
    const allGone = pieces.every((p) => p.kind === 'removed');
    const mine = seat === null ? null : pieces[seat];
    const linked = hasLink && !allGone;

    const other = pieces.find((p) => p.kind === 'saved' || p.kind === 'seed');
    $('#rv-tag').hidden = !other;
    if (other) say($('#rv-tag'), other.kind === 'seed' ? 'seedTag' : 'savedTag');
    $('#rv-partner').hidden = !other;
    if (other) say($('#rv-partner'), SOLO ? 'soloExplain' : `${other.kind}Explain`, { pos: pos(other.seat) });

    $('#rv-gone').hidden = !allGone;
    $('#rv-by').hidden = !!other; // vòng có nửa đã lưu thì câu giải thích ở trên là đủ
    say($('#rv-by'), 'byStrangers', { count: layout });
    $('#rv-mine').hidden = seat === null;
    if (seat !== null) say($('#rv-mine'), 'yours', { pos: pos(seat) });

    $('#rv-download').hidden = allGone;
    $('#rv-share').hidden = !linked;
    $('#rv-link').hidden = true;
    $('#rv-report').hidden = !linked;
    $('#rv-nolink').hidden = hasLink || allGone;
    $('#rv-remove').hidden = !hasLink || !mine || mine.kind === 'removed';

    const reuse = hasLink && layout === 2 && half !== 'none' && mine?.kind !== 'removed';
    $('#rv-reuse').hidden = !reuse;
    $('#rv-half').checked = half === 'saved';

    const others = hasLink && seat !== null
      ? pieces.filter((p) => p.seat !== seat && !['seed', 'removed'].includes(p.kind))
      : [];
    $('#rv-blocks').hidden = !others.length;
    $('#rv-block-list').replaceChildren(...others.map((p) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn quiet block' });
      say(b, 'block', { pos: pos(p.seat) });
      b.onclick = async () => {
        const id = message.round;
        try {
          await api('POST', `${id}/block`, { seat: p.seat });
          b.disabled = true;
          notify('blocked');
        } catch (code) { fail(code); }
      };
      return b;
    }));
  }

  // Server không báo tranh có lưu được không, nên hỏi thử link.
  async function probe() {
    const { round } = message;
    try {
      await api('GET', round);
      if (message.round === round) hasLink = true;
    } catch (code) {
      if (message.round !== round) return;
      hasLink = code !== 'not_found'; // lỗi tạm thời thì cứ để nút, bấm sẽ báo lỗi
    }
    renderActions();
  }

  function show(next, { animate = false, linked = null } = {}) {
    const same = message?.round === next.round;
    const unchanged = same && JSON.stringify(message.pieces) === JSON.stringify(next.pieces);
    if (!same) {
      hasLink = false;
      removedNow = false;
    }
    message = next;
    if (linked !== null) hasLink = linked;
    renderPrompt();
    // Nối lại không phát lại hiệu ứng.
    if (!unchanged) full = showPicture($('#rv-pic'), next, { animate: animate && !same });
    renderActions();
    if (linked === null) probe();
  }

  async function reload() {
    try { show(await api('GET', message.round), { linked: true }); } catch (code) { fail(code); }
  }

  $('#rv-download').onclick = async () => {
    const blob = await toPng(full);
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${GAME_NAME.toLowerCase().replaceAll(' ', '-')}-${message.round}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  $('#rv-share').onclick = async () => {
    if (navigator.share) {
      try { return await navigator.share({ url: url(), title: GAME_NAME, text: promptText() }); } catch (e) { if (e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url());
      notify('copied');
    } catch {
      const input = $('#rv-link');
      input.hidden = false;
      input.value = url();
      input.select();
      notify('copyFailed', { tone: 'error' });
    }
  };

  $('#rv-report').onclick = () => {
    const options = (select, list) => select.replaceChildren(...list.map(([value, key]) => {
      const o = Object.assign(document.createElement('option'), { value });
      say(o, key);
      return o;
    }));
    options($('#report-seat'), LAYOUTS[message.layout].pieces.map((_, i) => [i, `pos.${message.layout}.${i}`]));
    options($('#report-reason'), REPORT_REASONS.map((r) => [r, `reason.${r}`]));
    const dialog = $('#report');
    dialog.returnValue = '';
    dialog.showModal();
  };

  $('#report').onclose = async () => {
    if ($('#report').returnValue !== 'yes') return;
    try {
      await api('POST', `${message.round}/report`, { seat: Number($('#report-seat').value), reason: $('#report-reason').value });
      hasLink = false;
      renderActions();
      notify('reported');
    } catch (code) { fail(code); }
  };

  $('#rv-remove').onclick = () => {
    const dialog = $('#confirm');
    dialog.returnValue = '';
    dialog.showModal();
    $('#confirm-no').focus();
  };

  $('#confirm').onclose = async () => {
    if ($('#confirm').returnValue !== 'yes') return;
    try {
      await api('DELETE', `${message.round}/piece`);
      removedNow = true;
      await reload();
      notify('removed');
    } catch (code) { fail(code); }
  };

  $('#rv-half').onchange = async (e) => {
    const box = e.target;
    const save = box.checked;
    box.disabled = true;
    try {
      await api(save ? 'POST' : 'DELETE', `${message.round}/saved-half`);
      message = { ...message, half: save ? 'saved' : 'can_save' };
      notify(save ? 'halfSaved' : 'halfWithdrawn');
    } catch (code) {
      box.checked = !save;
      fail(code);
    }
    box.disabled = false;
  };

  return {
    show,
    renderPrompt,
    get round() { return message?.round ?? null; },
    get removedNow() { return removedNow; },
  };
}
