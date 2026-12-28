// 터미널 창: 한 페이지에 세션 1 ~ 5개, 더 열면 다음 페이지(넘기기는 32-term-pages.js). 칸 하나하나가 창이다 — 터미널 하나(28-term.js)이거나, 잠긴 세션 단추. ＋(세션 추가)로 하나씩 늘고, 닫거나 끝나면 뒤의 것이 당겨 온다. 보는 페이지의 칸만 서버에 연결한다.
// 같이 열어 둔 세션 열쇠만 브라우저에 기억한다(pref.termSplit — 이름 · 화면 글은 넣지 않는다). 칸을 닫아도 보기만 끊고 tmux 세션은 끄지 않는다
const termDlg = $('#term-view');
const deck = []; // 연 세션의 칸 모두 — 차례대로 TERM_MAX 개씩 한 페이지
let pageAt = pref.termPage ?? 0; // 보는 페이지(0부터)
const panes = []; // 보는 페이지의 칸 { el, title, load, note, more, body, key: 세션, term: 켜 둔 터미널(없으면 잠긴 단추), shell: 이 칸이 보는 일반 터미널(31-term-shell.js), move: 자리를 옮기는 움직임 }
let paneAt = 0; // 누른 칸(보는 페이지에서 몇 번째) — 창을 닫아도 남아, 다시 열 때 「마지막에 누른 칸」이 된다
let paneBack = null; // 창을 닫으면 초점이 돌아갈 카드
let paneNew = null; // ＋ 로 고른 세션 — 잠겼으면 비밀번호를 넣을 때까지 기다린다
const keysOf = (list) => list.map((p) => p.key), pageOf = (i) => Math.floor(i / TERM_MAX);
const sessionOf = (key) => state?.sessions.find((s) => s.key === key);

// 이 세션까지 넣은 칸 차례(순수 — test/term-split.test.mjs): 이미 있으면 그대로. 칸은 ＋ 로만 는다(add) — 카드 · 알림으로 연 것은 누른 칸을 바꾼다
function paneWith(keys, at, key, add = false) {
  if (keys.includes(key)) return keys;
  return !keys.length || add ? [...keys, key] : keys.map((k, i) => (i === Math.min(at, keys.length - 1) ? key : k));
}
// 기억한 세션 중 아직 살아 있는 것. 좁은 화면은 늘 1칸이고 기억을 건드리지 않는다
const paneSaved = () => (narrowScreen.matches ? [] : pref.termSplit ?? []).filter((key) => tmuxLive(sessionOf(key)));

// 열 너비(격자 값): 비율대로 나누되 TERM_COL_MIN 밑으로는 줄이지 않고, 그럴 자리도 없으면 똑같이 나눈다 — 창 크기 · 목록 접기에는 브라우저가 맞춘다
const TERM_COL_MIN = 240;
const paneGrid = (cols = pref.termWidth?.[panes.length] ?? TERM_COLS[panes.length] ?? [1]) => cols.map((w) => `minmax(min(${TERM_COL_MIN}px, (100% - ${cols.length - 1} * var(--sp-3)) / ${cols.length}), ${w * 100}fr)`).join(' ');
// ---------- 칸 ----------
const PANE_MORE = $('#more-btn').innerHTML;
// 칸 안의 단추에는 title 을 두지 않는다: 브라우저가 띄운 말풍선은 칸이 지워지거나 옮겨져도 남을 수 있고 우리가 닫을 수 없다
function paneMake(key) {
  const el = document.createElement('section');
  el.className = 'pane'; el.tabIndex = -1;
  el.innerHTML = `<div class="modal-h"><h3></h3><span class="win-load" tabindex="0" data-tip="" hidden></span><small class="pane-note" role="status"></small><button type="button" class="ghost icon-btn pane-more" aria-label="${t('More')}" aria-haspopup="menu">${PANE_MORE}</button></div><div class="modal-b"><div class="pane-b"></div></div>`;
  const q = (s) => el.querySelector(s), p = { el, title: q('h3'), load: q('.win-load'), note: q('.pane-note'), more: q('.pane-more'), body: q('.pane-b'), key, term: null, shell: sessionOf(key)?.term?.id };
  const on = (e) => { if (!p.more.contains(e.target)) paneOn(p); };
  el.addEventListener('pointerdown', on); el.addEventListener('focusin', on);
  el.addEventListener('click', (e) => { if (!p.body.contains(e.target) && !e.target.closest('button, .info-wrap')) p.term?.x.focus(); }); // 머리를 눌러도 바로 칠 수 있게
  // 다른 칸의 ⋯: 메뉴는 하나라 이 칸으로 옮겨 온 뒤 펼친다
  p.more.addEventListener('click', (e) => { e.stopPropagation(); paneOn(p); $('#more-btn').click(); });
  p.body.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) openSession(b.dataset.open); });
  return p;
}
// 이 칸을 누른 칸으로: 테두리 · ⋯ 메뉴가 따라온다. focus 를 주면 키보드도 이 칸으로
function paneOn(p, focus = false) {
  paneAt = panes.indexOf(p);
  for (const v of panes) v.el.classList.toggle('on', v === p);
  termMenu(p); panelMark(keysOf(deck), p.key);
  if (focus) (p.term?.x ?? p.el).focus();
}
// 이 칸의 터미널을 켠다. start 를 끄면 켜지 않고 잠긴 단추만(방금 잠겼다)
function paneSet(p, start = true) {
  const had = paneHeld(p);
  paneStill();
  if (p.term) termStop(p.term);
  p.term = null;
  forget(p.body); p.body.replaceChildren();
  if (start && termable(sessionOf(p.key))) p.term = termStart(p.key, { body: p.body, note: p.note, over: (why, text) => paneOver(p, why, text) });
  panePaint();
  if (panes[paneAt] === p) paneOn(p);
  if (had) p.el.focus(); // 치던 글자가 갈 곳이 없게 — 다른 칸의 터미널로 옮기지 않는다
}
// 키보드가 이 칸에 있나 — 저절로 끝난 터미널은 이미 지워져 초점이 없다
const paneHeld = (p, at = document.activeElement) => p.el.contains(at) || (panes[paneAt] === p && (!at || at === document.body));
// 칸이 바뀌기 직전: 붙을 자리를 잃는 말풍선을 닫고, 하던 끌기를 그만둔다(30-term-drag.js)
const paneStill = () => { tipHide(); window.dispatchEvent(new CustomEvent('pane-still')); };
const paneDrop = (p) => paneLay(keysOf(deck.filter((v) => v !== p)));
const paneCut = (p) => { if (p.term) termStop(p.term); p.term = null; p.el.remove(); }; // 보기만 끊는다
// 이 세션이 보이게: 있으면 그 페이지로, 없으면 누른 칸 자리나 맨 뒤에
function paneShow(had, key, add) { const keys = paneWith(had, pageAt * TERM_MAX + paneAt, key, add); paneLay(keys, pageOf(keys.indexOf(key))); }
// 터미널이 저절로 끝났다(28-term.js): 그 칸만
function paneOver(p, why, text) {
  p.term = null;
  if (why === 'login') { closeTermView(); loginNeeded(); return; }
  if (why === 'locked') { if (deck.length === 1) { closeTermView(); lockLost(p.key); } else { lockGone(p.key); paneSet(p, false); } return; }
  paneDrop(p);
  toast(text);
}
// 연 세션을 이 차례로, 보는 페이지는 to(없는 페이지면 마지막)로. 남는 칸은 다시 연결하지 않고, 빠지는 칸은 보기만 끊고 뒤 칸이 당겨 온다. 하나도 없으면 닫는다
function paneLay(keys, to = pageAt) {
  if (!keys.length) { closeTermView(); return; }
  paneStill();
  const all = keys.map((key) => deck.find((p) => p.key === key) ?? paneMake(key));
  const from = pageAt; pageAt = Math.min(to, pageOf(all.length - 1));
  const next = all.slice(pageAt * TERM_MAX, (pageAt + 1) * TERM_MAX);
  const box = $('#tv-panes'), on = panes[paneAt], was = panes.filter((p) => next.includes(p)).map((p) => [p, p.el.getBoundingClientRect()]);
  const gone = panes.filter((p) => !next.includes(p)), held = gone.some((p) => paneHeld(p));
  if (gone.includes(on)) termMenu(null);
  if (panes.length && !was.length && pageAt !== from) window.dispatchEvent(new CustomEvent('pane-turn', { detail: Math.sign(pageAt - from) })); // 페이지가 통째로 바뀐다 — 움직임은 32-term-pages.js
  for (const p of gone) paneCut(p);
  const fresh = next.filter((p) => !panes.includes(p));
  deck.splice(0, deck.length, ...all); panes.splice(0, panes.length, ...next);
  panes.forEach((p, i) => { if (box.children[i] !== p.el) box.insertBefore(p.el, box.children[i] ?? null); }); // ＋ 는 늘 맨 뒤
  box.dataset.n = panes.length; box.style.gridTemplateColumns = paneGrid();
  paneAt = panes.includes(on) ? panes.indexOf(on) : Math.min(paneAt, panes.length - 1); // 누른 칸이 빠졌으면 그 자리로 온 칸
  for (const p of fresh) paneSet(p);
  panePaint(); paneOn(panes[paneAt]);
  if (held) panes[paneAt].el.focus();
  paneMove(was);
  window.dispatchEvent(new CustomEvent('pane-page'));
  if (narrowScreen.matches) return;
  pref.termPage = pageAt; pref.termSplit = keys.length > 1 ? keys : []; // 하나면 누른 세션만 여니 기억할 것이 없다
  savePref();
}
// 있던 자리에서 새 자리로 미끄러진다. 터미널 크기는 다 움직인 뒤, 크기가 바뀐 칸만 한 번 맞춘다(그 사이 또 바꾸면 마지막 것만)
function paneMove(was) {
  const go = was.map(([p, a]) => {
    p.move?.cancel();
    p.el.style.transform = ''; // 끌던 칸은 놓은 자리(a)에서 미끄러진다
    const b = p.el.getBoundingClientRect();
    p.el.classList.remove('lift');
    if (Math.hypot(a.width - b.width, a.height - b.height) >= 1) p.resized = true; // 반올림 차이는 아니다
    if (reduceMotion.matches) return null;
    p.move = p.el.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    return p.move.finished;
  });
  Promise.all(go).then(() => { for (const [p] of was) if (p.resized && p.term) { p.resized = false; termFit(p.term); } }, () => {}); // 막 켠 칸은 연결된 뒤 스스로 맞춘다(먼저 보내면 409)
}

// ---------- 그리기 ----------
function panePaint() {
  for (const p of panes) {
    const s = sessionOf(p.key);
    setHtml(p.title, s ? `${p.term ? '' : lockMark(s)}${esc(s.title)}` : '');
    renderLoad(p.load, (p.term && s) || {});
    if (!p.term) setHtml(p.body, `<div class="empty-line"><button type="button" data-open="${esc(p.key)}">${LOCK_ICON} ${t('Locked session')}</button></div>`);
  }
}
window.addEventListener('live-state', () => {
  if (!deck.length) return;
  const left = deck.filter((p) => p.term?.live || p.shell || tmuxLive(sessionOf(p.key))); // 잠긴 채 · 끊긴 채 · 다른 페이지에서 끝난 세션은 뺀다(일반 터미널은 31-term-shell.js 가)
  if (left.length < deck.length) paneLay(keysOf(left)); else panePaint();
  if (termKey) renderInfo();
});

$('#unlock-dlg').addEventListener('close', () => { paneNew = null; }); // 비밀번호를 그만두면 더하기도 그만

// ⋯ 메뉴는 읽기 창의 것을 그대로 옮겨 쓴다(두 벌 두지 않게) — 창을 닫으면 제자리로. 잠긴 칸에선 가리키는 세션이 없어(termKey 가 빔) 닫기만 남는다
const menuWrap = $('#more-btn').parentElement;
let menuAt = null; // 메뉴가 가 있는 칸
function termMenu(p) {
  const to = p && !$('#read-view').open ? p : null, key = to?.term ? to.key : null;
  if (menuAt === to && termKey === key) return; // 누를 때마다 펼친 메뉴가 닫히지 않게
  menuAt = to; termKey = key;
  menuHide(); renderInfo();
  (to?.note ?? $('#rv-note')).after(menuWrap);
}
$('#more-btn').addEventListener('click', () => { renderLock(); $('#d-info-btn').hidden = !menuSel(); $('#close-one').hidden = !menuAt; $('#close-all').hidden = !menuAt || deck.length < 2; }); // 펼칠 때 그 세션 것으로 — 잠그기 · 종료는 renderLock(23-lock.js)이 정한다
$('#more-menu').addEventListener('click', (e) => { if (!e.target.closest('#d-info-btn')) panes[paneAt]?.term?.x.focus(); }, true); // 여는 창이 닫히면 터미널로 돌아온다
$('#close-one').addEventListener('click', () => paneDrop(menuAt));
$('#close-all').addEventListener('click', () => closeTermView());
// ---------- 창 열기 · 닫기 ----------
// openSession(02-lock.js)이 부른다: 카드 · 알림 · 고르는 창 · 잠긴 단추가 모두 이 길
window.addEventListener('open-session', ({ detail: key }) => {
  const s = sessionOf(key), held = panes.find((p) => p.key === key && p.term), add = paneNew === key;
  if (!s || sealed(s) || held) closeRead(); // 읽을 세션이면 읽기 창은 그대로 두고 내용만, 터미널로 열 세션이면 준비된 뒤 한 번에(openTermView) — 깜빡이지 않게
  askUnlock(sealed(s) ? s : null); // 잠겼으면 비밀번호부터(23-lock.js) — 풀리면 이리로 다시 온다
  if (held) paneOn(held, true);
  else if (termable(s)) openTermView(key, add);
  else if (!sealed(s)) readOver(key);
});
async function openTermView(key, add) {
  try { await Promise.all([loadXterm(), termFonts()]); } catch (err) { toast(err.message); return; }
  if (!termable(sessionOf(key))) return;
  closeRead(); modalOpener.delete($('#read-view')); // 늦게 온 닫힘이 초점을 목록 카드로 가져가지 않게
  if (!panes.length) openModal(termDlg, { isConnected: true, focus: () => focusCard(panes[paneAt]?.key ?? paneBack) }); panelPlace(); // 여는 동안 다시 그려져도 닫으면 그 카드로
  paneShow(deck.length ? keysOf(deck) : paneSaved(), key, add);
  const p = panes.find((v) => v.key === key);
  if (!p.term) paneSet(p); // 잠긴 단추였다가 풀렸다
  paneOn(p, true);
}
function closeTermView() {
  if (!panes.length) return;
  paneBack = panes[paneAt]?.key ?? paneBack;
  termMenu(null); paneStill();
  for (const p of panes.splice(0)) paneCut(p);
  deck.length = 0;
  if ($('#pick-dlg').open) $('#pick-dlg').close();
  if (termDlg.open) termDlg.close();
  panelPlace(); panelMark([], null);
}
// 좁아지면 누른 칸만, 다시 넓어지면 기억한 세션과 같이
narrowScreen.addEventListener?.('change', () => { const key = panes[paneAt]?.key; if (key) paneShow(paneSaved(), key); });
// 여기서 잠갔다(23-lock.js): 그 칸만 글자까지 지운다 — 1칸이면 창을 닫는다. 로그인이 끊기면 잠긴 단추만 있던 창도 닫는다
window.addEventListener('session-shut', ({ detail: key }) => {
  const p = panes.find((v) => v.key === key);
  if (p && deck.length === 1) closeTermView(); else if (p) paneSet(p, false);
});
window.addEventListener('live-lost', () => { if (loginShown) closeTermView(); });

termDlg.addEventListener('close', () => { if (!termDlg.open) closeTermView(); }, true); // 바로 다시 연 뒤 늦게 온 닫힘이면 그대로. 잡기 단계: 목록이 제자리로 온 뒤에 초점이 카드로 간다(01-core.js modalClosed)
termDlg.addEventListener('cancel', (e) => {
  if (e.defaultPrevented) { panes[paneAt]?.term?.x.focus(); return; } // 메뉴를 닫은 Esc(12-panel.js)
  if (deck.length > 1 || panes[0]?.body.contains(document.activeElement)) e.preventDefault(); // Esc 는 세션으로 — 닫기는 ⋯ 메뉴
});
// 터미널로 열 수 없는 세션(종료 · 「보기만」): 읽기 창을 위에 띄우고 칸은 그대로. 닫으면 누른 칸으로 — ⋯ 메뉴도 그때 돌아온다(termMenu)
function readOver(key) {
  termMenu(null); select(key);
  if (panes.length) modalOpener.set($('#read-view'), { isConnected: true, focus: () => (panes.length ? paneOn(panes[paneAt], true) : focusCard(key)) });
}
// 목록을 접고 펴면 칸 폭이 바뀐다 — 다 미끄러진 뒤 한 번만(그 사이 또 누르면 앞의 것은 취소되고 마지막 것만)
$('#aside-fold').addEventListener('click', () => {
  if (panes.length) Promise.all($('#aside').getAnimations().map((a) => a.finished)).then(() => termEach(termFit), () => {});
});
