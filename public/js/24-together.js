// 함께 보기 · 주인 쪽(대시보드 보기 공유에서 「함께 보기(위치 · 채팅)」를 켰을 때만): 2초마다 내가 연 세션(key · 없으면 null)을 알리고
// 보는 사람들의 위치 · 새 채팅을 받는다(/api/share/presence — key ↔ 원격 id · 잠긴 세션 거르기는 서버 lib/share-api.mjs). 위치는 목록 카드 · 조직도 노드
// 오른쪽 위에 이름 동그라미(겹치면 +N · 마우스를 올리면 이름), 채팅은 오른쪽 아래 창(주인은 「공유한 사람」으로 씀). 글 · 이름은 모두 글자로만.
// 공유 창의 「내보내기」 목록 · 함께 보기 켜기 · 채팅 끄기도 여기. (0.1.20 의 마우스 커서는 걷어 냈다 — 2026-12-02 사용자 판단)
let tgTimer = 0, tgViewsM = [], tgCsM = 0, tgUnreadM = 0, tgBelowM = 0; // 채팅 창은 처음부터 펼침 — 접은 상태만 pref.chatFolded(이 브라우저)
const tgMsgsM = [];
const tgActive = () => Boolean(share?.on && share.kind === 'dash' && share.together && shareLeftMs() > 0); // 만료가 지났으면 묻지 않음(22-share.js 의 남은 시간)
const tgNameM = (w) => (w === 'owner' ? `${t('Sharer')} ✓` : w?.name ?? t('Anonymous {n}', { n: w?.anon ?? '?' })); // 주인 ✓ 모양은 서버가 owner 로 준 것만(닉네임 흉내 막기)
const tgToneM = (s) => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7) % 6;

async function tgTick() {
  if (tgActive()) {
    try {
      const r = JSON.parse(await api('/api/share/presence', { s: selected ?? null, cs: tgCsM }));
      tgShow(r);
    } catch { tgShow(null); if (share) share.together = false; } // 실패(공유 만료 · 꺼짐 — 409)면 멈춘다(공유 창을 열면 다시)
  } else if (tgViewsM.length || !$('#tg-chat').hidden) tgShow(null);
  clearTimeout(tgTimer);
  tgTimer = setTimeout(tgTick, 2000);
}
tgTimer = setTimeout(tgTick, 2000);

// 받은 것 그리기: null 이면 거둠
function tgShow(r) {
  tgViewsM = r?.views ?? [];
  $('#tg-chat').hidden = !r;
  if (r) {
    let added = 0;
    for (const m of r.chat ?? []) if (Number.isInteger(m.n) && m.n > tgCsM) { tgMsgsM.push(m); tgCsM = m.n; added++; }
    if (tgMsgsM.length > 50) tgMsgsM.splice(0, tgMsgsM.length - 50);
    if (pref.chatFolded) tgUnreadM += added; // 접혀 있으면 단추에 새 글 개수
    $('#tg-chat-title').textContent = t('Chat · {n} viewing', { n: share?.viewers ?? 0 });
    tgChatM(r.chatOn, added);
    tgFoldM();
  }
  tgPaint();
}
// 이름 동그라미: 목록 카드(HTML)와 조직도 노드(SVG — #viewport 와 같은 변환을 따라가는 #views-g)
function tgDot(v, svg) {
  const name = tgNameM(v.who), own = v.who === 'owner', cls = `tg-vw c${tgToneM(name)}${own ? ' own' : ''}`, ini = own ? '✓' : [...name][0] ?? '?';
  if (svg) return `<g class="${cls}"><title>${esc(name)}</title><circle r="8"/><text y="3.5" text-anchor="middle">${esc(ini)}</text></g>`;
  const d = document.createElement('span');
  d.className = cls;
  d.textContent = ini;
  d.title = name;
  return d;
}
function tgPaint() {
  const groups = new Map();
  for (const v of tgViewsM) { if (!groups.has(v.s)) groups.set(v.s, []); groups.get(v.s).push(v); }
  tgCards.disconnect(); // 내가 붙이는 것으로 목록 감시가 다시 불리지 않게
  for (const card of $('#list').querySelectorAll('.card[data-key]')) {
    card.querySelector('.tg-vws')?.remove();
    const vs = groups.get(card.dataset.key);
    if (!vs?.length) continue;
    const box = document.createElement('span');
    box.className = 'tg-vws';
    for (const v of vs.slice(0, 3)) box.append(tgDot(v));
    if (vs.length > 3) { const more = document.createElement('span'); more.className = 'tg-vw more'; more.textContent = `+${vs.length - 3}`; more.title = vs.slice(3).map((v) => tgNameM(v.who)).join(', '); box.append(more); }
    card.append(box);
  }
  tgCards.observe($('#list'), { childList: true, subtree: true });
  let svg = '';
  for (const g of $('#viewport').querySelectorAll('.node[data-key]')) {
    const vs = groups.get(g.dataset.key);
    if (!vs?.length) continue;
    const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute('transform') ?? ''), w = +(g.querySelector('rect')?.getAttribute('width') ?? 0);
    if (!m) continue;
    vs.slice(0, 3).forEach((v, i) => { svg += `<g transform="translate(${+m[1] + w - 10 - i * 16},${+m[2]})">${tgDot(v, true)}</g>`; });
    if (vs.length > 3) svg += `<g transform="translate(${+m[1] + w - 10 - 48},${+m[2]})"><g class="tg-vw more"><circle r="8"/><text y="3.5" text-anchor="middle">+${vs.length - 3}</text></g></g>`;
  }
  $('#views-g').innerHTML = svg;
}
// 목록이 다시 그려지면 동그라미를 다시 붙이고, 조직도가 움직이면(끌기 · 확대) 같은 변환을 따라간다
const tgCards = new MutationObserver(() => tgPaint());
tgCards.observe($('#list'), { childList: true, subtree: true });
new MutationObserver(() => { $('#views-g').setAttribute('transform', $('#viewport').getAttribute('transform') ?? ''); tgPaint(); }).observe($('#viewport'), { attributes: true, attributeFilter: ['transform'], childList: true });

// 채팅 창(주인): 최근 글(보낸 사람 · 시각 · 본문 — 글자로만) · 입력 칸(채팅을 끄면 「채팅이 꺼져 있어요」).
// 새 글이 오면 맨 아래로 — 위로 올려 읽는 중이면 붙잡지 않고 「새 글 N개 ↓」
const tgTimeM = (at) => (Number.isFinite(at) ? new Date(at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
function tgChatM(on, added = 0) {
  const ul = $('#tg-chat-list');
  const atBottom = !ul.children?.length || ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30;
  if (added || !ul.children?.length) {
    ul.textContent = '';
    for (const m of tgMsgsM) {
      const li = document.createElement('li');
      const who = document.createElement('b');
      if (m.who === 'owner') who.className = 'own'; // 주인 글만 다른 모양
      who.textContent = tgNameM(m.who);
      const txt = document.createElement('span');
      txt.className = 'tg-tx';
      txt.textContent = m.text;
      const when = document.createElement('time');
      when.textContent = tgTimeM(m.at);
      li.append(who, txt, when);
      ul.append(li);
    }
    if (atBottom) { ul.scrollTop = ul.scrollHeight; tgBelowM = 0; } else tgBelowM += added;
  }
  $('#tg-chat-new').hidden = !tgBelowM;
  $('#tg-chat-new').textContent = t('{n} new ↓', { n: tgBelowM });
  $('#tg-chat-form').hidden = !on;
  $('#tg-chat-note').hidden = on;
}
// 접기 · 펴기: 접으면 「채팅」 단추(새 글 개수), 펴면 창 — 접은 상태는 pref.chatFolded(이 브라우저)
function tgFoldM() {
  const folded = Boolean(pref.chatFolded);
  if (!folded) tgUnreadM = 0;
  $('#tg-chat-panel').hidden = folded;
  $('#tg-chat-btn').hidden = !folded;
  $('#tg-chat-btn').setAttribute('aria-expanded', String(!folded));
  $('#tg-chat-dot').hidden = !tgUnreadM;
  $('#tg-chat-dot').textContent = tgUnreadM > 99 ? '99+' : String(tgUnreadM);
}
$('#tg-chat-btn').addEventListener('click', () => { pref.chatFolded = false; savePref(); tgFoldM(); const ul = $('#tg-chat-list'); ul.scrollTop = ul.scrollHeight; });
$('#tg-chat-fold').addEventListener('click', () => { pref.chatFolded = true; savePref(); tgFoldM(); });
$('#tg-chat-new').addEventListener('click', () => { const ul = $('#tg-chat-list'); ul.scrollTop = ul.scrollHeight; tgBelowM = 0; $('#tg-chat-new').hidden = true; });
$('#tg-chat-list').addEventListener('scroll', () => { const ul = $('#tg-chat-list'); if (ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30) { tgBelowM = 0; $('#tg-chat-new').hidden = true; } });
// 남은 글자 수(120 — 서버와 같은 셈: 글자 단위)
$('#tg-chat-in').addEventListener('input', () => { $('#tg-chat-left').textContent = String(120 - [...$('#tg-chat-in').value].length); });
$('#tg-chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#tg-chat-in').value.trim();
  if (!text) return;
  try { await api('/api/share/chat', { text }); $('#tg-chat-in').value = ''; $('#tg-chat-left').textContent = '120'; clearTimeout(tgTimer); tgTick(); } catch (err) { toast(shareErr(err).error); }
});

// 공유 창: 내보내기 목록(모든 공유) · 커서 함께 보기 켜기/끄기 · 내 화면에서 숨기기(대시보드 보기만) — 22-share.js 가 켜진 화면을 그릴 때 부른다
function renderTgCtl() {
  const list = share?.viewerList ?? [];
  $('#shd-kick').innerHTML = '';
  for (const v of list) {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button type="button" class="ghost"></button>';
    li.querySelector('span').textContent = v.kind === 'email' ? v.name : v.kind === 'anon' ? t('Anonymous {n}', { n: v.anon }) : v.name;
    li.querySelector('button').textContent = t('Remove viewer');
    li.querySelector('button').dataset.h = v.h;
    $('#shd-kick').append(li);
  }
  $('#shd-kick-pin-row').hidden = !list.length || share?.mode !== 'pin'; // 링크 + PIN 만 — PIN 이 같으면 다른 곳에서 다시 들어올 수 있어서
  $('#shd-tg').hidden = share?.kind !== 'dash';
  $('#shd-tg-on').checked = Boolean(share?.together);
  $('#shd-chat-off').checked = share?.chatOn === false;
  $('#shd-chat-off').disabled = !share?.together;
}
window.onShareRender = renderTgCtl;
$('#shd-kick').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-h]');
  if (!b) return;
  const newPin = share?.mode === 'pin' && $('#shd-kick-pin').checked;
  try {
    share = { ...JSON.parse(await api('/api/share/kick', { h: b.dataset.h, newPin })), cloudflared: share?.cloudflared, fetchedAt: Date.now() };
    // 실제로 막히는 범위만큼만 말한다: 같은 곳(IP) 10분 · PIN 이 같으면 다른 곳에서 다시 들어올 수 있음
    const invite = share?.mode === 'invite';
    toast(invite ? t('Removed — that email can\'t come back until this share ends') : newPin ? t('Removed — same place (IP) blocked for 10 min · new PIN issued, send it to the others again') : t('Removed — same place (IP) blocked for 10 min · with the same PIN they can come back from elsewhere'));
    renderShareDlg();
  } catch (err) { toast(shareErr(err).error); }
});
$('#shd-tg-on').addEventListener('change', async (e) => {
  try { share = { ...JSON.parse(await api('/api/share/together', { on: e.target.checked })), cloudflared: share?.cloudflared, fetchedAt: Date.now() }; } catch (err) { toast(shareErr(err).error); }
  renderTgCtl();
  if (share?.together) { clearTimeout(tgTimer); tgTick(); } else tgShow(null); // 켜자마자 주고받기 · 끄면 동그라미 · 채팅 창을 거둠
});
$('#shd-chat-off').addEventListener('change', async (e) => {
  try { share = { ...JSON.parse(await api('/api/share/chat-off', { off: e.target.checked })), cloudflared: share?.cloudflared, fetchedAt: Date.now() }; } catch (err) { toast(shareErr(err).error); }
  renderTgCtl();
});
