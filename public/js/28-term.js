// 터미널 창(시험 — 화면 설정에서 켠다, 기본 꺼짐): 조직도 카드를 누르면 그 세션의 진짜 tmux 화면을 창으로 연다.
// 서버(lib/term-api.mjs)가 화면을 끝나지 않는 응답으로 보내고, 친 키 · 붙여넣기 · 크기는 POST 로 보낸다. 화면이 보내는 것은 세션 key 와 그 값뿐.
// 그리기는 xterm.js(public/vendor/xterm) — 처음 열 때만 불러온다. 닫힘 · 잠김 · 로그아웃이면 그려 둔 글자까지 지운다(가림막)
const TERM_FONT = 13, TERM_FONT_MIN = 10; // 남의 크기를 따라야 할 때 여기까지만 줄이고, 그래도 넘치면 스크롤
const TERM_PASTE_MAX = 64 * 1024; // 서버의 입력 상한과 같다
const TERM_RETRY = 5; // 연결이 끊기면(서버 다시 켜기 · 못 따라감) 1초 간격으로 다시 붙는 횟수
let term = null; // 열린 창 { key, x: xterm, reader, queue, sending, cell }

// ---------- 순수한 부분(test/term-ui.test.mjs) ----------
// 카드를 누르면 터미널로 열 세션인가: 켜 두었고 · tmux 로 띄웠고 · 안 끝났고 · 잠기지 않음. 아니면 전처럼 대화 패널
const termable = (s) => Boolean(pref.termCards && s?.tmux && s.status !== 'ended' && !sealed(s));
// 보낼 줄: 한 번에 하나씩 보내 차례가 섞이지 않게 하고, 기다리는 동안 친 키는 하나로 합친다(붙여넣기는 따로)
function termQueue(q, d, paste = false) {
  const last = q.at(-1);
  if (!paste && last && !last.paste) last.d += d; else q.push(paste ? { d, paste } : { d });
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

const termBox = () => { const b = $('#tv-b'); return { w: b.clientWidth - 16, h: b.clientHeight }; }; // 16: xterm 의 스크롤 막대 자리
const termCell = (x) => { const r = x.element.querySelector('.xterm-screen').getBoundingClientRect(); return { w: r.width / x.cols, h: r.height / x.rows }; };

async function openTermView(key) {
  const s = state.sessions.find((v) => v.key === key);
  try { await loadXterm(); } catch (err) { toast(err.message); return; }
  if (term || !termable(s)) return;
  $('#tv-t').textContent = s.title;
  openModal($('#term-view'));
  const css = getComputedStyle(document.documentElement), color = (n) => css.getPropertyValue(n).trim();
  const x = new Terminal({
    fontSize: TERM_FONT, fontFamily: color('--mono'), scrollback: 5000, macOptionClickForcesSelection: true, // 마우스를 쓰는 앱에서도 ⌥ 끌기로 고르기
    theme: { background: color('--term-bg'), foreground: color('--term-text'), cursor: color('--term-cursor'), selectionBackground: color('--term-sel') },
  });
  const me = term = { key, x, reader: null, queue: [], sending: false, cell: null };
  x.open($('#tv-b'));
  termGuard(x);
  me.cell = termCell(x);
  x.onData((d) => { if (d !== '\x1b[I' && d !== '\x1b[O') termSend(me, d); }); // 창 초점 알림은 보내지 않는다(내 진짜 터미널의 초점과 다르다)
  x.focus();
  termRead(me);
}

// 그린 글자 · 지난 줄 · 못 보낸 입력까지 버린다
function closeTermView() {
  const me = term;
  if (!me) return;
  term = null;
  me.queue.length = 0;
  me.reader?.cancel().catch(() => {});
  me.x.dispose();
  $('#tv-b').replaceChildren();
  $('#tv-t').textContent = $('#tv-note').textContent = '';
  if ($('#term-view').open) $('#term-view').close();
  focusNode(me.key); // 여는 동안 조직도가 다시 그려져 브라우저가 돌려줄 카드가 없다
}

// ---------- 화면 받기 ----------
async function termRead(me) {
  const q = `?key=${encodeURIComponent(me.key)}`;
  for (let left = TERM_RETRY; term === me && left > 0; left -= 1) {
    try {
      const res = await apiFetch(`/api/term/stream${q}`);
      if (me.reader && [404, 409].includes(res.status)) throw new Error('not yet'); // 다시 켜진 서버가 아직 세션 목록을 못 읽음
      if (!res.ok) { const text = await res.text(); if (term === me) { closeTermView(); toast(text); } return; }
      me.reader = res.body.getReader();
      if (term !== me) { me.reader.cancel(); return; }
      left = TERM_RETRY;
      termFit(me);
      let rest = '';
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await me.reader.read();
        if (done || term !== me) break;
        const lines = (rest + dec.decode(value, { stream: true })).split('\n');
        rest = lines.pop();
        for (const l of lines) if (await termShow(me, JSON.parse(l))) return;
      }
    } catch { /* 서버가 꺼졌거나 끊김 — 다시 붙는다. 로그인이 끝났으면 apiFetch 가 안내를 띄웠다 */ }
    if (term !== me) return;
    if (loginShown) break; // 01-core
    $('#tv-note').textContent = t('Reconnecting…');
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (term === me) { closeTermView(); toast(t('The terminal connection was lost')); }
}

// 메시지 하나 → 끝이면 true. 크기가 바뀌는 새 화면(snap)은 앞에 쓴 글이 다 그려진 뒤에
async function termShow(me, m) {
  if (m.t === 'end') {
    closeTermView();
    if (m.why === 'login') loginNeeded(); else if (m.why === 'locked') select(me.key); else toast(t('This terminal has ended'));
    return true;
  }
  const bytes = Uint8Array.from(atob(m.d), (c) => c.charCodeAt(0));
  if (m.t === 'snap') {
    await new Promise((r) => me.x.write('', r));
    if (term !== me) return true;
    $('#tv-note').textContent = '';
    me.x.reset();
    me.x.options.fontSize = termFont(me.cell, termBox(), m.cols, m.rows);
    me.x.resize(m.cols, m.rows);
  }
  me.x.write(bytes);
  return false;
}

// ---------- 보내기 ----------
const termPost = (me, kind, body) => api(`/api/term/${kind}?key=${encodeURIComponent(me.key)}`, body);
async function termSend(me, d, paste) {
  termQueue(me.queue, d, paste);
  if (me.sending) return;
  me.sending = true;
  try { while (term === me && me.queue.length) await termPost(me, 'input', me.queue.shift()); }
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
  const text = e.clipboardData?.getData('text/plain');
  if (!term || !text) return;
  if (new TextEncoder().encode(text).length > TERM_PASTE_MAX) toast(t('Too long to paste (up to 64 KB)')); else termSend(term, text, true);
}, true);

const termDlg = $('#term-view');
termDlg.addEventListener('close', closeTermView);
termDlg.addEventListener('cancel', (e) => { if ($('#tv-b').contains(document.activeElement)) e.preventDefault(); }); // Esc 는 세션으로 — 닫기는 ✕
termDlg.addEventListener('click', (e) => { if (e.target === termDlg) e.stopPropagation(); }); // 글자를 끌어 고르다 창 밖에서 놓아도 닫히지 않게

// 조직도 카드: 문서의 누르기 처리(12-panel.js)보다 먼저 받는다. 접기 · 폴더 · 닫기 단추는 그대로 넘긴다
$('#graph').addEventListener('click', (e) => {
  const key = e.target.closest('[data-key]')?.dataset.key;
  if (!key || e.target.closest('[data-toggle], [data-close], [data-dir]') || !termable(state?.sessions.find((s) => s.key === key))) return;
  e.stopPropagation();
  openTermView(key);
});
$('#set-term').checked = pref.termCards === true;
$('#set-term').addEventListener('change', (e) => { pref.termCards = e.target.checked || undefined; savePref(); });
