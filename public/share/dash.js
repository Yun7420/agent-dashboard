// 공유 보기 페이지의 대시보드 보기(share.js 다음에 불러옴 — share.js 의 $ · t · esc · STATUS · note · later · focus · since 를 쓴다).
// 목록은 서버가 정한 순서(승인 필요 → 작업 중 → 대기 · 잠긴 것은 맨 뒤) 그대로, 프로젝트 이름으로만 묶는다
// 대시보드 보기: 떠 있는 세션 목록(프로젝트별 묶음 · 상태 점 · CPU) + 사용 한도 — 누르면 그 세션 대화(?s=id). 잠긴 세션은 「잠긴 세션」 점만
function renderDash() {
  $('sh-title').textContent = t('Dashboard');
  $('sh-dot').className = 'dot-s live';
  $('sh-status').textContent = '';
  $('sh-turns').innerHTML = '';
  $('sh-cmds').innerHTML = '';
  const u = snap.usage ?? {};
  const left = (w) => (w ? Math.max(0, 100 - w.percent) : null);
  const usage = [left(u.fiveHour) != null ? t('5h {n}% left', { n: left(u.fiveHour) }) : '', left(u.sevenDay) != null ? t('week {n}% left', { n: left(u.sevenDay) }) : ''].filter(Boolean).join(' · ');
  const groups = new Map();
  for (const x of snap.sessions) { const g = x.locked ? '\u0000' : x.folder || '—'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
  const mem = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)}GB` : `${Math.round(b / 1048576)}MB`);
  const load = (x) => (x.cpu != null ? `CPU ${x.cpu}%${x.mem != null ? ` · ${t('Memory')} ${mem(x.mem)}` : ''}` : '');
  const row = (x) => (x.locked
    ? `<li class="dash-row locked"><span class="dot-s ${esc(x.status)}"></span><span class="dash-t">${esc(t('Locked session'))}</span><span class="dash-s">${esc(t(STATUS[x.status] ?? 'Idle'))}</span></li>`
    : `<li><button type="button" class="dash-row" data-sid="${esc(x.id)}"><span class="dot-s ${esc(x.status)}"></span><span class="dash-t">${esc(x.title)}</span><span class="dash-s" data-s="${esc(x.status)}">${esc(t(STATUS[x.status] ?? 'Idle'))}</span>${load(x) ? `<span class="dash-l">${esc(load(x))}</span>` : ''}</button></li>`);
  $('sh-dash').innerHTML = `${usage ? `<p class="dash-usage">${esc(usage)}</p>` : ''}${[...groups].map(([g, xs]) => `<section class="dash-g"><h3>${esc(g === '\u0000' ? t('Locked sessions') : g)}</h3><ul>${xs.map(row).join('')}</ul></section>`).join('')}`;
  $('sh-dash').hidden = false;
  note(snap.sessions.length ? '' : t('No running sessions'));
}
$('sh-dash').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sid]');
  if (!b) return;
  focus = b.dataset.sid;
  since = '';
  $('sh-dash').hidden = true;
  document.scrollingElement.dataset.seen = '';
  later(0);
});
$('sh-back').addEventListener('click', () => { focus = null; since = ''; later(0); });
