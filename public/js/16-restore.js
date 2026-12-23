// 닫은 세션 다시 열기: 재시동 복구 안내 · 「다시 열기」 단추 · 「닫은 세션」 창(머리의 시계 단추, 넓은 화면)
// ---------- 재시동 복구: 재시동 전에 떠 있던 세션을 한 번에 다시 열기 ----------
// 안내는 하나 — 넓은 화면은 「닫은 세션」 창 맨 위, 좁은 화면은 목록 맨 위에 옮겨 둔다. 넓은 화면에선 창을 열어야 보여서 머리 단추에 점을 찍는다
function renderRestore() {
  const items = state?.restore ?? [];
  const box = $('#restore');
  const sig = items.map((i) => i.id).join(',');
  const home = $(narrowScreen.matches ? '#list' : '#closed-list'), show = items.length > 0 && pref.restoreDismissed !== sig;
  if (box.nextElementSibling !== home) home.before(box);
  $('#closed-btn').classList.toggle('dot', show);
  $('#closed-btn').setAttribute('aria-label', show ? `${t('Closed sessions')} · ${t('{n} sessions were open before the restart', { n: items.length })}` : t('Closed sessions'));
  if (!show) { box.hidden = true; return; }
  if (box.dataset.src === sig && !box.hidden) return;
  box.dataset.src = sig;
  box.hidden = false;
  box.innerHTML = `<div class="r-title">${t('{n} sessions were open before the restart', { n: items.length })}</div>
    <div class="r-list">${items.map((i) => `· ${esc(i.title)}`).join('<br>')}</div>
    <div class="row"><button type="button" class="primary" id="restore-go">${t('Reopen all')}</button><button type="button" id="restore-skip">${t('Close')}</button></div>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.id === 'restore-skip') { pref.restoreDismissed = $('#restore').dataset.src; savePref(); renderRestore(); return; }
  if (e.target.id !== 'restore-go') return;
  e.target.disabled = true;
  try { toast(await api('/api/cmd/restore', {})); $('#restore').hidden = true; loadClosed(); }
  catch (err) { toast(err.message); e.target.disabled = false; }
});

// ---------- 「종료된 세션」 카드의 「다시 열기」: 꺼진 세션을 같은 대화로(--resume) tmux 에 다시 띄우기 ----------
// 브라우저는 세션 ID 만 보낸다(폴더 · 이름 · 모델은 서버가 기억해 둔 목록에서 꺼냄). 신뢰 확인 창은 대신 누르지 않고 안내만
async function checkLaunched(id) {
  let d;
  try { d = JSON.parse(await api('/api/recent')); } catch { return; }
  const l = d.launched.find((x) => x.id === id);
  if (l?.state === 'trust') toast(t('“{s}” needs a folder trust check. Open that session or go in with tmux attach -t {tm} and choose yourself', { s: l.title, tm: l.tmuxSession }));
  else if (l?.state === 'gone') toast(t('“{s}” exited right away. The folder may have moved or the log may be missing', { s: l.title }));
}
// 카드를 여는 클릭(12-panel.js)보다 먼저 받아 카드는 열지 않는다
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-reopen]');
  if (!b) return;
  e.stopPropagation();
  b.disabled = true;
  try { toast(await api('/api/cmd/recent-restore', { ids: [b.dataset.reopen] })); loadClosed(); }
  catch (err) { toast(err.message); b.disabled = false; return; }
  // 띄운 세션이 신뢰 확인 창에 멈췄는지 몇 초 뒤 본다
  for (const ms of [3000, 8000]) setTimeout(() => checkLaunched(b.dataset.reopen), ms);
}, true);

// ---------- 「닫은 세션」 창: 대화 기록이 남아 있는 세션(최대 30일, lib/recent.mjs)을 열 때만 물어 그린다 ----------
// ✕ 는 이 브라우저의 목록에서만 숨긴다(pref.hidden) — 기록 파일은 건드리지 않는다
const closed = { items: [] };
const closedKey = (id) => `claude:${id}`;
function renderClosed() {
  const rows = closed.items.filter((x) => !pref.hidden.includes(closedKey(x.id)));
  const name = (x) => (x.locked ? `${LOCK_ICON}${t('Locked session')}` : esc(x.title || x.id.slice(0, 8)));
  // 최근 24시간 것은 상태에 남아 있어 이름을 누르면 다시 열지 않고 기록을 볼 수 있다
  const main = (x) => (state?.sessions.some((s) => s.key === closedKey(x.id)) ? `<button type="button" class="link" data-closed-open="${esc(closedKey(x.id))}">${name(x)}</button>` : `<b>${name(x)}</b>`);
  $('#closed-list').innerHTML = rows.map((x) => {
    const who = x.locked ? t('Locked session') : esc(x.title);
    return `<div class="closed-row"><div class="closed-main">${main(x)}<small title="${esc(x.cwd ?? '')}">${x.cwd ? `${esc(tilde(x.cwd))} · ` : ''}${ago(new Date(x.lastSeen).toISOString())}</small></div>
      <button type="button" data-reopen="${esc(x.id)}" aria-label="${who} ${t('Reopen')}">${t('Reopen')}</button><button type="button" class="ghost icon-btn" data-closed-hide="${esc(closedKey(x.id))}" title="${t('Hide from list')}" aria-label="${who} ${t('Hide from list')}">✕</button></div>`;
  }).join('') || emptyLine(t('No closed sessions'));
}
async function loadClosed() {
  if (!$('#closed-dlg').open) return;
  try { closed.items = await apiJson('/api/recent/list'); renderClosed(); }
  catch (err) { $('#closed-list').innerHTML = emptyLine(`${t('Could not read')} — ${esc(err.message)}`); }
}
function openClosed(opener) { $('#closed-list').innerHTML = ''; openModal($('#closed-dlg'), opener); loadClosed(); }
$('#closed-btn').addEventListener('click', () => openClosed($('#closed-btn')));
$('#status-chips').addEventListener('click', (e) => { const chip = e.target.closest('[data-st="ended"]'); if (chip && !narrowScreen.matches) openClosed(chip); });
narrowScreen.addEventListener('change', () => { if (narrowScreen.matches) $('#closed-dlg').close(); renderRestore(); });
$('#closed-list').addEventListener('click', (e) => {
  const open = e.target.closest('[data-closed-open]'), x = e.target.closest('[data-closed-hide]');
  if (open) { $('#closed-dlg').close(); openSession(open.dataset.closedOpen); }
  if (!x) return;
  const at = [...$('#closed-list').querySelectorAll('[data-closed-hide]')].indexOf(x);
  pref.hidden = [...new Set([...pref.hidden, x.dataset.closedHide])]; savePref(); renderClosed();
  const left = $('#closed-list').querySelectorAll('[data-closed-hide]');
  (left[Math.min(at, left.length - 1)] ?? $('#closed-dlg [data-close-modal]')).focus(); // 지운 줄 자리의 다음 ✕ 로 — 초점을 잃지 않게
});
// 숨긴 세션이 다시 떠 있으면 숨김을 푼다 — 다시 열었다 또 닫으면 목록에 보여야 한다. 바뀌었으면 true(저장할지)
function unhideLive(p, sessions) {
  const up = new Set(sessions.filter((s) => s.status !== 'ended').map((s) => s.key)), n = p.hidden.length;
  p.hidden = p.hidden.filter((k) => !up.has(k));
  return p.hidden.length !== n;
}
