// 터미널 하나: 세션의 진짜 tmux 화면을 칸(29-term-split.js 가 만들어 준다)에 그린다. 칸마다 하나씩, 서로 섞이지 않게 상태는 모두 me 에 둔다.
// 서버(lib/term-api.mjs)가 화면 글을 상태 연결(/events)에 실어 보내고, 친 키 · 붙여넣기 · 크기는 POST 로 보낸다. 화면이 보내는 것은 세션 key 와 그 값뿐.
// 그리기는 xterm.js(public/vendor/xterm) — 처음 열 때만 불러온다. 닫힘 · 잠김 · 로그아웃이면 그려 둔 글자까지 지운다(가림막)
const TERM_FONT = 13, TERM_FONT_MIN = 10; // 남의 크기를 따라야 할 때 여기까지만 줄이고, 그래도 넘치면 스크롤
const TERM_PASTE_MAX = 64 * 1024; // 서버의 입력 상한과 같다
const TERM_RETRY = 5; // 서버가 다시 켜졌을 때 1초 간격으로 다시 여는 횟수
const TERM_HOLD = 5 * 60_000; // 탭이 가려져도 이만큼은 보기를 이어 간다 — 잠깐 다녀오면 다시 그릴 것이 없게
const TERM_LAG = 512 * 1024; // 가려진 탭은 브라우저가 그리기를 늦춘다 — 이만큼 밀리면 보기를 끊고 돌아올 때 새로 받는다
const terms = new Map(); // 켜 둔 터미널: 세션 key → me { key, body: 그릴 곳, note: 안내 글, over: 저절로 끝나면 부를 것, x: xterm, queue, sending, cell, asked: 청한 크기, live: 글을 받는 중, seen: 첫 화면을 봄, line: 그리는 차례, lag: 받았지만 아직 안 그린 글자 수 }
const termOn = (me) => terms.get(me.key) === me;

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

const termBox = (me) => ({ w: me.body.clientWidth - 16, h: me.body.clientHeight }); // 16: xterm 의 스크롤 막대 자리
const termCell = (x) => { const r = x.element.querySelector('.xterm-screen').getBoundingClientRect(); return { w: r.width / x.cols, h: r.height / x.rows }; };

// 보이는 칸에 켠다(크기를 재야 해서) — xterm · 글꼴은 부르는 쪽이 먼저 불러 둔다
function termStart(key, { body, note, over }) {
  const css = getComputedStyle(document.documentElement), color = (n) => css.getPropertyValue(n).trim();
  const x = new Terminal({
    fontSize: TERM_FONT, fontFamily: color('--term-font'), scrollback: 5000, macOptionClickForcesSelection: true, // 마우스를 쓰는 앱에서도 ⌥ 끌기로 고르기
    theme: { background: color('--term-bg'), foreground: color('--term-text'), cursor: color('--term-cursor'), selectionBackground: color('--term-sel') },
  });
  const me = { key, body, note, over, x, queue: [], sending: false, cell: null, live: false, seen: false, line: Promise.resolve(), lag: 0 };
  terms.set(key, me);
  x.open(body);
  termGuard(x);
  me.cell = termCell(x);
  // Shift+Enter 는 Option+Enter 처럼 줄바꿈(ESC CR) — xterm 은 그냥 Enter 로 보내 쓰다 만 글이 전송된다. 키를 가로채지 않고 나온 CR 만 바꾼다: 조합 중이던 한글이 먼저 나가고 CR 이 또 나가지 않게
  x.attachCustomKeyEventHandler((e) => { me.repeat = e.repeat; me.newline = e.key === 'Enter' && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey; return true; });
  // 창 초점 알림은 보내지 않는다(내 진짜 터미널의 초점과 다르다) · 작업 중의 Esc 는 두 번(27-term-esc.js)
  x.onData((d) => { if (d !== '\x1b[I' && d !== '\x1b[O' && (d !== '\x1b' || termEsc(me))) termSend(me, d === '\r' && me.newline ? '\x1b\r' : d); });
  termView(me); // 끊겨 있으면 다시 붙을 때(live-hello)
  return me;
}
// 보기만 끊는다(tmux 세션은 그대로). 그린 글자 · 지난 줄 · 못 보낸 입력까지 버린다
function termStop(me) {
  if (!termOn(me)) return;
  terms.delete(me.key);
  me.queue.length = 0; clearTimeout(me.esc); clearTimeout(me.again);
  if (me.live) termLeave(me);
  me.x.dispose();
  me.body.replaceChildren();
  me.note.textContent = '';
}
// 저절로 끝남: 까닭(login · locked · gone)과 알릴 글을 칸에 넘긴다. 서버 쪽은 이미 닫혔으니 닫기는 보내지 않는다
function termEnd(me, why, text) { if (termOn(me)) { me.live = false; termStop(me); me.over(why, text); } }

// ---------- 화면 받기 ----------
// 화면 글은 상태 연결(17-live.js) 하나로 모든 칸 것이 같이 온다(글마다 key). 연결마다 새 번호가 오고(live-hello), 열기 · 닫기는 그 번호로 한 줄로 보낸다 —
// 닫자마자 다시 열어도 앞의 닫기가 새 것을 닫지 않게. 방금 잠근 세션은 서버가 스스로 닫으니 보내지 않는다(보내면 423)
let termLine = Promise.resolve();
const termInLine = (fn) => (termLine = termLine.then(fn, fn));
const termOpen = (me, left = TERM_RETRY) => termInLine(async () => {
  clearTimeout(me.again); const on = () => termOn(me) && liveLink && !loginShown;
  if (!on() || document.hidden) return; // 가려진 탭은 돌아올 때 연다
  me.live = 'opening'; // 이보다 먼저 온 글은 방금 닫은 것
  me.asked = termSize(me.cell, termBox(me)); // 크기를 같이 보내 첫 화면부터 맞게 받는다
  const res = await termPost(me, 'open', me.asked).catch(() => null);
  if (loginShown) return termEnd(me, 'login');
  if (!on()) return;
  if (res?.ok) {
    const now = termSize(me.cell, termBox(me)), same = now.cols === me.asked.cols && now.rows === me.asked.rows;
    if (me.live) { me.live = true; if (!same) termFit(me); } // 여는 사이 끊었으면 그대로 · 칸이 바뀌었으면 다시
    return;
  }
  if (res?.status === 410) return void connect(); // 번호가 이 로그인 것이 아니다 — 새로 연결하면 다시 연다
  if (res?.status === 423) return termEnd(me, 'locked');
  if (document.hidden) { me.live = false; return; } // 그 사이 가려졌으면 돌아올 때 다시
  if (res && !(me.seen && [404, 409].includes(res.status))) return termEnd(me, 'gone', await res.text());
  if (left <= 1) return termEnd(me, 'gone', t('The terminal connection was lost'));
  me.again = setTimeout(() => termOpen(me, left - 1), 1000); // 다시 켜진 서버가 아직 세션 목록을 못 읽음 — 기다리는 동안 다른 칸은 먼저 연다
});
const termLeave = (me) => { me.live = false; const id = liveLink; if (id && !sealedKey(me.key)) termInLine(() => termPost(me, 'close', { id }).catch(() => {})); };
const termView = (me) => { me.opened = termOpen(me); }; // 여는 동안 친 글자는 열린 뒤에(termSend)
const termEach = (fn) => { for (const me of [...terms.values()]) fn(me); };
window.addEventListener('live-hello', () => termEach((me) => { me.live = false; termView(me); })); // 새 번호면 전에 연 것은 모두 끝났다
window.addEventListener('live-term', ({ detail: m }) => {
  const me = terms.get(m.key);
  if (!me?.live) return;
  if (m.t === 'end') return void termShow(me, m); // 밀린 글을 기다리지 않고 바로 지운다
  if (document.hidden && me.lag + m.d.length > TERM_LAG) return termLeave(me);
  me.lag += m.d.length;
  me.line = me.line.then(() => termShow(me, m));
});
// 끊기면 다시 붙을 때까지 그대로 두고 알린다. 로그인이 끝난 것이면 글자까지 지운다
window.addEventListener('live-lost', () => termEach((me) => {
  if (loginShown) termEnd(me, 'login'); else { me.live = false; me.note.textContent = t('Reconnecting…'); }
}));
// 가려진 탭: 5분 안에 돌아오면 그대로, 넘으면 보기만 끊고 돌아올 때 새 화면부터. 서버에는 가려졌다고 알려, 자리가 모자라면 보이는 탭에 먼저 내주게 한다
let termHold = null;
document.addEventListener('visibilitychange', () => {
  clearTimeout(termHold); if (!terms.size) return;
  const away = document.hidden, id = liveLink;
  if (id) termInLine(() => apiFetch('/api/term/away', { method: 'POST', body: JSON.stringify({ id, away }) }).catch(() => {}));
  if (away) termHold = setTimeout(() => termEach((me) => { if (me.live) termLeave(me); }), TERM_HOLD);
  else termEach((me) => { if (!me.live) termView(me); });
});

// 끊겨 있는 칸은 서버가 잠겼다고 알려 주지 못한다 — 상태 소식을 보고 지운다(끝난 세션은 29 · 31 의 live-state 가 뺀다)
window.addEventListener('live-state', () => termEach((me) => { if (!me.live && sealedKey(me.key)) termEnd(me, 'locked'); }));

// 메시지 하나. 크기가 바뀌는 새 화면(snap)은 앞에 쓴 글이 다 그려진 뒤에
async function termShow(me, m) {
  if (!termOn(me)) return;
  if (m.t === 'end' && m.why === 'away') { me.live = false; return termView(me); } // 다른 탭에 자리를 내줌 — 그새 돌아와 있으면 바로 다시 연다
  if (m.t === 'end') return termEnd(me, ['login', 'locked'].includes(m.why) ? m.why : 'gone', t('This terminal has ended'));
  const bytes = Uint8Array.from(atob(m.d), (c) => c.charCodeAt(0));
  const draw = () => me.x.write(bytes, () => { me.lag -= m.d.length; });
  if (m.t !== 'snap') return draw();
  // 지우기 · 크기 · 새 글을 이 콜백 안에서 한 번에 — 나누면 그 사이 빈 화면이 한 번 그려진다
  await new Promise((r) => me.x.write('', () => {
    r(); if (!termOn(me)) return;
    me.seen = true; me.note.textContent = '';
    me.x.reset();
    me.x.options.fontSize = termFont(me.cell, termBox(me), m.cols, m.rows);
    me.x.resize(m.cols, m.rows);
    draw();
  }));
}

// ---------- 보내기 ----------
const termPost = (me, kind, body) => apiFetch(`/api/term/${kind}?key=${encodeURIComponent(me.key)}`, { method: 'POST', body: JSON.stringify({ id: liveLink, ...body }) });
async function termSend(me, d, paste) {
  termQueue(me.queue, d, paste);
  if (me.sending) return;
  me.sending = true;
  try {
    await me.opened; // 열리기 전에 친 글자는 서버가 받지 않는다 — 넘기거나 연 뒤 바로 친 것을 잃지 않게
    while (termOn(me) && me.queue.length) {
      const next = me.queue.shift(), d = await next.d; // 올리는 중인 파일이면 경로가 올 때까지 — 뒤에 친 Enter 가 앞지르지 않게
      if (!termOn(me)) break; // 그 사이 닫거나 다른 세션으로 바꿨으면 버린다
      const res = await termPost(me, 'input', { ...next, d });
      if (!res.ok) throw new Error(await res.text());
    }
  }
  catch (err) { me.queue.length = 0; if (termOn(me)) toast(err.message); } // 못 보낸 뒤의 키만 나중에 들어가지 않게 같이 버린다
  me.sending = false;
}
// 칸 크기에 맞추기 — 같은 세션을 두 탭에서 보면 마지막에 연(누른) 탭의 크기. 다른 터미널이 붙어 있으면 서버가 그쪽을 따르고, 여기서는 글자를 줄인다
// 지난번에 청한 크기로 그려져 있으면 서버가 곧 새 크기의 화면을 보낸다 — 먼저 글자를 바꾸면 한 번 튄다. 다르면 남의 크기라 새 화면이 안 오니 여기서 글자만 다시 맞춘다
function termFit(me) {
  if (me.live !== true) return Promise.resolve(); // 끊겼거나 여는 중 — 크기는 열 때 같이 간다(먼저 보내면 409)
  const box = termBox(me), { cols, rows } = me.x, was = me.asked;
  me.asked = termSize(me.cell, box);
  if (was && (was.cols !== cols || was.rows !== rows)) me.x.options.fontSize = termFont(me.cell, box, cols, rows);
  return termPost(me, 'size', me.asked).catch(() => {});
}

let termFitTimer = null; const termRefit = () => { clearTimeout(termFitTimer); termFitTimer = setTimeout(() => termEach(termFit), 150); };
for (const ev of ['resize', 'focus']) window.addEventListener(ev, termRefit);

// 붙여넣기는 xterm 대신 여기서: 서버가 제어 문자를 빼고 tmux 붙여넣기로 넣는다(여러 줄이어도 저절로 실행되지 않게)
$('#tv-panes').addEventListener('paste', (e) => {
  const me = [...terms.values()].find((v) => v.body.contains(e.target)); // 붙여넣은 그 칸
  if (!me) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const text = e.clipboardData?.getData('text/plain') ?? '', files = pastedFiles(e.clipboardData);
  // 파일은 올린 뒤 경로를 넣는다(터미널에 끌어다 놓은 것과 같은 모양). Ctrl+V 로 세션이 클립보드를 읽게 하면 Finder 파일은 아이콘 그림이 갔다
  if (pasteIsFiles(text, [...(e.clipboardData?.files ?? [])].map((f) => f.name))) {
    const paths = Promise.all(files.map(uploadFile)).then((p) => `${p.join(' ')} `);
    paths.catch(() => {}); // 알림은 보내는 쪽에서 — 창을 닫아 아무도 안 기다릴 때만 여기서 끝난다
    return void termSend(me, paths, true);
  }
  if (!text) return;
  if (new TextEncoder().encode(text).length > TERM_PASTE_MAX) toast(t('Too long to paste (up to 64 KB)')); else termSend(me, text, true);
}, true);
