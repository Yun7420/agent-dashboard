// 대시보드 보기 공유의 「함께 보기」(dash.js · wide.js · org.js 다음에 불러옴): 주인이 공유 창에서 켰을 때만(피드 머리의 together).
// 보는 위치: 지금 연 세션(불투명 id · 없으면 null)을 바뀔 때 + 10초마다 POST ./presence { s } — 피드를 받을 때마다 확인(따로 타이머 없음).
// 받은 위치는 조직도 노드 · 왼쪽 카드 · 휴대폰 목록 카드 오른쪽 위에 이름 동그라미(겹치면 +N, 마우스를 올리면 이름). 채팅은 위치와 상관없이 늘 —
// 피드에 &cs=<마지막 글 번호> 를 붙여 그 뒤 글만 받고, 쓰기는 POST ./chat { text }. 글 · 이름은 모두 글자로만(esc · textContent)
let tgOn = false, tgCs = 0, tgSentS, tgSentAt = 0, tgViews = [], tgPin = true, tgUnread = 0, tgLast = null, tgChatOn = true;
// 함께 보기 섹션은 처음부터 펼침 — 접은 상태 · 높이만 이 브라우저에 기억(저장이 막히면 기본값)
const TG_FOLD = 'ad-share-chat-folded', TG_H = 'ad-share-chat-h';
const tgGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const tgSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch { /* 저장 막힘 — 이번만 */ } };
let tgFolded = tgGet(TG_FOLD) === '1', tgH = Number(tgGet(TG_H)) || null;
let tgMsgs = [];
const tgMine = new Set(); // 내가 보낸 글 번호(POST ./chat 의 답) — 읽지 않은 수에 안 셈
window.togetherQ = () => (tgOn ? `&cs=${tgCs}` : ''); // share.js 의 첫 폴링은 이 파일보다 먼저 돌아서 window 에(없으면 빈 글)
const tgName = (w) => (w === 'owner' ? `${t('Sharer')} ✓` : w?.name ?? t('Anonymous {n}', { n: w?.anon ?? '?' }));
// 주인 표시(✓ · 강조색)는 서버가 who === 'owner' 로 준 것만 — 보는 사람 닉네임은 같은 글자여도 이 모양이 되지 않는다(예약 이름도 거절 — 보안 검토 M2)
const tgOwn = (w) => (w === 'owner' ? ' own' : '');
const tgInitial = (w) => (w === 'owner' ? '✓' : [...tgName(w)][0] ?? '?');
const tgTone = (s) => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7) % 6; // 이름마다 같은 색(6가지)

// share.js 의 폴링이 피드를 받을 때마다
function togetherFeed(j) {
  const tg = j.together;
  if (!tg && tgOn) tgReset(); // 함께 보기가 꺼지면 글 · cs · 읽지 않은 수를 비운다(다시 켜면 빈 채로)
  tgOn = Boolean(tg);
  $('sh-chat').hidden = !tgOn;
  document.body.classList.toggle('tg-on', tgOn);
  tgViews = tg?.views ?? [];
  tgPin = Array.isArray(j.crowd?.list); // 링크 + PIN 은 명단(닉네임)이 오고, 이메일 초대는 수만 온다
  if (tg) {
    let added = 0;
    for (const m of tg.chat ?? []) if (Number.isInteger(m.n) && m.n > tgCs) {
      tgMsgs.push(m); tgCs = m.n; added++;
      if (!tgMine.has(m.n)) { tgUnread++; tgLast = m; }
    }
    if (tgMsgs.length > 50) tgMsgs.splice(0, tgMsgs.length - 50);
    $('sh-chat-title').textContent = t('{n} viewing now', { n: j.crowd?.count ?? 0 });
    tgChatOn = tg.chatOn;
    renderChat(tg, added);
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

// 함께 보기 섹션: 넓은 화면은 왼쪽 목록 칸 아래(위 경계를 끌어 높이), 좁으면 아래 시트(접으면 바닥 띠). 글 줄은 보낸 사람(굵게 · 주인은 강조색 + ✓) · 시각 · 본문 — 글자로만.
// 쓸 수 있으면 입력 칸, 아니면 까닭(닉네임 없음 · 이메일 초대 · 채팅 꺼짐). 읽지 않은 글은 머리 숫자 · 머리줄 알약 · 탭 제목에 — 섹션이 보이고 맨 아래까지 봤을 때만 읽음
const tgTime = (at) => (Number.isFinite(at) ? new Date(at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const tgUl = () => $('sh-chat-list');
const tgBottom = () => { const ul = tgUl(); return !ul.children?.length || ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30; };
const tgShown = () => tgOn && !tgFolded && !document.hidden;
const tgBase = document.title;
function tgReset() { tgMsgs = []; tgCs = 0; tgUnread = 0; tgLast = null; tgMine.clear(); tgUl().textContent = ''; tgPaint(); }
function renderChat(tg, added = 0) {
  const ul = tgUl(), stick = tgBottom();
  if (added || !ul.children?.length) {
    ul.textContent = '';
    for (const m of tgMsgs) {
      const li = document.createElement('li');
      const who = document.createElement('b');
      who.className = tgOwn(m.who).trim(); // 주인 글만 다른 모양
      who.textContent = tgName(m.who);
      const when = document.createElement('time');
      when.textContent = tgTime(m.at);
      const txt = document.createElement('p');
      txt.textContent = m.text;
      li.append(who, when, txt);
      ul.append(li);
    }
    if (stick) ul.scrollTop = ul.scrollHeight;
  }
  $('sh-chat-empty').hidden = tgMsgs.length > 0;
  $('sh-chat-form').hidden = !tg.canChat;
  const why = !tg.chatOn ? t('Chat is turned off') : tg.canChat ? '' : tgPin ? t('Set a nickname to chat (open the link again in a new window and enter a nickname)') : t('This invite can only read the chat');
  $('sh-chat-note').textContent = why;
  $('sh-chat-note').hidden = !why;
  tgPaint();
}
// 읽음 확인 → 머리 숫자 · 「새 글 N개 ↓」 · 머리줄 알약 · 탭 제목 · 접힘 · 높이
function tgPaint() {
  if (tgShown() && tgBottom()) tgUnread = 0;
  const n = tgUnread, nt = n > 99 ? '99+' : String(n);
  $('sh-chat').classList.toggle('folded', tgFolded);
  document.body.classList.toggle('tg-folded', tgFolded);
  $('sh-chat-head').setAttribute('aria-expanded', String(!tgFolded));
  $('sh-chat-n').hidden = !n;
  $('sh-chat-n').textContent = nt;
  $('sh-chat-new').hidden = !n || tgFolded;
  $('sh-chat-new').textContent = t('{n} new ↓', { n });
  const pill = $('sh-pill'), was = pill.dataset.n;
  pill.hidden = !tgOn || !n || !tgLast;
  if (!pill.hidden) {
    $('sh-pill-t').textContent = `${tgName(tgLast.who)}: ${tgLast.text}`;
    $('sh-pill-n').textContent = nt;
    pill.setAttribute('aria-label', t('Unread chat: {n}', { n }));
    if (was !== nt) { pill.classList.remove('flash'); void pill.offsetWidth; pill.classList.add('flash'); clearTimeout(tgPaint.flash); tgPaint.flash = setTimeout(() => pill.classList.remove('flash'), 1600); } // 새 글이 오면 잠깐 강조
  }
  pill.dataset.n = pill.hidden ? '' : nt;
  document.title = tgOn && n ? `💬 ${nt} · ${tgBase}` : tgBase;
  tgHeight();
}
// 높이(넓은 화면 목록 칸 아래일 때만 쓰임): 저장값 → 없으면 칸의 40%(최소 220), 칸 높이 - 160 을 넘지 않게
function tgHeight(h = tgH) {
  const col = innerHeight - 56;
  const v = Math.round(Math.min(Math.max(Number.isFinite(h) ? h : Math.max(220, col * 0.4), 160), Math.max(160, col - 160)));
  document.body.style.setProperty('--tgh', `${v}px`);
  return v;
}
function tgOpen(open) {
  tgFolded = !open;
  tgSet(TG_FOLD, open ? null : '1');
  if (open) { const ul = tgUl(); ul.scrollTop = ul.scrollHeight; }
  tgPaint();
}
$('sh-chat-head').addEventListener('click', () => tgOpen(tgFolded));
$('sh-pill').addEventListener('click', () => { tgOpen(true); $('sh-chat-in').focus(); });
$('sh-chat-new').addEventListener('click', () => { const ul = tgUl(); ul.scrollTop = ul.scrollHeight; tgPaint(); });
$('sh-chat-list').addEventListener('scroll', () => { if (tgUnread && tgBottom()) tgPaint(); });
document.addEventListener('visibilitychange', () => { if (tgUnread) tgPaint(); });
addEventListener('resize', () => tgHeight());
// 위 경계 끌기 · ↑↓(24px) — 놓으면 기억
$('sh-chat-grip').addEventListener('pointerdown', (e) => {
  const y0 = e.clientY, h0 = tgHeight();
  const move = (ev) => tgHeight(h0 + y0 - ev.clientY);
  const up = (ev) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); tgH = tgHeight(h0 + y0 - ev.clientY); tgSet(TG_H, tgH); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
  e.preventDefault();
});
$('sh-chat-grip').addEventListener('keydown', (e) => {
  const d = { ArrowUp: 24, ArrowDown: -24 }[e.key];
  if (!d) return;
  tgH = tgHeight(tgHeight() + d); tgSet(TG_H, tgH);
  e.preventDefault();
});
// 남은 글자 수(120 — 서버와 같은 셈: 글자 단위)
$('sh-chat-in').addEventListener('input', () => { $('sh-chat-left').textContent = String(120 - [...$('sh-chat-in').value].length); });
for (const id of ['sh-chat', 'sh-chat-grip', 'sh-chat-in']) { const el = $(id); for (const a of ['aria-label', 'title', 'placeholder']) if (el.getAttribute?.(a)) el.setAttribute(a, t(el.getAttribute(a))); }
$('sh-chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('sh-chat-in').value.trim();
  if (!text) return;
  try {
    const r = await fetch(`./chat?v=${VID}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), cache: 'no-store', redirect: 'manual' });
    if (r.ok) {
      const n = (await r.json().catch(() => ({}))).n;
      if (Number.isInteger(n)) tgMine.add(n);
      $('sh-chat-in').value = ''; $('sh-chat-left').textContent = '120'; $('sh-chat-note').hidden = true; return;
    }
    $('sh-chat-note').textContent = r.status === 429 ? t('Please slow down a little') : t('Could not send');
    $('sh-chat-note').hidden = false;
  } catch { /* 다음에 */ }
});
