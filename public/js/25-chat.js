// 함께 보기 섹션(주인 쪽 채팅, 24-together.js 다음): 넓은 화면은 왼쪽 목록 칸 아래에 붙고(위 경계를 끌어 높이 — pref.chatH), 목록이 접혔거나 좁으면 아래 시트.
// 처음부터 펼침 · 접은 상태만 pref.chatFolded. 읽지 않은 글(보는 사람이 쓴 것)은 머리 숫자 · 머리줄 알약 「💬 보낸 사람: 글 (N)」 · 탭 제목에 —
// 섹션이 보이고 맨 아래까지 봤을 때만 읽음. 공유가 바뀌면(startedAt) · 꺼지면 글 · cs · 읽지 않은 수를 모두 비운다(앞 공유의 글이 남던 버그)
let chatMsgs = [], chatCs = 0, chatUnread = 0, chatLast = null, chatGen = null, chatOnNow = true;
const CHAT_MIN = 160;
const chatList = () => $('#tg-chat-list');
const chatAtBottom = () => { const ul = chatList(); return !ul.children?.length || ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30; };
const chatShown = () => !$('#tg-chat').hidden && !pref.chatFolded && !document.hidden && getComputedStyle($('#tg-chat')).display !== 'none';
const chatTime = (at) => (Number.isFinite(at) ? new Date(at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false }) : '');

// 24-together.js 가 presence 답을 받을 때마다(r = null 이면 거둠). gen: 지금 공유(startedAt) — 바뀌면 처음부터
function chatFeed(r, gen) {
  if (!r || gen !== chatGen) chatReset();
  chatGen = r ? gen : null;
  $('#tg-chat').hidden = !r;
  document.body.classList.toggle('tg-on', Boolean(r));
  if (!r) return chatPaint();
  chatOnNow = r.chatOn;
  let added = 0;
  for (const m of r.chat ?? []) if (Number.isInteger(m.n) && m.n > chatCs) {
    chatMsgs.push(m); chatCs = m.n; added++;
    if (m.who !== 'owner') { chatUnread++; chatLast = m; } // 내가 쓴 글은 읽은 것
  }
  if (chatMsgs.length > 50) chatMsgs.splice(0, chatMsgs.length - 50);
  $('#tg-chat-title').textContent = t('{n} viewing now', { n: share?.viewers ?? 0 });
  chatRender(added);
}
tgChat = chatFeed; tgChatCs = () => chatCs;
function chatReset() {
  chatMsgs = []; chatCs = 0; chatUnread = 0; chatLast = null;
  chatList().textContent = '';
}
// 글 줄: 보낸 사람(굵게 · 주인은 강조색 + ✓) · 시각 · 본문 — 글자로만. 맨 아래에 있었으면 따라 내려감
function chatRender(added) {
  const ul = chatList(), stick = chatAtBottom();
  if (added || !ul.children?.length) {
    ul.textContent = '';
    for (const m of chatMsgs) {
      const li = document.createElement('li');
      const who = document.createElement('b');
      if (m.who === 'owner') who.className = 'own'; // 서버가 owner 로 준 것만(닉네임 흉내 막기)
      who.textContent = tgNameM(m.who);
      const when = document.createElement('time');
      when.textContent = chatTime(m.at);
      const txt = document.createElement('p');
      txt.textContent = m.text;
      li.append(who, when, txt);
      ul.append(li);
    }
    if (stick) ul.scrollTop = ul.scrollHeight;
  }
  $('#tg-chat-empty').hidden = chatMsgs.length > 0;
  $('#tg-chat-form').hidden = !chatOnNow;
  $('#tg-chat-note').hidden = chatOnNow;
  chatPaint();
}
// 읽음 확인 → 머리 숫자 · 「새 글 N개 ↓」 · 머리줄 알약 · 탭 제목 · 접힘 · 높이
function chatPaint() {
  if (chatShown() && chatAtBottom()) chatUnread = 0;
  const folded = Boolean(pref.chatFolded), n = chatUnread, live = !$('#tg-chat').hidden;
  $('#tg-chat').classList.toggle('folded', folded);
  document.body.classList.toggle('tg-folded', folded);
  $('#tg-chat-head').setAttribute('aria-expanded', String(!folded));
  $('#tg-chat-n').hidden = !n;
  $('#tg-chat-n').textContent = n > 99 ? '99+' : String(n);
  $('#tg-chat-new').hidden = !n || folded;
  $('#tg-chat-new').textContent = t('{n} new ↓', { n });
  const pill = $('#tg-pill'), was = pill.dataset.n;
  pill.hidden = !live || !n || !chatLast;
  if (!pill.hidden) {
    $('#tg-pill-t').textContent = `${tgNameM(chatLast.who)}: ${chatLast.text}`;
    $('#tg-pill-n').textContent = n > 99 ? '99+' : String(n);
    pill.setAttribute('aria-label', t('Unread chat: {n}', { n }));
    if (was !== String(n)) { pill.classList.remove('flash'); void pill.offsetWidth; pill.classList.add('flash'); clearTimeout(chatPaint.flash); chatPaint.flash = setTimeout(() => pill.classList.remove('flash'), 1600); } // 새 글이 오면 잠깐 강조
  }
  pill.dataset.n = pill.hidden ? '' : String(n);
  if (typeof paintTitle === 'function') { titleChat = live ? n : 0; paintTitle(); }
  chatHeight();
}
// 높이(넓은 화면 목록 칸 아래일 때만 쓰임): 저장값 → 없으면 칸의 40%(최소 220), 칸 높이 - 160 을 넘지 않게
function chatHeight(h = pref.chatH) {
  const col = innerHeight - ($('header').getBoundingClientRect?.().height || 60);
  const want = Number.isFinite(h) ? h : Math.max(220, col * 0.4);
  const v = Math.round(Math.min(Math.max(want, CHAT_MIN), Math.max(CHAT_MIN, col - 160)));
  document.body.style.setProperty('--tgh', `${v}px`);
  return v;
}
function chatOpen(open) {
  pref.chatFolded = !open; savePref();
  if (open) { const ul = chatList(); ul.scrollTop = ul.scrollHeight; }
  chatPaint();
}
$('#tg-chat-head').addEventListener('click', () => chatOpen(Boolean(pref.chatFolded)));
$('#tg-pill').addEventListener('click', () => { chatOpen(true); $('#tg-chat-in').focus(); });
$('#tg-chat-new').addEventListener('click', () => { const ul = chatList(); ul.scrollTop = ul.scrollHeight; chatPaint(); });
chatList().addEventListener('scroll', () => { if (chatUnread && chatAtBottom()) chatPaint(); });
document.addEventListener('visibilitychange', () => { if (chatUnread) chatPaint(); }); // 다른 탭에 있던 동안 온 글은 돌아와서 볼 때 읽음
addEventListener('resize', () => chatHeight());
// 위 경계 끌기 · ↑↓(24px) — 놓으면 pref.chatH 에 기억
$('#tg-chat-grip').addEventListener('pointerdown', (e) => {
  const y0 = e.clientY, h0 = chatHeight();
  const move = (ev) => chatHeight(h0 + y0 - ev.clientY);
  const up = (ev) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); pref.chatH = chatHeight(h0 + y0 - ev.clientY); savePref(); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
  e.preventDefault();
});
$('#tg-chat-grip').addEventListener('keydown', (e) => {
  const d = { ArrowUp: 24, ArrowDown: -24 }[e.key];
  if (!d) return;
  pref.chatH = chatHeight(chatHeight() + d); savePref();
  e.preventDefault();
});
// 남은 글자 수(120 — 서버와 같은 셈: 글자 단위) · Enter(폼 보내기)
$('#tg-chat-in').addEventListener('input', () => { $('#tg-chat-left').textContent = String(120 - [...$('#tg-chat-in').value].length); });
$('#tg-chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#tg-chat-in').value.trim();
  if (!text) return;
  try { await api('/api/share/chat', { text }); $('#tg-chat-in').value = ''; $('#tg-chat-left').textContent = '120'; clearTimeout(tgTimer); tgTick(); } catch (err) { toast(shareErr(err).error); }
});
