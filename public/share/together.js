// 대시보드 보기 공유의 「함께 보기」(dash.js · wide.js · org.js 다음에 불러옴): 주인이 공유 창에서 켰을 때만(피드 머리의 together).
// 보는 위치: 지금 연 세션(불투명 id · 없으면 null)을 바뀔 때 + 10초마다 POST ./presence { s } — 피드를 받을 때마다 확인(따로 타이머 없음).
// 받은 위치는 조직도 노드 · 왼쪽 카드 · 휴대폰 목록 카드 오른쪽 위에 이름 동그라미(겹치면 +N, 마우스를 올리면 이름). 채팅은 위치와 상관없이 늘 —
// 피드에 &cs=<마지막 글 번호> 를 붙여 그 뒤 글만 받고, 쓰기는 POST ./chat { text }. 글 · 이름은 모두 글자로만(esc · textContent)
let tgOn = false, tgCs = 0, tgSentS, tgSentAt = 0, tgViews = [], tgPin = true, tgUnread = 0, tgBelow = 0;
// 채팅 창은 처음부터 펼침 — 접은 상태만 이 브라우저에 기억(저장이 막히면 펼친 채)
const TG_FOLD = 'ad-share-chat-folded';
let tgFolded = (() => { try { return localStorage.getItem(TG_FOLD) === '1'; } catch { return false; } })();
const tgMsgs = [];
window.togetherQ = () => (tgOn ? `&cs=${tgCs}` : ''); // share.js 의 첫 폴링은 이 파일보다 먼저 돌아서 window 에(없으면 빈 글)
const tgName = (w) => (w === 'owner' ? `${t('Sharer')} ✓` : w?.name ?? t('Anonymous {n}', { n: w?.anon ?? '?' }));
// 주인 표시(✓ · 강조색)는 서버가 who === 'owner' 로 준 것만 — 보는 사람 닉네임은 같은 글자여도 이 모양이 되지 않는다(예약 이름도 거절 — 보안 검토 M2)
const tgOwn = (w) => (w === 'owner' ? ' own' : '');
const tgInitial = (w) => (w === 'owner' ? '✓' : [...tgName(w)][0] ?? '?');
const tgTone = (s) => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7) % 6; // 이름마다 같은 색(6가지)

// share.js 의 폴링이 피드를 받을 때마다
function togetherFeed(j) {
  const tg = j.together;
  tgOn = Boolean(tg);
  $('sh-chat').hidden = !tgOn;
  tgViews = tg?.views ?? [];
  tgPin = Array.isArray(j.crowd?.list); // 링크 + PIN 은 명단(닉네임)이 오고, 이메일 초대는 수만 온다
  if (tg) {
    let added = 0;
    for (const m of tg.chat ?? []) if (Number.isInteger(m.n) && m.n > tgCs) { tgMsgs.push(m); tgCs = m.n; added++; }
    if (tgMsgs.length > 50) tgMsgs.splice(0, tgMsgs.length - 50);
    if (tgFolded) tgUnread += added; // 접혀 있으면 알림 점에 개수
    $('sh-chat-title').textContent = t('Chat · {n} viewing', { n: j.crowd?.count ?? 0 });
    renderChat(tg, added);
    tgFold(tgFolded);
    sendView();
  }
  paintViews();
}
// 보는 위치 알리기: 바뀔 때 + 10초마다(살아 있음)
async function sendView() {
  const s = focus ?? null;
  if (s === tgSentS && Date.now() - tgSentAt < 10_000) return;
  tgSentS = s;
  tgSentAt = Date.now();
  try { await fetch(`./presence?v=${VID}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ s }), cache: 'no-store', redirect: 'manual' }); } catch { tgSentAt = 0; /* 다음 피드에 다시 */ }
}

// 이름 동그라미 묶음(겹치면 앞 3개 + +N) — HTML(카드) · SVG(조직도) 둘 다
const tgGroups = () => { const m = new Map(); for (const v of tgViews) { if (!m.has(v.s)) m.set(v.s, []); m.get(v.s).push(v); } return m; };
const tgLabel = (v) => `${tgName(v.who)}${v.me ? ` ${t('(me)')}` : ''}`;
function paintViews() {
  const groups = tgGroups();
  // 카드(왼쪽 목록 · 휴대폰 목록): 오른쪽 위에 작은 동그라미
  for (const el of document.querySelectorAll('#sh-side [data-sid], #sh-dash [data-sid]')) {
    el.querySelector?.('.tg-vws')?.remove?.();
    const vs = groups.get(el.dataset.sid);
    if (!vs?.length) continue;
    const box = document.createElement('span');
    box.className = 'tg-vws';
    for (const v of vs.slice(0, 3)) {
      const d = document.createElement('span');
      d.className = `tg-vw c${tgTone(tgName(v.who))}${v.me ? ' me' : ''}${tgOwn(v.who)}`;
      d.textContent = tgInitial(v.who);
      d.title = tgLabel(v);
      box.append(d);
    }
    if (vs.length > 3) { const more = document.createElement('span'); more.className = 'tg-vw more'; more.textContent = `+${vs.length - 3}`; more.title = vs.slice(3).map(tgLabel).join(', '); box.append(more); }
    el.append(box);
  }
  // 조직도(넓은 화면): 노드 오른쪽 위
  let svg = '';
  if (isWide()) for (const n of orgNodes) {
    const vs = groups.get(n.id);
    if (!vs?.length) continue;
    vs.slice(0, 3).forEach((v, i) => { svg += `<g class="tg-vw c${tgTone(tgName(v.who))}${v.me ? ' me' : ''}${tgOwn(v.who)}" transform="translate(${n.x + n.w - 10 - i * 16},${n.y})"><title>${esc(tgLabel(v))}</title><circle r="8"/><text y="3.5" text-anchor="middle">${esc(tgInitial(v.who))}</text></g>`; });
    if (vs.length > 3) svg += `<g class="tg-vw more" transform="translate(${n.x + n.w - 10 - 3 * 16},${n.y})"><title>${esc(vs.slice(3).map(tgLabel).join(', '))}</title><circle r="8"/><text y="3.5" text-anchor="middle">+${vs.length - 3}</text></g>`;
  }
  $('sh-views').innerHTML = svg;
}

// 채팅 창: 최근 글(보낸 사람 · 시각 · 본문 — 글자로만) · 쓸 수 있으면 입력 칸, 아니면 까닭(닉네임 없음 · 이메일 초대 · 채팅 꺼짐).
// 새 글이 오면 맨 아래로 — 위로 올려 읽는 중이면 붙잡지 않고 「새 글 N개 ↓」
const tgTime = (at) => (Number.isFinite(at) ? new Date(at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
function renderChat(tg, added = 0) {
  const ul = $('sh-chat-list');
  const atBottom = !ul.children?.length || ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30;
  if (added || !ul.children?.length) {
    ul.textContent = '';
    for (const m of tgMsgs) {
      const li = document.createElement('li');
      const who = document.createElement('b');
      who.className = tgOwn(m.who).trim(); // 주인 글만 다른 모양
      who.textContent = tgName(m.who);
      const txt = document.createElement('span');
      txt.className = 'tg-tx';
      txt.textContent = m.text;
      const when = document.createElement('time');
      when.textContent = tgTime(m.at);
      li.append(who, txt, when);
      ul.append(li);
    }
    if (atBottom) { ul.scrollTop = ul.scrollHeight; tgBelow = 0; } else tgBelow += added;
  }
  $('sh-chat-new').hidden = !tgBelow;
  $('sh-chat-new').textContent = t('{n} new ↓', { n: tgBelow });
  $('sh-chat-form').hidden = !tg.canChat;
  const why = !tg.chatOn ? t('Chat is turned off') : tg.canChat ? '' : tgPin ? t('Set a nickname to chat (open the link again in a new window and enter a nickname)') : t('This invite can only read the chat');
  $('sh-chat-note').textContent = why;
  $('sh-chat-note').hidden = !why;
}
// 접기 · 펴기: 접으면 「채팅」 단추(새 글 개수), 펴면 창 — 접은 상태는 이 브라우저에 기억
function tgFold(folded) {
  tgFolded = folded;
  if (!folded) tgUnread = 0;
  $('sh-chat-panel').hidden = folded;
  $('sh-chat-btn').hidden = !folded;
  $('sh-chat-btn').setAttribute('aria-expanded', String(!folded));
  $('sh-chat-dot').hidden = !tgUnread;
  $('sh-chat-dot').textContent = tgUnread > 99 ? '99+' : String(tgUnread);
}
const tgRemember = (folded) => { try { if (folded) localStorage.setItem(TG_FOLD, '1'); else localStorage.removeItem(TG_FOLD); } catch { /* 저장 막힘 — 이번만 */ } };
$('sh-chat-btn').addEventListener('click', () => { tgFold(false); tgRemember(false); const ul = $('sh-chat-list'); ul.scrollTop = ul.scrollHeight; });
$('sh-chat-fold').addEventListener('click', () => { tgFold(true); tgRemember(true); });
$('sh-chat-new').addEventListener('click', () => { const ul = $('sh-chat-list'); ul.scrollTop = ul.scrollHeight; tgBelow = 0; $('sh-chat-new').hidden = true; });
$('sh-chat-list').addEventListener('scroll', () => { const ul = $('sh-chat-list'); if (ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30) { tgBelow = 0; $('sh-chat-new').hidden = true; } });
// 남은 글자 수(120 — 서버와 같은 셈: 글자 단위)
$('sh-chat-in').addEventListener('input', () => { $('sh-chat-left').textContent = String(120 - [...$('sh-chat-in').value].length); });
for (const id of ['sh-chat-fold', 'sh-chat-in']) { const el = $(id); for (const a of ['aria-label', 'title']) if (el.getAttribute?.(a)) el.setAttribute(a, t(el.getAttribute(a))); }
$('sh-chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('sh-chat-in').value.trim();
  if (!text) return;
  try {
    const r = await fetch(`./chat?v=${VID}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), cache: 'no-store', redirect: 'manual' });
    if (r.ok) { $('sh-chat-in').value = ''; $('sh-chat-left').textContent = '120'; $('sh-chat-note').hidden = true; return; }
    $('sh-chat-note').textContent = r.status === 429 ? t('Please slow down a little') : t('Could not send');
    $('sh-chat-note').hidden = false;
  } catch { /* 다음에 */ }
});
