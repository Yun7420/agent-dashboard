// 공유 보기 페이지의 대시보드 보기(share.js 다음에 불러옴 — share.js 의 $ · t · esc · STATUS · note · later · focus · since 를 쓴다).
// 목록은 서버가 정한 순서(승인 필요 → 작업 중 → 대기) 그대로, 프로젝트 이름으로만 묶는다
// 대시보드 보기: 떠 있는 세션 목록(프로젝트별 묶음 · 상태 점 · CPU) + 사용 한도 — 누르면 그 세션 대화(?s=id).
// 잠긴 세션은 서버가 줄 없이 상태별 개수만 준다 → 맨 아래 「잠긴 세션 N개」 한 줄에 상태 점만(누를 수 없음)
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
  for (const x of snap.sessions) { const g = x.folder || '—'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
  const mem = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)}GB` : `${Math.round(b / 1048576)}MB`);
  const load = (x) => (x.cpu != null ? `CPU ${x.cpu}%${x.mem != null ? ` · ${t('Memory')} ${mem(x.mem)}` : ''}` : '');
  const row = (x) => `<li><button type="button" class="dash-row" data-sid="${esc(x.id)}"><span class="dot-s ${esc(x.status)}"></span><span class="dash-t">${esc(x.title)}</span><span class="dash-s" data-s="${esc(x.status)}">${esc(t(STATUS[x.status] ?? 'Idle'))}</span>${load(x) ? `<span class="dash-l">${esc(load(x))}</span>` : ''}</button></li>`;
  const locked = Object.entries(snap.locked ?? {}).filter(([k, n]) => Object.hasOwn(STATUS, k) && Number.isInteger(n) && n > 0);
  const lockedN = locked.reduce((a, [, n]) => a + n, 0);
  const dots = locked.map(([k, n]) => Array.from({ length: Math.min(n, 20) }, () => `<span class="dot-s ${k}" title="${esc(t(STATUS[k]))}"></span>`).join('')).join('');
  const lockedRow = lockedN ? `<section class="dash-g"><h3>${esc(t('Locked sessions'))}</h3><ul><li class="dash-row locked"><span class="dash-dots">${dots}</span><span class="dash-t">${esc(t('{n} locked sessions', { n: lockedN }))}</span></li></ul></section>` : '';
  $('sh-dash').innerHTML = `${usage ? `<p class="dash-usage">${esc(usage)}</p>` : ''}${[...groups].map(([g, xs]) => `<section class="dash-g"><h3>${esc(g)}</h3><ul>${xs.map(row).join('')}</ul></section>`).join('')}${lockedRow}`;
  $('sh-dash').hidden = false;
  note(snap.sessions.length || lockedN ? '' : t('No running sessions'));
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
