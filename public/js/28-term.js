// 터미널 창: 세션을 열면(openSession, 02-lock.js) 그 세션의 진짜 tmux 화면을 창으로 연다.
// 서버(lib/term-api.mjs)가 화면 글을 상태 연결(/events)에 실어 보내고, 친 키 · 붙여넣기 · 크기는 POST 로 보낸다. 화면이 보내는 것은 세션 key 와 그 값뿐.
// 그리기는 xterm.js(public/vendor/xterm) — 처음 열 때만 불러온다. 닫힘 · 잠김 · 로그아웃이면 그려 둔 글자까지 지운다(가림막)
const TERM_FONT = 13, TERM_FONT_MIN = 10; // 남의 크기를 따라야 할 때 여기까지만 줄이고, 그래도 넘치면 스크롤
const TERM_PASTE_MAX = 64 * 1024; // 서버의 입력 상한과 같다
const TERM_RETRY = 5; // 서버가 다시 켜졌을 때 1초 간격으로 다시 여는 횟수
let term = null; // 열린 창 { key, x: xterm, queue, sending, cell, live: 글을 받는 중, seen: 첫 화면을 봄, line: 그리는 차례 }

// ---------- 순수한 부분(test/term-ui.test.mjs) ----------
// 보낼 줄: 한 번에 하나씩 보내 차례가 섞이지 않게 하고, 기다리는 동안 친 키는 하나로 합친다(붙여넣기는 따로)
function termQueue(q, d, paste = false) {
  const last = q.at(-1);
  if (!paste && last && !last.paste) last.d += d; else q.push(paste ? { d, paste } : { d });
}
// 붙여넣은 것이 파일인가: 글이 없거나(화면 캡처 · 웹 이미지), 글이 그 파일 이름뿐일 때(Finder 복사). 표 · 문서 앱은 글에 그림을 덧붙여 주니 글이 맞다
function pasteIsFiles(text, names) {
  const name = (s) => s.trim().split('/').pop().normalize('NFC'); // Finder 의 한글 이름은 풀어쓴 글자
  const known = new Set(names.map(name));
  return known.size > 0 && text.split(/[\r\n]+/).filter((l) => l.trim()).every((l) => known.has(name(l)));
}
// 그 크기를 그릴 글자 크기 — 칸 크기는 기본 글자에서 잰 값
const termFont = (cell, box, cols, rows) => Math.max(TERM_FONT_MIN, Math.min(TERM_FONT, Math.floor(2 * TERM_FONT * Math.min(box.w / (cell.w * cols), box.h / (cell.h * rows))) / 2));
const termSize = (cell, box) => ({ cols: Math.max(20, Math.min(500, Math.floor(box.w / cell.w))), rows: Math.max(5, Math.min(200, Math.floor(box.h / cell.h))) });

// 화면 글이 시키는 일 중 막을 것: 우리 이름으로 답하기(진짜 터미널 · tmux 가 이미 답했다 — 또 답하면 입력 칸에 글자가 생긴다) · 클립보드 쓰기(52) · 링크(8)
function termGuard(x) {
  const yes = () => true;
  for (const id of [{ final: 'c' }, { prefix: '>', final: 'c' }, { prefix: '=', final: 'c' }, { final: 'n' }, { prefix: '?', final: 'n' }, { prefix: '>', final: 'q' },
    { intermediates: '$', final: 'p' }, { prefix: '?', intermediates: '$', final: 'p' }, { final: 't' }]) x.parser.registerCsiHandler(id, yes);
  x.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, yes);
  for (const n of [4, 8, 10, 11, 12, 52]) x.parser.registerOscHandler(n, yes);
}

// ---------- 열기 · 닫기 ----------
let xtermReady = null;
const loadXterm = () => (xtermReady ??= new Promise((ok, no) => {
  const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/vendor/xterm/xterm.css' });
  const js = Object.assign(document.createElement('script'), { src: '/vendor/xterm/xterm.js', onload: ok, onerror: () => { xtermReady = null; no(new Error(t('Could not load the terminal'))); } });
  document.head.append(css, js);
}));
// xterm 은 처음 그릴 때 글자 폭을 재서 기억한다 — 한글 글꼴이 준비된 뒤에 열어야 칸이 맞다
const termFonts = () => Promise.allSettled(['', 'bold '].map((w) => document.fonts.load(`${w}${TERM_FONT}px 'Term Hangul'`, '\uac00')));

const termBox = () => { const b = $('#tv-b'); return { w: b.clientWidth - 16, h: b.clientHeight }; }; // 16: xterm 의 스크롤 막대 자리
const termCell = (x) => { const r = x.element.querySelector('.xterm-screen').getBoundingClientRect(); return { w: r.width / x.cols, h: r.height / x.rows }; };

// ⋯ 메뉴는 읽기 창의 것을 그대로 옮겨 쓴다(두 벌 두지 않게) — 닫으면 제자리로
const menuWrap = $('#more-btn').parentElement;
function termMenu(key) {
  termKey = key;
  menuHide(); renderInfo();
  $(key ? '#tv-note' : '#rv-note').after(menuWrap);
}
$('#more-btn').addEventListener('click', () => renderLock()); // 잠그기 · 종료를 보일지(23-lock.js) — 펼칠 때 그 세션 것으로
$('#more-menu').addEventListener('click', (e) => { if (!e.target.closest('#d-info-btn')) term?.x.focus(); }, true); // 여는 창이 닫히면 터미널로 돌아온다
window.addEventListener('live-state', () => { if (term && menuSel()) { $('#tv-t').textContent = menuSel().title; renderInfo(); } });

// openSession(02-lock.js)이 부른다. 다른 세션의 터미널이 떠 있으면(알림을 누름) 닫고 바꾼다
window.addEventListener('open-session', ({ detail: key }) => {
  const s = state?.sessions.find((v) => v.key === key);
  if (selected !== key || termable(s)) closeRead();
  askUnlock(sealed(s) ? s : null); // 잠겼으면 비밀번호부터(23-lock.js) — 풀리면 이리로 다시 온다
  if (term?.key === key) return;
  closeTermView();
  if (termable(s)) openTermView(key); else if (!sealed(s)) select(key);
});
async function openTermView(key) {
  const s = state.sessions.find((v) => v.key === key);
  try { await Promise.all([loadXterm(), termFonts()]); } catch (err) { toast(err.message); return; }
  if (term || !termable(s)) return;
  $('#tv-t').textContent = s.title;
  termMenu(key);
  openModal($('#term-view'), { isConnected: true, focus: () => focusCard(key) }); // 여는 동안 다시 그려져도 닫으면 그 카드로
  const css = getComputedStyle(document.documentElement), color = (n) => css.getPropertyValue(n).trim();
  const x = new Terminal({
    fontSize: TERM_FONT, fontFamily: color('--term-font'), scrollback: 5000, macOptionClickForcesSelection: true, // 마우스를 쓰는 앱에서도 ⌥ 끌기로 고르기
    theme: { background: `${color('--term-bg')}00`, foreground: color('--term-text'), cursor: color('--term-cursor'), selectionBackground: color('--term-sel') },
  });
  const me = term = { key, x, queue: [], sending: false, cell: null, live: false, seen: false, line: Promise.resolve() };
  x.open($('#tv-b'));
  termGuard(x);
  me.cell = termCell(x);
  x.attachCustomKeyEventHandler((e) => { me.repeat = e.repeat; return true; });
  // 창 초점 알림은 보내지 않는다(내 진짜 터미널의 초점과 다르다) · 작업 중의 Esc 는 두 번(27-term-esc.js)
  x.onData((d) => { if (d !== '\x1b[I' && d !== '\x1b[O' && (d !== '\x1b' || termEsc(me))) termSend(me, d); });
  x.focus();
  termOpen(me); // 끊겨 있으면 다시 붙을 때(live-hello)
}

// 그린 글자 · 지난 줄 · 못 보낸 입력까지 버린다
function closeTermView() {
  const me = term;
  if (!me) return;
  term = null;
  me.queue.length = 0; clearTimeout(me.esc);
  termLeave(me);
  me.x.dispose();
  termMenu(null);
  $('#tv-b').replaceChildren();
  $('#tv-t').textContent = $('#tv-note').textContent = '';
  if ($('#term-view').open) $('#term-view').close();
}

// ---------- 화면 받기 ----------
// 화면 글은 상태 연결(17-live.js)로 같이 온다. 연결마다 새 번호가 오고(live-hello), 열기 · 닫기는 그 번호로 한 줄로 보낸다 —
// 닫자마자 다시 열어도 앞의 닫기가 새 것을 닫지 않게. 방금 잠근 세션은 서버가 스스로 닫으니 보내지 않는다(보내면 423)
let termLine = Promise.resolve();
const termInLine = (fn) => (termLine = termLine.then(fn, fn));
const termOpen = (me) => termInLine(async () => {
  const on = () => term === me && liveLink && !loginShown && !document.hidden;
  for (let left = TERM_RETRY; on() && left > 0; left -= 1) {
    me.live = true; // 이보다 먼저 온 글은 방금 닫은 창의 것
    const res = await termPost(me, 'open').catch(() => null);
    if (!on()) break;
    if (res?.ok) { termFit(me); return; }
    if (res?.status === 410) { connect(); return; } // 번호가 이 로그인 것이 아니다 — 새로 연결하면 다시 연다
    if (res?.status === 423) { closeTermView(); lockLost(me.key); return; }
    if (res && !(me.seen && [404, 409].includes(res.status))) { const text = await res.text(); if (term === me) { closeTermView(); toast(text); } return; }
    await new Promise((r) => setTimeout(r, 1000)); // 다시 켜진 서버가 아직 세션 목록을 못 읽음
  }
  if (term === me && loginShown) closeTermView();
  else if (on()) { closeTermView(); toast(t('The terminal connection was lost')); }
});
const termLeave = (me) => { me.live = false; const id = liveLink; if (id && !sealedKey(me.key)) termInLine(() => termPost(me, 'close', { id }).catch(() => {})); };
window.addEventListener('live-hello', () => { if (term) termOpen(term); });
window.addEventListener('live-term', ({ detail: m }) => { const me = term; if (me?.live && me.key === m.key) me.line = me.line.then(() => termShow(me, m)); });
// 끊기면 다시 붙을 때까지 그대로 두고 알린다. 로그인이 끝난 것이면 글자까지 지운다
window.addEventListener('live-lost', () => {
  if (loginShown) closeTermView(); else if (term) { term.live = false; $('#tv-note').textContent = t('Reconnecting…'); }
});
// 안 보이는 탭은 화면 글을 받지 않는다 — 다시 보이면 새 화면부터
document.addEventListener('visibilitychange', () => { if (term) (document.hidden ? termLeave : termOpen)(term); });

// 메시지 하나. 크기가 바뀌는 새 화면(snap)은 앞에 쓴 글이 다 그려진 뒤에
async function termShow(me, m) {
  if (term !== me) return;
  if (m.t === 'end') {
    closeTermView();
    if (m.why === 'login') loginNeeded(); else if (m.why === 'locked') lockLost(me.key); else toast(t('This terminal has ended'));
    return;
  }
  const bytes = Uint8Array.from(atob(m.d), (c) => c.charCodeAt(0));
  if (m.t === 'snap') {
    await new Promise((r) => me.x.write('', r));
    if (term !== me) return;
    me.seen = true;
    $('#tv-note').textContent = '';
    me.x.reset();
    me.x.options.fontSize = termFont(me.cell, termBox(), m.cols, m.rows);
    me.x.resize(m.cols, m.rows);
  }
  me.x.write(bytes);
}

// ---------- 보내기 ----------
const termPost = (me, kind, body) => apiFetch(`/api/term/${kind}?key=${encodeURIComponent(me.key)}`, { method: 'POST', body: JSON.stringify({ id: liveLink, ...body }) });
async function termSend(me, d, paste) {
  termQueue(me.queue, d, paste);
  if (me.sending) return;
  me.sending = true;
  try {
    while (term === me && me.queue.length) {
      const next = me.queue.shift(), d = await next.d; // 올리는 중인 파일이면 경로가 올 때까지 — 뒤에 친 Enter 가 앞지르지 않게
      if (term !== me) break; // 그 사이 닫거나 다른 세션으로 바꿨으면 버린다
      const res = await termPost(me, 'input', { ...next, d });
      if (!res.ok) throw new Error(await res.text());
    }
  }
  catch (err) { me.queue.length = 0; if (term === me) toast(err.message); } // 못 보낸 뒤의 키만 나중에 들어가지 않게 같이 버린다
  me.sending = false;
}
// 이 창 크기에 맞추기 — 같은 세션을 두 탭에서 보면 마지막에 연(누른) 탭의 크기. 다른 터미널이 붙어 있으면 서버가 그쪽을 따르고, 여기서는 글자를 줄인다
const termFit = (me) => termPost(me, 'size', termSize(me.cell, termBox())).catch(() => {});

let termFitTimer = null;
const termRefit = () => { clearTimeout(termFitTimer); termFitTimer = setTimeout(() => { if (term) termFit(term); }, 150); };
for (const ev of ['resize', 'focus']) window.addEventListener(ev, termRefit);

// 붙여넣기는 xterm 대신 여기서: 서버가 제어 문자를 빼고 tmux 붙여넣기로 넣는다(여러 줄이어도 저절로 실행되지 않게)
$('#tv-b').addEventListener('paste', (e) => {
  e.preventDefault(); e.stopImmediatePropagation();
  const text = e.clipboardData?.getData('text/plain') ?? '', files = pastedFiles(e.clipboardData);
  if (!term) return;
  // 파일은 올린 뒤 경로를 넣는다(터미널에 끌어다 놓은 것과 같은 모양). Ctrl+V 로 세션이 클립보드를 읽게 하면 Finder 파일은 아이콘 그림이 갔다
  if (pasteIsFiles(text, [...(e.clipboardData?.files ?? [])].map((f) => f.name))) {
    const paths = Promise.all(files.map(uploadFile)).then((p) => `${p.join(' ')} `);
    paths.catch(() => {}); // 알림은 보내는 쪽에서 — 창을 닫아 아무도 안 기다릴 때만 여기서 끝난다
    return void termSend(term, paths, true);
  }
  if (!text) return;
  if (new TextEncoder().encode(text).length > TERM_PASTE_MAX) toast(t('Too long to paste (up to 64 KB)')); else termSend(term, text, true);
}, true);

const termDlg = $('#term-view');
termDlg.addEventListener('close', () => { if (!termDlg.open) closeTermView(); }); // 다른 세션으로 바꾸며 늦게 온 닫힘이면 그대로
termDlg.addEventListener('cancel', (e) => {
  if (e.defaultPrevented) { term?.x.focus(); return; } // 메뉴를 닫은 Esc(12-panel.js)
  if ($('#tv-b').contains(document.activeElement)) e.preventDefault(); // Esc 는 세션으로 — 닫기는 ✕
});
termDlg.addEventListener('click', (e) => { if (e.target === termDlg) e.stopPropagation(); }); // 글자를 끌어 고르다 창 밖에서 놓아도 닫히지 않게
