// 터미널 창: 칸 1 · 2 · 4개. 칸마다 터미널 하나(28-term.js)이거나, 잠긴 세션 단추이거나, 고를 세션 목록이다.
// 칸 수와 칸마다의 세션 열쇠만 브라우저에 기억한다(pref.termSplit — 이름 · 화면 글은 넣지 않는다). 칸을 닫거나 줄여도 보기만 끊고 tmux 세션은 끄지 않는다
const termDlg = $('#term-view');
const panes = []; // 지금 있는 칸 { el, title, state, load, note, more, x, body, key: 세션(없으면 빈 칸), term: 켜 둔 터미널(없으면 잠긴 단추나 목록) }
let paneAt = 0; // 누른 칸 — 창을 닫아도 남아, 다시 열 때 「마지막에 누른 칸」이 된다
let paneBack = null; // 창을 닫으면 초점이 돌아갈 카드
const sessionOf = (key) => state?.sessions.find((s) => s.key === key);

// ---------- 순수한 부분(test/term-split.test.mjs) ----------
// 칸을 줄일 때 남길 자리: 누른 칸은 꼭, 나머지는 열린 칸 먼저 · 앞 칸부터. filled = 칸마다 세션이 있나
const paneKeep = (filled, at, n) => filled.map((f, i) => ({ i, rank: i === at ? 0 : f ? 1 : 2 })).sort((a, b) => a.rank - b.rank || a.i - b.i).slice(0, n).map((v) => v.i).sort((a, b) => a - b);
// 누른 세션이 들어갈 칸: 이미 있는 칸 → (누른 칸이 비었으면 그 칸) → 첫 빈 칸 → 누른 칸을 바꾼다
function paneFor(keys, at, key) {
  const has = keys.indexOf(key), empty = keys[at] ? keys.indexOf(null) : at;
  return has >= 0 ? has : empty >= 0 ? empty : at;
}

// ---------- 기억 ----------
const paneCountWant = () => (narrowScreen.matches ? 1 : pref.termSplit?.n ?? 1); // 좁은 화면은 늘 1칸(기억한 칸 수는 그대로 둔다)
const paneSaved = (n) => Array.from({ length: n }, (_, i) => { const key = pref.termSplit?.keys[i]; return tmuxLive(sessionOf(key)) ? key : null; }); // 사라진 세션은 빈 칸으로
function paneSave() {
  if (narrowScreen.matches) return;
  const n = panes.length;
  pref.termSplit = { n, keys: n > 1 ? panes.map((p) => p.key) : [] }; // 1칸은 누른 세션만 여니 기억할 세션이 없다
  savePref();
}

// ---------- 칸 ----------
const PANE_X = termDlg.querySelector('[data-close-modal]').innerHTML, PANE_MORE = $('#more-btn').innerHTML;
function paneMake() {
  const el = document.createElement('section');
  el.className = 'pane'; el.tabIndex = -1;
  el.innerHTML = `<div class="modal-h"><h3></h3><span class="pane-st"></span><span class="win-load" tabindex="0" data-tip="" hidden></span><small class="pane-note" role="status"></small><button type="button" class="ghost icon-btn pane-more" title="${t('More')}" aria-label="${t('More')}">${PANE_MORE}</button><button type="button" class="ghost icon-btn pane-x" title="${t('Close this pane')}" aria-label="${t('Close this pane')}">${PANE_X}</button></div><div class="modal-b"><div class="pane-b"></div></div>`;
  const q = (s) => el.querySelector(s), p = { el, title: q('h3'), state: q('.pane-st'), load: q('.win-load'), note: q('.pane-note'), more: q('.pane-more'), x: q('.pane-x'), body: q('.pane-b'), key: null, term: null };
  const on = (e) => { if (!p.more.contains(e.target)) paneOn(p); };
  el.addEventListener('pointerdown', on); el.addEventListener('focusin', on);
  el.addEventListener('click', (e) => { if (!p.body.contains(e.target) && !e.target.closest('button, .info-wrap')) p.term?.x.focus(); }); // 머리를 눌러도 바로 칠 수 있게
  // 다른 칸의 ⋯: 메뉴는 하나라 이 칸으로 옮겨 온 뒤 펼친다
  p.more.addEventListener('click', (e) => { e.stopPropagation(); paneOn(p); $('#more-btn').click(); });
  p.x.addEventListener('click', () => { paneSet(p, null); paneSave(); el.focus(); });
  p.body.addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openSession(b.dataset.open); });
  $('#tv-panes').append(el);
  return p;
}
// 이 칸을 누른 칸으로: 테두리 · ⋯ 메뉴가 따라온다. focus 를 주면 키보드도 이 칸으로
function paneOn(p, focus = false) {
  paneAt = panes.indexOf(p);
  for (const v of panes) v.el.classList.toggle('on', v === p);
  termMenu(p);
  if (focus) (p.term?.x ?? p.el).focus();
}
// 이 칸의 세션을 바꾼다. start 를 끄면 켜지 않고 잠긴 단추만(방금 잠겼다)
function paneSet(p, key, start = true) {
  const at = document.activeElement, had = p.el.contains(at) || (panes[paneAt] === p && (!at || at === document.body)); // 저절로 끝난 터미널은 이미 지워져 초점이 없다
  if (p.term) termStop(p.term);
  p.term = null; p.key = key;
  forget(p.body); p.body.replaceChildren();
  if (start && termable(sessionOf(key))) p.term = termStart(key, { body: p.body, note: p.note, over: (why, text) => paneOver(p, why, text) });
  panePaint();
  if (panes[paneAt] === p) paneOn(p);
  if (had) p.el.focus(); // 치던 글자가 갈 곳이 없게 — 다른 칸의 터미널로 옮기지 않는다
}
// 터미널이 저절로 끝났다(28-term.js): 그 칸만. 1칸이면 전처럼 창을 닫는다
function paneOver(p, why, text) {
  const key = p.key, one = panes.length === 1;
  p.term = null;
  if (why === 'login') { closeTermView(); loginNeeded(); return; }
  if (one) closeTermView(); else if (why === 'locked') lockGone(key);
  if (!one) paneSet(p, why === 'locked' ? key : null, false); else if (why === 'locked') lockLost(key);
  if (why !== 'locked') toast(text);
}
// 칸 수 바꾸기: 남는 칸은 다시 연결하지 않고, 빠지는 칸은 보기만 끊는다
function paneCount(n) {
  const now = panes[paneAt] ?? panes[0], keep = paneKeep(panes.map((p) => Boolean(p.key)), paneAt, n);
  termMenu(null);
  for (const p of panes.filter((_, i) => !keep.includes(i))) { if (p.term) termStop(p.term); p.el.remove(); panes.splice(panes.indexOf(p), 1); }
  while (panes.length < n) panes.push(paneMake());
  termDlg.classList.toggle('one', n === 1); termDlg.classList.toggle('four', n === 4);
  for (const b of $('#tv-n').children) b.setAttribute('aria-pressed', String(Number(b.dataset.n) === n));
  panePaint(); paneOn(now ?? panes[0]); termRefit();
}

// ---------- 그리기 ----------
const paneState = (s) => `<span class="dot-s ${s.status}"></span>${STATUS_KO[s.status]}`;
function panePaint() {
  const taken = new Set(panes.map((p) => p.key)), free = ordered((state?.sessions ?? []).filter((s) => tmuxLive(s) && !taken.has(s.key))); // 다른 칸에 있는 세션은 빼고
  const list = free.map((s) => `<button type="button" class="pick" data-open="${esc(s.key)}">${kmark(s.tool)}<b>${lockMark(s)}${esc(s.title)}</b><span class="pane-st">${paneState(s)}</span></button>`).join('') || emptyLine(t('No other tmux sessions running'));
  for (const p of panes) {
    const s = sessionOf(p.key);
    setHtml(p.title, s ? `${p.term ? '' : lockMark(s)}${esc(s.title)}` : t('Choose a session'));
    setHtml(p.state, s ? paneState(s) : '');
    renderLoad(p.load, (p.term && s) || {});
    p.more.hidden = !p.term; p.x.hidden = !p.key; // 빈 칸에는 닫을 것이 없다
    if (p.term) continue;
    const at = p.body.contains(document.activeElement) ? document.activeElement.dataset.open : null;
    if (setHtml(p.body, p.key ? `<div class="empty-line"><button type="button" data-open="${esc(p.key)}">${LOCK_ICON} ${t('Locked session')}</button></div>` : `<div class="picks">${list}</div>`) && at) ([...p.body.querySelectorAll('[data-open]')].find((b) => b.dataset.open === at) ?? p.el).focus();
  }
}
window.addEventListener('live-state', () => {
  if (!panes.length) return;
  for (const p of panes) if (p.key && !p.term && !tmuxLive(sessionOf(p.key))) p.key = null; // 잠긴 채 끝난 세션
  panePaint();
  if (termKey) renderInfo();
});

// ⋯ 메뉴는 읽기 창의 것을 그대로 옮겨 쓴다(두 벌 두지 않게) — 터미널이 없는 칸이나 창을 닫으면 제자리로
const menuWrap = $('#more-btn').parentElement;
let menuAt = null; // 메뉴가 가 있는 칸
function termMenu(p) {
  const to = p?.term ? p : null, key = to?.key ?? null;
  if (menuAt === to && termKey === key) return; // 누를 때마다 펼친 메뉴가 닫히지 않게
  menuAt = to; termKey = key;
  menuHide(); renderInfo();
  (to?.note ?? $('#rv-note')).after(menuWrap);
}
$('#more-btn').addEventListener('click', () => renderLock()); // 잠그기 · 종료를 보일지(23-lock.js) — 펼칠 때 그 세션 것으로
$('#more-menu').addEventListener('click', (e) => { if (!e.target.closest('#d-info-btn')) panes[paneAt]?.term?.x.focus(); }, true); // 여는 창이 닫히면 터미널로 돌아온다

// ---------- 창 열기 · 닫기 ----------
// openSession(02-lock.js)이 부른다: 카드 · 알림 · 빈 칸의 목록 · 잠긴 단추가 모두 이 길
window.addEventListener('open-session', ({ detail: key }) => {
  const s = sessionOf(key), held = panes.find((p) => p.key === key && p.term);
  if (selected !== key || termable(s)) closeRead();
  askUnlock(sealed(s) ? s : null); // 잠겼으면 비밀번호부터(23-lock.js) — 풀리면 이리로 다시 온다
  if (held) paneOn(held, true);
  else if (termable(s)) openTermView(key);
  else if (!sealed(s)) { closeTermView(); select(key); }
  else if (panes.length === 1 && panes[0].term) closeTermView();
});
async function openTermView(key) {
  try { await Promise.all([loadXterm(), termFonts()]); } catch (err) { toast(err.message); return; }
  if (!termable(sessionOf(key))) return;
  let keys = panes.map((p) => p.key);
  const fresh = !keys.length;
  if (fresh) {
    const n = paneCountWant(), at = Math.min(paneAt, n - 1);
    keys = n > 1 ? paneSaved(n) : [null];
    paneCount(n); paneAt = at;
    openModal(termDlg, { isConnected: true, focus: () => focusCard(panes[paneAt]?.key ?? paneBack) }); // 여는 동안 다시 그려져도 닫으면 그 카드로
  }
  const at = paneFor(keys, paneAt, key);
  keys[at] = key;
  if (fresh) panes.forEach((p, i) => { p.key = keys[i]; }); // 목록이 한 번에 맞게 그려지도록 자리부터
  panes.forEach((p, i) => { if (keys[i] && (fresh || i === at) && !(p.term && p.key === key)) paneSet(p, keys[i]); });
  paneSave(); panePaint();
  paneOn(panes[at], true);
}
function closeTermView() {
  if (!panes.length) return;
  paneBack = panes[paneAt]?.key ?? paneBack;
  termMenu(null);
  for (const p of panes.splice(0)) { if (p.term) termStop(p.term); p.el.remove(); }
  if (termDlg.open) termDlg.close();
}
$('#tv-n').addEventListener('click', (e) => {
  const n = Number(e.target.closest('[data-n]')?.dataset.n);
  if (!n || n === panes.length) return;
  paneCount(n); paneSave(); paneOn(panes[paneAt], true);
});
// 좁아지면 누른 칸만, 다시 넓어지면 기억한 칸 수와 세션으로
narrowScreen.addEventListener?.('change', () => {
  if (!panes.length || paneCountWant() === panes.length) return;
  paneCount(paneCountWant());
  for (const key of panes.length > 1 ? paneSaved(panes.length) : []) {
    const p = panes.find((v) => !v.key);
    if (p && key && !panes.some((v) => v.key === key)) paneSet(p, key);
  }
});
// 여기서 잠갔다(23-lock.js): 그 칸만 글자까지 지운다 — 1칸이면 창을 닫는다. 로그인이 끊기면 잠긴 단추 · 목록만 있던 창도 닫는다
window.addEventListener('session-shut', ({ detail: key }) => {
  const p = panes.find((v) => v.key === key);
  if (p && panes.length === 1) closeTermView(); else if (p) paneSet(p, key, false);
});
window.addEventListener('live-lost', () => { if (loginShown) closeTermView(); });

termDlg.addEventListener('close', () => { if (!termDlg.open) closeTermView(); }); // 바로 다시 연 뒤 늦게 온 닫힘이면 그대로
termDlg.addEventListener('cancel', (e) => {
  if (e.defaultPrevented) { panes[paneAt]?.term?.x.focus(); return; } // 메뉴를 닫은 Esc(12-panel.js)
  if (panes.length > 1 || panes[0]?.body.contains(document.activeElement)) e.preventDefault(); // Esc 는 세션으로 — 닫기는 ✕
});
termDlg.addEventListener('click', (e) => { if (e.target === termDlg) e.stopPropagation(); }); // 글자를 끌어 고르다 창 밖에서 놓아도 닫히지 않게
