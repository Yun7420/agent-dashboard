// ⋯ 메뉴(세션 정보 · 이름 바꾸기 · 잠그기 · 종료) — 읽기 창과 터미널 창이 같이 쓴다
const menuHide = () => { for (const id of ['#more-menu', '#d-meta']) $(id).classList.remove('show'); };
for (const id of ['#read-view', '#term-view']) $(id).addEventListener('cancel', (e) => { if (menuShown()) { e.preventDefault(); menuHide(); } }); // Esc 는 메뉴 · 세션 정보가 먼저
// 메뉴 항목을 누르면 메뉴는 닫는다(항목 단추가 stopPropagation 해도 닫히게 잡기 단계에서)
$('#more-btn').addEventListener('click', (e) => { e.stopPropagation(); $('#d-meta').classList.remove('show'); $('#more-menu').classList.toggle('show'); });
$('#more-menu').addEventListener('click', () => { $('#more-btn').focus(); $('#more-menu').classList.remove('show'); }, true); // 초점은 ⋯ 로 — 여는 창이 닫히면 여기로 돌아온다
$('#d-info-btn').addEventListener('click', (e) => { e.stopPropagation(); renderInfo(); $('#d-meta').classList.toggle('show'); });
document.addEventListener('click', (e) => {
  if (!e.composedPath().includes($('#d-meta'))) $('#d-meta').classList.remove('show'); // 누른 순간의 경로 — 복사 단추는 누르면 그림이 바로 바뀐다
  if (!e.target.closest('#more-menu')) $('#more-menu').classList.remove('show');
});
// 세션 닫기
$('#end-session').addEventListener('click', () => { const s = menuSel(); if (s) askClose(s.key); });
let closing = null;
function askClose(key) {
  const s = state.sessions.find((x) => x.key === key);
  if (!s) return;
  if (s.status === 'ended') {
    pref.hidden = [...new Set([...pref.hidden, key])];
    savePref();
    renderList(); renderGraph();
    toast(t('Hidden from the list (the log is kept)'));
    return;
  }
  if (!s.tmux) {
    toast(s.ide ? t('This session runs in an editor. Close its tab in Cursor') : t('This session is outside tmux. Close it with /exit in that terminal'));
    return;
  }
  closing = key;
  $('#cl-title').textContent = t('Close “{s}”', { s: s.title });
  const shell = s.tool === 'term'; // 터미널은 창째 닫힌다 — 그 안의 claude 를 끝낼 때(s.term)와 헷갈리지 않게
  $('#cl-body').innerHTML = shell ? [
    s.status === 'working' ? `<b style="color:var(--waiting)">⚠ ${t('A command is running in it.')}</b>` : '',
    t('Ends this terminal. A command running in it stops too, and it cannot be reopened.'),
  ].filter(Boolean).join('<br>') : [
    s.term ? `<b>${t('Only {a} ends. The terminal it runs in stays open.', { a: esc(kindOf(s.tool).label) })}</b>` : '',
    s.status === 'working' ? `<b style="color:var(--waiting)">⚠ ${t('It is working now. Closing stops the task midway.')}</b>` : '',
    s.status === 'waiting' ? `<b style="color:var(--waiting)">${t('A prompt is open. Approve or reject it before closing.')}</b>` : '',
    t('Sends <code>/exit</code> to the session to end it normally. Running loops · background tasks stop too.'),
    t('The conversation log stays, so you can reopen it later with {cmd}.', { cmd: `<code>claude --resume ${esc(s.id)}</code>` }),
    t('If a loop is running, Claude shows a confirm prompt → choose in the terminal window.'),
  ].filter(Boolean).join('<br>');
  $('#cl-ok').disabled = s.status === 'waiting';
  openModal($('#close-dlg'));
}
$('#close-dlg').addEventListener('close', async () => {
  if ($('#close-dlg').returnValue !== 'ok' || !closing) return;
  const key = closing;
  closing = null;
  try { await api('/api/cmd/close', { key }); toast(key.startsWith('term:') ? t('Terminal closed') : t('End command sent')); }
  catch (err) { toast(err.message); }
});

// 새 세션
document.addEventListener('click', (e) => { if (e.target.closest('[data-new-session]')) $('#new-session').click(); }); // 빈 상태의 「+ 새 세션」
// 종류: 'claude' · 'term'(내 셸 — 고를 것이 없다. 늘 홈 폴더에서, 이름 · 셸은 서버가 정한다). cwd: 미리 채울 폴더 · made(key): 만들었을 때(터미널 창의 ＋, 31-term-shell.js)
let spawning = {}; // 지금 연 「새 작업」 창 { kind, made }
function spawnKind(kind) {
  spawning.kind = kind;
  const term = kind === 'term';
  for (const b of $('#sp-kind').querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
  $('#sp-agent').hidden = term;
  $('#sp-cwd').required = !term; // 숨긴 칸이 비었다고 「실행」이 막히지 않게
  $('#sp-t').textContent = term ? t('New terminal') : t('New task');
}
function openSpawn({ cwd = '', made, opener } = {}) {
  spawning = { made };
  spawnKind('claude');
  const dirs = [...new Set((state?.sessions || []).map((s) => s.cwd).filter(Boolean))];
  $('#cwd-list').innerHTML = dirs.map((d) => `<option value="${esc(d)}">`).join('');
  fillModels($('#sp-model'), `<option value="">${t('Use default')}</option>`); // 06-history.js
  $('#sp-cwd').value = cwd;
  openModal($('#spawn-dlg'), opener);
  $('#sp-cwd').focus(); // 첫 자리가 종류 단추면 폴더를 바로 칠 수 없다
}
// 만들기: 답이 올 때까지 또 누른 것은 버린다(둘이 열리지 않게)
let spawnBusy = false;
async function spawnNow(body, made) {
  if (spawnBusy) return;
  spawnBusy = true;
  try {
    const { key } = JSON.parse(await api('/api/cmd/spawn', body));
    $('#spawn-dlg').close(); // 칸 비우기는 아래 close 에서
    toast(body.kind === 'term' ? t('Terminal started. It opens in a few seconds') : t('Agent started. It shows up in the list in a few seconds'));
    made?.(key);
    pendingSelect = key;
  } catch (err) { toast(err.message); } finally { spawnBusy = false; }
}
$('#new-session').addEventListener('click', () => openSpawn());
$('#sp-kind').addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) spawnKind(b.dataset.kind); });
$('#spawn-form').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const { kind, made } = spawning;
  await spawnNow(kind === 'term' ? { kind } : { cwd: $('#sp-cwd').value, name: $('#sp-name').value, model: $('#sp-model').value, prompt: $('#sp-prompt').value }, made);
});
$('#spawn-dlg').addEventListener('close', () => $('#spawn-form').reset()); // 닫히면(취소 · × · Esc · 실행 뒤) 다 비움 — 취소 뒤 다시 열면 값이 남았다(12-11). 첫 프롬프트 돌려놓기는 닫힌 동안 넣어 그대로 보임
let pendingSelect = null;
// 새 세션에 첫 프롬프트를 넣지 못했으면(입력칸이 10분 안에 안 뜸 · 창이 닫힘 — 서버 state.firstPrompts) 쓴 글이 사라지지 않게
// 「새 작업」 창의 첫 프롬프트 칸으로 돌려놓고 알림을 길게 띄운다. 받았다고 알리면 서버는 글을 지운다(상태에 오래 남지 않게)
const fpSeen = new Set();
function restoreFirstPrompts(list) {
  for (const f of list ?? []) {
    if (fpSeen.has(f.key)) continue;
    fpSeen.add(f.key);
    const name = f.title || f.key.split(':')[1].slice(0, 8);
    $('#sp-prompt').value = f.text;
    toast(`[${name}] ${t('Could not deliver the first message — the text is back in New task')}`, 10000);
    api('/api/cmd/first-prompt-ack', { key: f.key }).catch(() => fpSeen.delete(f.key));
  }
}
// 마크다운 변환 md() 는 00-md.js
// 읽기 창: 서버에서 받은 묶음(hist)만 그린다. 「이전 기록 더 보기」는 다음 묶음을 받아 뒤에 붙인다
function renderHistory() {
  if (hist.key !== selected) { $('#log-list').innerHTML = `<div class="commit"><span class="m">${t('Reading log…')}</span></div>`; return; }
  if (hist.error && !hist.items.length) { $('#log-list').innerHTML = `<div class="commit"><span class="m">${t('Could not read the log')} — ${esc(hist.error)}</span></div>`; return; }
  const left = hist.total - hist.items.length;
  const more = hist.next != null ? `<div class="commit" style="text-align:center"><button class="more" type="button" id="hist-more">${t('Show {n} earlier ({left} left)', { n: Math.min(80, left), left })}</button></div>` : '';
  const was = new Map([...$('#log-list').querySelectorAll('[data-n]')].map((e) => [e.dataset.n, e.offsetHeight])); // 보던 자리가 튀지 않게(04-read.css)
  $('#log-list').innerHTML = hist.items.map((h) => `
    <div class="commit" data-n="${h.n}"${was.has(String(h.n)) ? ` style="--h:${was.get(String(h.n))}px"` : ''}>
      <div class="m"><span class="sha">#${h.n}</span><span>${new Date(h.at).toLocaleString(LOCALE)}</span></div>
      ${askBubble(h.prompt, h.from)}
      ${h.reply ? `<div class="who">CLAUDE</div><div class="r md">${md(h.reply)}</div>` : ''}
    </div>`).join('') + more || emptyLine(hist.q ? t('No matching prompts') : t('No prompts yet'));
}
$('#log-list').addEventListener('click', async (e) => {
  if (e.target.id !== 'hist-more' || !selected) return;
  e.target.disabled = true;
  e.target.textContent = t('Reading…');
  if (await loadHistory(selected, true)) renderHistory();
});
// 읽기 창 닫기(✕ · Esc · 바깥 누름은 창의 close 로, 다른 세션을 열 때는 바로) — 초점은 그 세션 카드로(06-history.js select)
function closeRead() {
  if (!selected) return;
  selected = null; $('#view-note').hidden = true;
  if ($('#read-view').open) $('#read-view').close();
  panelPlace();
  menuHide(); renderList(); renderGraph();
}
$('#read-view').addEventListener('close', () => { if (!$('#read-view').open) closeRead(); }, true); // 늦게 온 닫힘 — 그 사이 다른 세션을 열었으면 그대로. 잡기 단계: 목록이 제자리로 온 뒤에 초점이 간다(01-core.js modalClosed)
document.addEventListener('click', (e) => {
  const tg = e.target.closest('[data-toggle]');
  if (tg) { const k = tg.dataset.toggle; pref.expandSubs[k] = !pref.expandSubs[k]; savePref(); renderGraph(); return; }
  const x = e.target.closest('[data-close]');
  if (x) { e.stopPropagation(); askClose(x.dataset.close); return; }
  const d = e.target.closest('#graph [data-dir]');
  if (d) { openDirMenu(d.dataset.dir, e.clientX, e.clientY); return; }
  const el = e.target.closest('[data-key]');
  if (el && (el.closest('#list') || el.closest('#graph'))) openSession(el.dataset.key);
});

// 프로젝트 박스 → 이 폴더를 VS Code · Cursor · Finder 로 열기 (설치된 것만 보여 줌)
function openDirMenu(dir, x, y) {
  const apps = envData?.editors?.length ? envData.editors : [{ id: 'finder', label: 'Finder' }];
  const m = $('#dir-menu');
  m.innerHTML = `<div class="dm-path" title="${esc(dir)}">${esc(tilde(dir))}</div>` +
    apps.map((a) => `<button type="button" data-open-app="${esc(a.id)}">${t(a.id === 'finder' ? 'Show in {app}' : 'Open in {app}', { app: esc(a.label === 'File manager' ? t('File manager') : a.label) })}</button>`).join('');
  m.dataset.dir = dir;
  m.classList.add('show');
  const r = m.getBoundingClientRect(); // 누른 자리 근처에, 화면 밖으로 나가지 않게
  m.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
  m.style.top = `${Math.min(y + 8, innerHeight - r.height - 8)}px`;
}
document.addEventListener('click', async (e) => {
  const m = $('#dir-menu');
  if (!m.classList.contains('show')) return;
  const b = e.target.closest('[data-open-app]');
  if (b) {
    m.classList.remove('show');
    try { toast(await api('/api/cmd/open-dir', { dir: m.dataset.dir, app: b.dataset.openApp })); }
    catch (err) { toast(err.message); }
    return;
  }
  if (!e.target.closest('#dir-menu, #graph [data-dir]')) m.classList.remove('show');
});
