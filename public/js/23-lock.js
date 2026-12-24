// 세션 잠금(화면): 세션 ⋯ 「이 세션 잠그기」 창 · 비밀번호 창(남은 시도) · 메뉴의 「지금 잠그기」 · 설정의 「잠긴 세션」 목록.
// 막는 일은 서버가 한다(lib/session-lock.mjs · lock-api.mjs — SSE 에 내용 없음 · 기록 · 명령 423). 여기서는 보여 주기와,
// 이 브라우저가 그 세션을 풀면 2초마다 /api/lock/session 으로 그 세션의 전체 상태를 받아 02-lock.js 에 두는 일만. 풀기는 세션마다 따로(다른 잠긴 세션은 다시 물음)
let lockInfo = null; // GET /api/lock — { hasPassword, locked: [이름], open: { 세션 key: 만료 }, blockedFor, left, now }
let lockPoll = null, pwKey = null, pwNext = openSession; // 비밀번호를 묻는(맞게 넣고 전체 상태를 기다리는) 세션 · 풀리면 부를 것(26-rules.js 는 「기억」 창)
const pwSel = () => state?.sessions?.find((s) => s.key === pwKey) ?? null;
// 서버의 거절(틀림 · 남은 시도 · 막힘) → 문구
const lockWhy = (err) => { let j; try { j = JSON.parse(err.message); } catch { j = { error: err.message }; } return j.blocked ? t('Too many wrong tries — try again in {m} min', { m: Math.ceil(j.blocked / 60) }) : j.wrong ? t('Wrong password — {n} tries left', { n: j.left }) : (j.error ?? ''); };
// 비밀번호 창 문구(틀림 · 남은 시도 · 막힘): 있을 때만 보인다 — 빈 줄을 미리 두지 않게
const lockMsg = (text) => { $('#lock-msg').textContent = text; $('#lock-msg').hidden = !text; };

async function loadLock() {
  try { lockInfo = JSON.parse(await api('/api/lock')); } catch { return; }
  // 서버 시계 기준 남은 시간을 이 기기 시계로 — 세션마다. 서버에 없는(만료 · 다른 곳에서 잠금) 세션은 잠긴 판으로
  lockOpen.until = new Map(Object.entries(lockInfo.open ?? {}).map(([k, u]) => [k, Date.now() + (u - lockInfo.now)]));
  for (const k of [...lockOpen.full.keys()]) if (!lockOpen.until.has(k)) lockClear(state, k);
  renderLock();
  renderLockList();
}

// 풀린 세션의 전체 상태(방금 푼 · 읽기 창 · 터미널 창 · 「기억」 창이 보여 주는 세션을 이 브라우저가 풀었을 때만) — 끝나면 다시 잠긴 화면
async function pullUnlocked() {
  clearTimeout(lockPoll); lockPoll = null;
  const s = pwSel() ?? rulesSel() ?? menuSel();
  if (!s?.locked || !lockLive(s.key)) return;
  try {
    lockOpen.full.set(s.key, { ...JSON.parse(await api(`/api/lock/session?key=${encodeURIComponent(s.key)}`)), unlockedView: true });
  } catch {
    lockGone(s.key); // 서버가 거절(만료 · 다른 곳에서 잠금) — 그 세션만 다시 잠긴 판
  }
  lockOverlay(state);
  render();
  renderLock();
  if (lockLive(s.key)) lockPoll = setTimeout(pullUnlocked, 2000);
}

// 잠긴 판을 받으면(다른 탭에서 잠금 · 해제 만료 · 지금 잠그기) 이 화면이 이미 받아 둔 그 세션의 내용을 지운다 — 화면 DOM 과 메모리 캐시 모두(보안 검토 9)
let wipedKey = null;
function wipeSealed(key) {
  if (wipedKey === key) return;
  wipedKey = key;
  // 그린 기억(setHtml 의 drawn)도 같이 지운다 — 남아 있으면 다시 풀었을 때 같은 내용이라 다시 그리지 않아 빈 채였다(2026-12-07 실제 0.1.24)
  for (const id of ['#rv-t', '#log-list']) { $(id).innerHTML = ''; forget($(id)); }
  Object.assign(hist, { key: null, items: [], total: 0, next: null, error: null }); // 06-history
}

// 잠긴 세션을 열면 비밀번호부터(28-term.js 의 open-session). 이미 푼 세션이면(새로 고침 뒤) 묻지 않고 전체 상태만 받는다.
// null 이면 거둔다 — 기다리는 사이 창을 닫거나 다른 세션을 열었으면 풀려도 열지 않게
function askUnlock(s, next = openSession) {
  pwKey = s?.key ?? null; pwNext = next;
  if ($('#unlock-dlg').open) $('#unlock-dlg').close();
  if (s) { renderLock(); pullUnlocked(); }
}
function openPwDlg(s) {
  lockMsg(''); $('#lock-pw').value = '';
  tipHide(); // 「잊으셨나요?」 말풍선이 뜬 채 창이 닫혔으면 다시 열 때 남아 있지 않게
  openModal($('#unlock-dlg'), { isConnected: true, focus: () => focusCard(s.key) });
  if (innerWidth > 860) $('#lock-pw').focus(); // 휴대폰은 키보드가 저절로 뜨지 않게
}

function renderLock() {
  if (sealedKey(lastSelected)) wipeSealed(lastSelected); else wipedKey = null;
  if (sealedKey(selected)) { const key = selected; closeRead(); openSession(key); } // 보던 세션이 잠겼으면(만료 · 다른 탭) 닫고 다시 묻는다 · 「기억」 창도(26-rules.js)
  if (sealedKey(rulesKey)) window.dispatchEvent(new CustomEvent('rules-shut'));
  const p = pwSel();
  if (pwKey && !sealed(p)) { const key = pwKey, next = pwNext; askUnlock(null); if (p) next(key); } // 풀렸다 — 바로 그 세션으로
  else if (p) {
    if (!$('#unlock-dlg').open && !lockLive(p.key)) openPwDlg(p);
    $('#lock-wait').hidden = p.status !== 'waiting'; // 승인 필요여도 내용은 풀기 전까지 숨김
    const blocked = lockInfo?.blockedFor ? Math.ceil(lockInfo.blockedFor / 60) : 0;
    $('#lock-go').disabled = Boolean(blocked);
    if (blocked) lockMsg(t('Too many wrong tries — try again in {m} min', { m: blocked }));
  }
  // 메뉴: 풀어 둔 세션이면 「지금 잠그기」(남은 시간은 말풍선) · 종료는 대시보드가 끝낼 수 있는 세션만
  const m = menuSel(), open = Boolean(m?.locked && lockLive(m.key));
  $('#lock-open').hidden = !m || sealed(m);
  $('#lock-open-t').textContent = open ? t('Lock now') : t('Lock this session');
  $('#lock-open').title = open ? t('Unlocked · {m} min left', { m: Math.ceil((lockOpen.until.get(m.key) - Date.now()) / 60_000) }) : '';
  $('#end-session').hidden = !m?.tmux || m.status === 'ended' || sealed(m);
}

// 1초마다: 남은 시간 · 만료(만료면 풀린 전체 상태를 버리고 잠긴 화면) · 고른 세션이 바뀌면 받기 시작
setInterval(() => {
  let gone = false;
  for (const [k, u] of [...lockOpen.until]) if (u <= Date.now()) { lockOpen.until.delete(k); lockClear(state, k); gone = true; } // 만료된 세션만
  if (gone) render();
  const s = pwSel() ?? rulesSel() ?? menuSel();
  if (!lockPoll && s?.locked && lockLive(s.key)) pullUnlocked();
  renderLock();
}, 1000);

$('#lock-screen').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('#lock-pw').value, key = pwKey;
  $('#lock-pw').value = '';
  if (!pw || !key) return;
  try {
    await api('/api/lock/unlock', { key, password: pw }); // 이 세션만
    await loadLock();
    pullUnlocked();
  } catch (err) {
    lockMsg(lockWhy(err));
    loadLock();
  }
});
// 「비밀번호를 잊으셨나요?」의 안내(비밀번호 창 · 설정의 목록): 말풍선(13-controls.js)과 화면 낭독기 설명에 같은 글
for (const b of document.querySelectorAll('.lock-forgot')) for (const a of ['data-tip', 'aria-description']) b.setAttribute(a, t('Run agent-dashboard lock reset in a terminal.'));
// 잠근 세션을 보던 창을 닫는다(내가 잠갔으니 다시 묻지 않는다)
function lockShut(key) {
  window.dispatchEvent(new CustomEvent('session-shut', { detail: key })); // 터미널 창은 그 칸만(29-term-split.js)
  if (selected === key) closeRead();
}
async function relock(key) {
  lockShut(key);
  try { await api('/api/lock/relock', { key }); } catch { /* 다음 확인 때 */ }
  lockGone(key);
  loadLock();
}
function lockGone(key) { lockOpen.until.delete(key); lockClear(state, key); render(); } // 이 세션만 다시 잠긴 판으로 — 풀림 표식을 여기서 지우면 1초 타이머는 만료를 못 보니 바로 그린다
// 서버가 터미널을 잠김으로 닫았다(만료 · 다른 탭에서 잠금): 비밀번호부터. 잠긴 판이 아직 안 왔으면 알리기만 — 다시 열다 또 거절당하지 않게
function lockLost(key) {
  lockGone(key);
  if (sealedKey(key)) openSession(key); else toast(t('Locked session'));
}
$('#unlock-dlg').addEventListener('close', () => { if (!$('#unlock-dlg').open) pwKey = null; });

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
$('#lock-open').addEventListener('click', () => { const s = menuSel(); if (s?.locked) relock(s.key); else openLockDlg(s); }); // 풀어 둔 세션이면 비밀번호 없이 다시 잠근다
$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const first = !lockInfo?.hasPassword;
  const body = { key: $('#lock-dlg').dataset.key, password: $('#lock-p1').value, ...(first ? { confirm: $('#lock-p2').value } : {}) };
  $('#lock-p1').value = $('#lock-p2').value = '';
  try {
    await api('/api/lock/add', body);
    // SSE 의 잠긴 판(최대 2초 뒤)을 기다리지 않고 지금 상태에서도 잠긴 판으로 — 그 사이 기록을 묻지 않게
    state.sessions = state.sessions.map((s) => (s.key === body.key ? { key: s.key, tool: s.tool, id: s.id, title: s.title, project: s.project, cwd: s.cwd, status: s.status, lastAt: s.lastAt, tmux: s.tmux ? { locked: true } : null, subagents: [], locked: true } : s));
    render();
    $('#lock-dlg').close();
    lockShut(body.key);
    toast(t('Locked — the dashboard will not show it until you unlock'));
    lockGone(body.key);
    await loadLock();
  } catch (err) { $('#lock-form-msg').textContent = lockWhy(err); }
});

// 설정의 「잠긴 세션」: 빼기는 그 자리에서 비밀번호를 받아 확인
function renderLockList() {
  const names = lockInfo?.locked ?? [];
  $('#lock-none').hidden = names.length > 0;
  $('#lock-some').hidden = !names.length;
  $('#lock-n').textContent = t('Locked sessions · {n}', { n: names.length });
  setHtml($('#lock-list'), names.map((n) => `<li><span class="ln">${esc(n)}</span><button type="button" data-lock-rm="${esc(n)}">${t('Remove')}</button></li>`).join('')); // 목록이 그대로면 치던 비밀번호 칸도 그대로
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
  const li = b.closest('li'); li.innerHTML = `<span class="ln">${esc(b.dataset.lockRm)}</span><form class="lock-rm"><input type="password" maxlength="200" autocomplete="current-password" aria-label="${t('Lock password')}" placeholder="${t('Lock password')}"><button type="submit" class="primary">${t('Remove')}</button></form><span class="lock-msg"></span>`;
  li.querySelector('form').dataset.title = b.dataset.lockRm;
  li.querySelector('input').focus();
  li.scrollIntoView({ block: 'nearest' }); // 목록 안에서 스크롤 — 칸이 아래로 가려지지 않게
});
$('#lock-list').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.closest('form.lock-rm'), at = [...$('#lock-list').children].indexOf(f.parentElement);
  const pw = f.querySelector('input').value;
  try {
    await api('/api/lock/remove', { title: f.dataset.title, password: pw });
    toast(t('Lock removed'));
    await loadLock();
    const rest = $('#lock-list').querySelectorAll('[data-lock-rm]'); // 초점은 그 자리의 다음 세션으로, 없으면 창으로
    (rest[at] ?? rest[rest.length - 1] ?? $('#settings-dlg [data-close-modal]')).focus();
  } catch (err) {
    f.querySelector('input').value = '';
    f.parentElement.querySelector('.lock-msg').textContent = lockWhy(err);
    f.parentElement.scrollIntoView({ block: 'nearest' });
  }
});
loadLock();
$('#settings').addEventListener('click', loadLock); // 설정을 열 때마다 다시 — 다른 탭 · 브라우저에서 잠그거나 뺀 것도 보이게
