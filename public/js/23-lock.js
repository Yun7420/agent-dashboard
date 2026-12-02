// 세션 잠금(화면): 세션 ⋯ 「이 세션 잠그기」 창 · 패널 잠금 화면(비밀번호 · 남은 시도) · 풀린 동안 남은 시간 + 「지금 잠그기」 · 설정의 「잠긴 세션」 목록.
// 막는 일은 서버가 한다(lib/session-lock.mjs · lock-api.mjs — SSE 에 내용 없음 · 기록 · 명령 423). 여기서는 보여 주기와,
// 이 브라우저가 그 세션을 풀면 2초마다 /api/lock/session 으로 그 세션의 전체 상태를 받아 02-lock.js 에 두는 일만. 풀기는 세션마다 따로(다른 잠긴 세션은 다시 물음)
let lockInfo = null; // GET /api/lock — { hasPassword, locked: [이름], open: { 세션 key: 만료 }, blockedFor, left, now }
let lockPoll = null;
const lockErr = (err) => { try { return JSON.parse(err.message); } catch { return { error: err.message }; } };
const lockSel = () => state?.sessions?.find((s) => s.key === selected) ?? null;
// 잠금 화면 문구(틀림 · 남은 시도 · 막힘): 있을 때만 보인다 — 빈 줄을 미리 두지 않게
const lockMsg = (text) => { $('#lock-msg').textContent = text; $('#lock-msg').hidden = !text; };

async function loadLock() {
  try { lockInfo = JSON.parse(await api('/api/lock')); } catch { return; }
  // 서버 시계 기준 남은 시간을 이 기기 시계로 — 세션마다. 서버에 없는(만료 · 다른 곳에서 잠금) 세션은 잠긴 판으로
  lockOpen.until = new Map(Object.entries(lockInfo.open ?? {}).map(([k, u]) => [k, Date.now() + (u - lockInfo.now)]));
  for (const k of [...lockOpen.full.keys()]) if (!lockOpen.until.has(k)) lockClear(state, k);
  renderLock();
  renderLockList();
}

// 풀린 세션의 전체 상태(고른 세션이 잠겼고 이 브라우저가 풀었을 때만) — 끝나면 다시 잠긴 화면
async function pullUnlocked() {
  clearTimeout(lockPoll);
  lockPoll = null;
  const s = lockSel();
  if (!s?.locked || !lockLive(s.key)) return;
  try {
    lockOpen.full.set(s.key, { ...JSON.parse(await api(`/api/lock/session?key=${encodeURIComponent(s.key)}`)), unlockedView: true });
  } catch {
    lockOpen.until.delete(s.key); // 서버가 거절(만료 · 다른 곳에서 잠금) — 그 세션만 다시 잠긴 화면
    lockClear(state, s.key);
  }
  lockOverlay(state);
  render();
  renderLock();
  if (lockLive(s.key)) lockPoll = setTimeout(pullUnlocked, 2000);
}

// 잠긴 판을 받으면(다른 탭에서 잠금 · 해제 만료 · 지금 잠그기) 이 패널이 이미 받아 둔 그 세션의 내용을 지운다 — 화면 DOM 과 메모리 캐시 모두(보안 검토 9)
let wipedKey = null;
function wipeSealed(key) {
  if (wipedKey === key) return;
  wipedKey = key;
  for (const id of ['#log-list', '#pane', '#now-prompt', '#now-reply', '#now-changes', '#approve-card', '#approve-btns']) $(id).innerHTML = '';
  delete $('#pane').dataset.seen;
  promptLog = []; // 01-core
  Object.assign(hist, { key: null, items: [], total: 0, next: null, error: null }); // 06-history
  Object.assign(chg, { want: '', key: null, data: null }); // 08-now
}

// 잠긴 세션을 열면 입력 칸에 바로 커서 — 넓은 화면만(휴대폰은 키보드가 저절로 뜨지 않게), 다른 입력 칸을 쓰는 중이면 뺏지 않음
let lockFocusKey = null;
function focusLockPw(key) {
  if (lockFocusKey === key) return;
  lockFocusKey = key;
  lockMsg(''); // 다른 잠긴 세션으로 옮기면 앞 세션의 문구 · 펼친 안내는 지운다
  $('#lock-reset').hidden = true;
  $('#lock-forgot').setAttribute('aria-expanded', 'false');
  const a = document.activeElement;
  if (innerWidth > 860 && !(a && a !== $('#lock-pw') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) $('#lock-pw').focus();
}

function renderLock() {
  const s = lockSel();
  const shut = sealed(s);
  if (shut) wipeSealed(s.key); else wipedKey = lockFocusKey = null;
  $('#drawer').classList.toggle('sealed', shut);
  $('#lock-screen').hidden = !shut;
  if (shut) {
    focusLockPw(s.key); // 잠금 화면을 보인 뒤에(숨긴 칸에는 초점이 가지 않는다)
    $('#lock-wait').hidden = s.status !== 'waiting'; // 승인 필요여도 내용은 풀기 전까지 숨김
    const blocked = lockInfo?.blockedFor ? Math.ceil(lockInfo.blockedFor / 60) : 0;
    $('#lock-go').disabled = Boolean(blocked);
    if (blocked) lockMsg(t('Too many wrong tries — try again in {m} min', { m: blocked }));
  }
  const open = Boolean(s?.locked && !shut && lockLive(s.key)); // 이 세션의 풀림만(다른 잠긴 세션과 따로)
  $('#lock-bar').hidden = !open;
  if (open) $('#lock-left').textContent = t('Unlocked · {m} min left', { m: Math.ceil((lockOpen.until.get(s.key) - Date.now()) / 60_000) });
  // 메뉴: 이미 잠긴 세션엔 「이 세션 잠그기」 없음, 잠긴 채면 터미널 · 공유 · 종료도 숨김(서버도 거절)
  $('#lock-open').hidden = !s || Boolean(s.locked);
  $('#share-open').hidden = $('#end-session').hidden = shut;
  if (shut) $('#open-term').hidden = true;
}

// 1초마다: 남은 시간 · 만료(만료면 풀린 전체 상태를 버리고 잠긴 화면) · 고른 세션이 바뀌면 받기 시작
setInterval(() => {
  let gone = false;
  for (const [k, u] of [...lockOpen.until]) if (u <= Date.now()) { lockOpen.until.delete(k); lockClear(state, k); gone = true; } // 만료된 세션만
  if (gone) render();
  if (!lockPoll && lockSel()?.locked && lockLive(lockSel().key)) pullUnlocked();
  renderLock();
}, 1000);

$('#lock-screen').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('#lock-pw').value;
  $('#lock-pw').value = '';
  if (!pw) return;
  try {
    await api('/api/lock/unlock', { key: selected, password: pw }); // 이 세션만
    lockMsg('');
    await loadLock();
    pullUnlocked();
  } catch (err) {
    const j = lockErr(err);
    lockMsg(j.blocked ? t('Too many wrong tries — try again in {m} min', { m: Math.ceil(j.blocked / 60) }) : j.wrong ? t('Wrong password — {n} tries left', { n: j.left }) : (j.error ?? ''));
    loadLock();
  }
});
// 「비밀번호를 잊었나요?」: 새 창 없이 그 자리에 lock reset 안내를 펼치고 접는다
$('#lock-forgot').addEventListener('click', () => {
  const open = $('#lock-reset').hidden;
  $('#lock-reset').hidden = !open;
  $('#lock-forgot').setAttribute('aria-expanded', String(open));
});
$('#lock-now').addEventListener('click', async () => {
  const key = selected;
  try { await api('/api/lock/relock', { key }); } catch { /* 다음 확인 때 */ }
  lockOpen.until.delete(key); // 이 세션만 다시 잠금
  lockClear(state, key);
  render();
  loadLock();
});

// 이 세션 잠그기: 비밀번호가 없으면 두 번 넣어 정하고, 있으면 한 번 확인
function openLockDlg(s) {
  if (!s) return;
  const first = !lockInfo?.hasPassword;
  $('#lock-sess').textContent = t('Session: {title}', { title: s.title });
  $('#lock-first').hidden = $('#lock-p2').hidden = $('#lock-p2-l').hidden = !first;
  $('#lock-p1').autocomplete = first ? 'new-password' : 'current-password';
  $('#lock-p1').value = $('#lock-p2').value = '';
  $('#lock-form-msg').textContent = '';
  $('#lock-dlg').dataset.key = s.key;
  openModal($('#lock-dlg'));
}
$('#lock-open').addEventListener('click', () => openLockDlg(lockSel()));
// 대시보드 보기 공유 창의 「이렇게 보여요」 줄마다 「잠그기」(22-share.js) — 같은 잠그기 창
document.addEventListener('click', (e) => { const b = e.target.closest('[data-lock-key]'); if (b) openLockDlg(state?.sessions?.find((s) => s.key === b.dataset.lockKey)); });
$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const first = !lockInfo?.hasPassword;
  const body = { key: $('#lock-dlg').dataset.key, password: $('#lock-p1').value, ...(first ? { confirm: $('#lock-p2').value } : {}) };
  $('#lock-p1').value = $('#lock-p2').value = '';
  try {
    await api('/api/lock/add', body);
    // SSE 의 잠긴 판(최대 2초 뒤)을 기다리지 않고 지금 상태에서도 잠긴 판으로 — 그 사이 패널이 화면 · 기록을 묻지 않게
    state.sessions = state.sessions.map((s) => (s.key === body.key ? { key: s.key, tool: s.tool, toolLabel: s.toolLabel, id: s.id, title: s.title, project: s.project, cwd: s.cwd, status: s.status, lastAt: s.lastAt, tmux: s.tmux ? { locked: true } : null, subagents: [], locked: true } : s));
    render();
    $('#lock-dlg').close();
    toast(t('Locked — the dashboard will not show it until you unlock'));
    lockOpen.until.delete(body.key);
    lockClear(state, body.key);
    await loadLock();
  } catch (err) {
    const j = lockErr(err);
    $('#lock-form-msg').textContent = j.wrong ? t('Wrong password — {n} tries left', { n: j.left }) : j.blocked ? t('Too many wrong tries — try again in {m} min', { m: Math.ceil(j.blocked / 60) }) : (j.error ?? '');
  }
});

// 설정의 「잠긴 세션」: 빼기는 그 자리에서 비밀번호를 받아 확인
function renderLockList() {
  const ul = $('#lock-list');
  const names = lockInfo?.locked ?? [];
  ul.innerHTML = names.length ? names.map((n) => `<li><span class="ln">${esc(n)}</span><button type="button" class="ghost" data-lock-rm="${esc(n)}">${t('Remove')}</button></li>`).join('') : `<li class="empty">${t('None')}</li>`;
  $('#lock-all').hidden = !lockOpen.until.size; // 이 브라우저가 푼 세션이 있을 때만
}
// 모두 잠그기: 이 브라우저가 푼 세션을 한 번에 다시 잠근다
$('#lock-all').addEventListener('click', async () => {
  try { await api('/api/lock/relock', { all: true }); } catch { /* 다음 확인 때 */ }
  lockOpen.until.clear();
  lockClear();
  render();
  loadLock();
});
$('#lock-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lock-rm]');
  if (!b) return;
  const li = b.closest('li');
  li.innerHTML = `<span class="ln">${esc(b.dataset.lockRm)}</span><form class="lock-rm"><input type="password" maxlength="200" autocomplete="current-password" aria-label="${t('Lock password')}" placeholder="${t('Lock password')}"><button type="submit" class="primary">${t('Remove')}</button></form><span class="lock-msg"></span>`;
  li.querySelector('form').dataset.title = b.dataset.lockRm;
  li.querySelector('input').focus();
});
$('#lock-list').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.closest('form.lock-rm');
  const pw = f.querySelector('input').value;
  try {
    await api('/api/lock/remove', { title: f.dataset.title, password: pw });
    toast(t('Lock removed'));
    await loadLock();
  } catch (err) {
    const j = lockErr(err);
    f.querySelector('input').value = '';
    f.parentElement.querySelector('.lock-msg').textContent = j.wrong ? t('Wrong password — {n} tries left', { n: j.left }) : j.blocked ? t('Too many wrong tries — try again in {m} min', { m: Math.ceil(j.blocked / 60) }) : (j.error ?? '');
  }
});

loadLock();
