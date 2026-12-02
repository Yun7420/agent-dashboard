// 실시간 읽기 공유의 보기 페이지: 2초마다 ./feed 에 묻고(빠른 터널은 SSE 를 지원하지 않아 폴링) 고른 세션 하나의 대화를 그린다.
// 읽기만 — 입력 · 승인 · 명령 단추가 없고, 묻는 곳도 ./feed 하나. 404 면(꺼짐 · 만료) 내용을 지우고 멈춘다.
// 글자는 영어 원문 → 한국어는 dict.js(SHARE_KO), 마크다운 md() · esc() 는 본체의 00-md.js 를 그대로 쓴다
const LANG = /^ko\b/i.test(navigator.languages?.[0] || navigator.language || '') ? 'ko' : 'en';
const LOCALE = LANG === 'ko' ? 'ko-KR' : 'en-US';
// md.js 의 복사 단추가 부르는 t() 도 이것
function t(s, vars = {}) {
  let out = (LANG === 'ko' && SHARE_KO[s]) || s;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}
const $ = (id) => document.getElementById(id);

// 테마: 보는 기기 설정을 따른다(어두운 판 = 본체 기본 「초록」, 밝은 판 = 「밝음」)
const lightMq = matchMedia('(prefers-color-scheme: light)');
const applyTheme = () => { if (lightMq.matches) document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme; };
applyTheme();
lightMq.addEventListener('change', applyTheme);
document.documentElement.lang = LANG;
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
document.title = `${t('Shared session')} — Agent Dashboard`;
$('sh-title').textContent = t('Shared session'); // 첫 피드(또는 PIN 입장) 전에도 빈 제목이 아니게

// 보는 사람 수를 세는 난수(이 탭 하나 — 사람 · 기기를 알아내지 않는다)
// 이메일 초대는 우리 쿠키가 없어 이 난수로 센다 — 탭의 sessionStorage 에 두어 새로고침해도 같은 사람(링크 + PIN 은 서버가 입장 세션으로 센다)
const VID = (() => {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  try { const v = sessionStorage.getItem('ad-share-v'); if (/^[a-f0-9]{16}$/.test(v ?? '')) return v; const n = make(); sessionStorage.setItem('ad-share-v', n); return n; } catch { return make(); }
})();
const BUSY = { viewers: 'Too many viewers right now — retrying…', 'viewers-ip': 'Too many windows opened from the same place — retrying shortly…', requests: 'Busy — retrying…' };
const STATUS = { working: 'Working', waiting: 'Needs approval', idle: 'Idle', background: 'Background', ended: 'Ended' };
let since = '', expiresAt = 0, skew = 0, snap = null, stopped = false, cmdsOpen = false;
let focus = null; // 대시보드 보기 공유에서 고른 세션의 불투명 id(없으면 목록)
let timer = null;

const note = (text) => { $('sh-note').textContent = text; $('sh-note').hidden = !text; };
// 연결 · 인증 문제는 머리(늘 보이는 자리)에 — 목록 맨 위 안내는 아래를 보고 있으면 안 보여서, 새 내용이 안 오는 줄 모르고 지나갔다(2026-12-02 실사용)
const alertBar = (text, reopen = false, code = '') => { $('sh-alert').hidden = !text; $('sh-alert-text').textContent = text; $('sh-reopen').hidden = !reopen; $('sh-alert-code').textContent = code; };
const later = (ms) => { clearTimeout(timer); if (!stopped) timer = setTimeout(poll, ms); };

// 초대 모드의 Cloudflare Access 인증이 끝나면 피드 요청이 로그인으로 넘어가거나(302) 로그인 HTML 이 온다 —
// 그 길을 따라가지 않고(redirect: manual — 뒤에서 인증 흐름을 건드리지 않게) 알아채서, 묻기를 멈추고 링크를 다시 열라고 안내한다
const isJson = (r) => /^application\/json\b/i.test(r.headers.get('content-type') || '');
const authEnded = (r) => r.type === 'opaqueredirect' || r.redirected || ((r.status === 401 || r.status === 403) && !isJson(r)) || (r.ok && !isJson(r));

// 인증이 끝난 듯할 때(이메일 초대 — Cloudflare Access): 피드(fetch)는 Access 의 다른 주소 로그인을 따라가지 못하지만, 페이지 열기(최상위 탐색)는
// 조용히 다시 인증되거나 코드 화면으로 간다 → 처음 한 번은 페이지를 새로 고친다. 60초 안에 또 걸리면(고리 막기) · 저장소가 막혔으면 안내만.
// 안내 끝에 어떤 조건이 걸렸는지 작은 진단 코드(상태 · 종류 · 내용 종류만 — 주소 · 쿠키 · 비밀은 넣지 않는다)
const RELOAD_KEY = 'ad-share-reload';
function authLost(r) {
  stopped = true;
  const kind = (r.headers.get('content-type') || '').split(';')[0].trim();
  const code = `(${r.status} ${r.type}${r.redirected ? ' redirected' : ''}${kind ? ` ${kind}` : ''})`;
  let last = null, times = 0;
  try { last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0; times = Number(sessionStorage.getItem(`${RELOAD_KEY}-n`)) || 0; } catch { /* 저장소 막힘 — 자동 새로고침 안 함(고리가 될 수 있어서) */ }
  // 같은 탭에서 자동 새로고침은 최대 2번 — 계속 실패하면 60초마다 되풀이되지 않게(보안 검토 10)
  if (last !== null && times < 2 && Date.now() - last > 60_000) {
    try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); sessionStorage.setItem(`${RELOAD_KEY}-n`, String(times + 1)); location.reload(); return; } catch { /* 안내로 */ }
  }
  alertBar(t('Need to check sign-in again — open the link again (it may ask for an email code: enter the new code sent to the same email)'), true, code);
}

async function poll() {
  try {
    const asked = focus;
    const r = await fetch(`./feed?v=${VID}${focus ? `&s=${focus}` : ''}${since ? `&since=${since}` : ''}${window.togetherQ?.() ?? ''}`, { cache: 'no-store', redirect: 'manual' });
    if (asked !== focus) return later(0); // 그사이 목록 ↔ 세션을 바꿨으면 이 응답은 버림
    if (r.status === 404 && focus) { focus = null; since = ''; note(t('This session can\'t be viewed (locked or ended)')); return later(0); } // 세션이 잠김 · 끝남 — 목록으로
    if (r.status === 404) return end();
    if (r.status === 401 && isJson(r)) return showEnter(); // 「링크 + PIN」 입장 전(우리 서버의 JSON 401 — Access 의 HTML 401 과 다름)
    if (authEnded(r)) return authLost(r);
    if (r.status === 429) {
      const j = await r.json().catch(() => ({}));
      alertBar(t(BUSY[j.busy] ?? BUSY.requests)); // 이유는 서버가 코드로(전체 · 같은 곳 · 요청 수)
      return later(5000);
    }
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    alertBar('');
    expiresAt = j.expiresAt;
    skew = j.now - Date.now(); // 이 기기 시계가 달라도 남은 시간은 공유한 Mac 기준으로
    if (!j.same) { since = j.v; snap = j.snap; if (snap.kind === 'dash') renderDash(); else render(); }
    if (snap.kind !== 'dash') note(snap.turns.length ? '' : t('No prompts yet'));
    $('sh-back').hidden = !focus;
    meta();
    renderCrowd(j.crowd); togetherFeed(j);
  } catch {
    alertBar(t('Connection lost — retrying…'));
  }
  later(2000);
}

// 「링크 + PIN」 입장: 묻기를 멈추고 입장 화면 → 맞으면 쿠키(HttpOnly)를 받고 다시 묻는다. 닉네임은 이 브라우저에만 기억(되면)
const NAME_KEY = 'ad-share-name';
function showEnter() {
  stopped = true;
  $('sh-enter').hidden = false;
  $('sh-main').hidden = true;
  try { $('sh-name').value ||= localStorage.getItem(NAME_KEY) ?? ''; } catch { /* 저장소 막힘 */ }
  $('sh-pin').focus?.();
}
async function submitEnter(e) {
  e.preventDefault();
  const pin = $('sh-pin').value.trim(), name = $('sh-name').value.trim();
  const msg = (text) => { $('sh-enter-msg').textContent = text; };
  if (!/^\d{6}$/.test(pin)) return msg(t('Please enter the 6-digit PIN'));
  $('sh-enter-btn').disabled = true;
  try {
    const r = await fetch('./enter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin, ...(name ? { name } : {}) }), redirect: 'manual' });
    if (r.status === 404) return end();
    if (authEnded(r)) { $('sh-enter').hidden = true; $('sh-main').hidden = false; return authLost(r); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      try { if (name) localStorage.setItem(NAME_KEY, name); } catch { /* 저장소 막힘 */ }
      $('sh-enter').hidden = true;
      $('sh-main').hidden = false;
      $('sh-pin').value = '';
      msg('');
      stopped = false;
      return poll();
    }
    if (j.frozen) return msg(t('New entries are blocked — ask the person who shared this for a new PIN'));
    if (j.busy) return msg(t('Busy — please try again in a moment'));
    if (j.locked) return msg(t('Too many tries — try again in {m} min', { m: Math.ceil(j.locked / 60) }));
    if (j.wrong) return msg(t('Wrong PIN — {n} tries left', { n: j.left }));
    msg(j.name === false ? t('Nickname: up to 20 letters, numbers and spaces') : t('Could not enter — please try again'));
  } catch {
    msg(t('Could not enter — please try again'));
  } finally {
    $('sh-enter-btn').disabled = false;
  }
}
$('sh-enter').addEventListener('submit', submitEnter);

// 머리의 명단: 링크 + PIN 은 「보는 사람 N명 · 민지 (직접 입력), 익명 1 (나)」, 이메일 초대는 「인증된 사람 N명」 — 글자로만(textContent)
function renderCrowd(c) {
  if (!c) return;
  const who = (c.list ?? []).map((x) => `${x.name != null ? `${x.name} ${t('(typed)')}` : t('Anonymous {n}', { n: x.anon })}${x.me ? ` ${t('(me)')}` : ''}`);
  $('sh-crowd').textContent = c.list ? `${t('{n} watching', { n: c.count })}${who.length ? ` · ${who.join(', ')}` : ''}` : t('{n} signed in', { n: c.count });
}

function meta() {
  const left = expiresAt - (Date.now() + skew);
  $('sh-exp').textContent = left < 60_000 ? t('Expires in under a minute') : t('Expires in {n} min', { n: Math.ceil(left / 60_000) });
}

// 꺼짐 · 만료: 이미 받은 내용도 지운다(공유한 사람이 끈 뒤엔 남기지 않게)
function end() {
  stopped = true;
  $('sh-enter').hidden = true;
  $('sh-main').hidden = false;
  snap = null;
  $('sh-turns').innerHTML = '';
  $('sh-cmds').innerHTML = '';
  document.querySelector('.sh-meta').hidden = true;
  $('sh-dot').className = 'dot-s ended';
  $('sh-status').textContent = '';
  alertBar('');
  $('sh-title').textContent = t('This share has ended');
  note(t('The owner turned it off or it expired. Ask for a new link if you need it.'));
}

const when = (at) => new Date(at).toLocaleString(LOCALE, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function render() {
  $('sh-dash').hidden = true;
  const main = document.scrollingElement;
  const atBottom = main.scrollHeight - main.scrollTop - main.clientHeight < 120; // 아래를 보고 있었을 때만 새 내용으로 따라 내려간다
  const who = snap.tool === 'codex' ? 'CODEX' : 'CLAUDE';
  $('sh-title').textContent = snap.title || t('Shared session');
  $('sh-dot').className = `dot-s ${snap.status}`;
  $('sh-status').textContent = t(STATUS[snap.status] ?? 'Ended');
  $('sh-status').dataset.s = snap.status;
  $('sh-turns').innerHTML = snap.turns.map((h) => `
    <article class="sh-turn">
      <div class="sh-time"><span>${esc(when(h.at))}</span>${h.tools ? `<span class="sh-tools">${esc(t('tools {n}×', { n: h.tools }))}</span>` : ''}</div>
      <div class="ask"><div class="ask-who">${esc(h.from ? t('From {name}', { name: h.from }) : t('You'))}</div><div class="ask-p">${esc(h.prompt)}</div></div>
      ${h.reply ? `<div class="who">${who}</div><div class="r md">${md(h.reply)}</div>` : ''}
    </article>`).join('');
  const cmds = snap.commands;
  $('sh-cmds').innerHTML = cmds.length ? `<details class="sh-cmds"${cmdsOpen ? ' open' : ''}><summary>${esc(t('{n} commands run (this turn)', { n: cmds.length }))}</summary><ul>${cmds.map((c) => `
    <li class="${c.error ? 'err' : c.done ? 'ok' : 'run'}"><span class="mark" aria-label="${esc(c.error ? t('failed') : c.done ? '' : t('running'))}">${c.error ? '✕' : c.done ? '✓' : '…'}</span><code>${esc(c.command)}</code>${c.description ? `<span class="desc">${esc(c.description)}</span>` : ''}</li>`).join('')}</ul></details>` : '';
  if (atBottom || !main.dataset.seen) { main.scrollTop = main.scrollHeight; main.dataset.seen = '1'; }
}

// 명령 요약을 펼친 채로 두기(2초마다 다시 그려도) · 코드 블록 복사
document.addEventListener('toggle', (e) => { if (e.target.classList?.contains('sh-cmds')) cmdsOpen = e.target.open; }, true);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('.copy-code');
  if (!b) return;
  try {
    await navigator.clipboard.writeText(b.previousElementSibling.textContent);
    b.classList.add('done');
    b.title = t('Copied');
    setTimeout(() => { b.classList.remove('done'); b.title = t('Copy code'); }, 1500);
  } catch { /* 복사 권한 없음 — 그대로 */ }
});
setInterval(() => { if (!stopped && expiresAt) meta(); }, 15_000);
poll();
