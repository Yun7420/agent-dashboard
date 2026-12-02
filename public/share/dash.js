// 공유 보기 페이지의 대시보드 보기(share.js 다음에 불러옴 — share.js 의 $ · t · esc · STATUS · note · later · focus · since 를 쓴다).
// 목록은 서버가 정한 순서(승인 필요 → 작업 중 → 대기) 그대로, 프로젝트 이름으로만 묶는다
// 휴대폰(좁은 화면): 떠 있는 세션 목록(프로젝트별 묶음 · 상태 점 · CPU) + 사용 한도 — 누르면 그 세션 대화(?s=id), 「← 전체 세션」으로 돌아옴.
// 넓은 화면(900px 초과): 왼쪽 조직도(org.js) + 오른쪽 대화 칸 — 대화를 여는 동안에도 조직도는 2초마다 따로 새로 받는다.
// 잠긴 세션은 서버가 줄 없이 상태별 개수만 준다 → 「잠긴 세션 N개」 한 줄에 상태 점만(누를 수 없음, 조직도에도 노드 없음)
const wideMq = matchMedia('(min-width: 901px)');
let dashSnap = null, dashSince = '';
const dashMem = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)}GB` : `${Math.round(b / 1048576)}MB`);
const isWide = () => Boolean(dashSnap) && wideMq.matches;

function dashUsage(u = {}) {
  const left = (w) => (w ? Math.max(0, 100 - w.percent) : null);
  return [left(u.fiveHour) != null ? t('5h {n}% left', { n: left(u.fiveHour) }) : '', left(u.sevenDay) != null ? t('week {n}% left', { n: left(u.sevenDay) }) : ''].filter(Boolean).join(' · ');
}
// 잠긴 세션 묶음 하나(목록 맨 아래 · 조직도 위 띠가 같이 쓴다). 모르는 열쇠는 세지 않는다
function lockedHtml(locked) {
  const xs = Object.entries(locked ?? {}).filter(([k, n]) => Object.hasOwn(STATUS, k) && Number.isInteger(n) && n > 0);
  const n = xs.reduce((a, [, c]) => a + c, 0);
  if (!n) return { n, html: '' };
  const dots = xs.map(([k, c]) => Array.from({ length: Math.min(c, 20) }, () => `<span class="dot-s ${k}" title="${esc(t(STATUS[k]))}"></span>`).join('')).join('');
  return { n, html: `<span class="dash-dots">${dots}</span><span class="dash-t">${esc(t('Locked sessions: {n}', { n }))}</span>` };
}

function renderDash() {
  dashSnap = snap;
  dashSince = since;
  $('sh-title').textContent = t('Dashboard');
  $('sh-dot').className = 'dot-s live';
  $('sh-status').textContent = '';
  $('sh-turns').innerHTML = '';
  $('sh-cmds').innerHTML = '';
  const usage = dashUsage(snap.usage), locked = lockedHtml(snap.locked);
  const groups = new Map();
  for (const x of snap.sessions) { const g = x.folder || '—'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
  const load = (x) => (x.cpu != null ? `CPU ${x.cpu}%${x.mem != null ? ` · ${t('Memory')} ${dashMem(x.mem)}` : ''}` : '');
  const row = (x) => `<li><button type="button" class="dash-row" data-sid="${esc(x.id)}"><span class="dot-s ${esc(x.status)}"></span><span class="dash-t">${esc(x.title)}</span><span class="dash-s" data-s="${esc(x.status)}">${esc(t(STATUS[x.status] ?? 'Idle'))}</span>${load(x) ? `<span class="dash-l">${esc(load(x))}</span>` : ''}</button></li>`;
  const lockedRow = locked.n ? `<section class="dash-g"><h3>${esc(t('Locked sessions'))}</h3><ul><li class="dash-row locked">${locked.html}</li></ul></section>` : '';
  $('sh-dash').innerHTML = `${usage ? `<p class="dash-usage">${esc(usage)}</p>` : ''}${[...groups].map(([g, xs]) => `<section class="dash-g"><h3>${esc(g)}</h3><ul>${xs.map(row).join('')}</ul></section>`).join('')}${lockedRow}`;
  $('sh-dash').hidden = false;
  const any = snap.sessions.length || locked.n;
  note(!any ? t('No running sessions') : isWide() ? t('Select a session in the chart to read its conversation') : '');
  drawWide();
}
// 넓은 화면: 4545 와 같은 3단(머리줄 · 왼쪽 목록 · 가운데 조직도 · 오른쪽 대화 칸 — 좁은 목록은 CSS 가 숨김). 머리줄 · 목록 · 칩 · 한도 띠는 wide.js
function drawWide() {
  const wide = isWide();
  document.body.classList.toggle('dash-wide', wide);
  $('sh-org').hidden = !wide;
  renderWide();
  if (wide) drawOrg(dashSnap.sessions, focus, dashSnap.links ?? []);
  paintViews(); // 목록 · 조직도를 다시 그렸으니 보는 위치 동그라미도(together.js)
}
wideMq.addEventListener('change', () => { if (!dashSnap) return; orgView.init = false; if (!focus && snap?.kind === 'dash') renderDash(); else drawWide(); });

// 넓은 화면에서 대화를 여는 동안: 조직도용 목록을 따로 2초마다(본 폴링은 고른 세션 대화를 묻는다). 실패는 본 폴링이 알린다
setInterval(async () => {
  if (stopped || !focus || !isWide()) return;
  try {
    const r = await fetch(`./feed?v=${VID}${dashSince ? `&since=${dashSince}` : ''}`, { cache: 'no-store', redirect: 'manual' });
    if (!r.ok || !isJson(r)) return;
    const j = await r.json();
    if (j.same || j.snap?.kind !== 'dash' || !focus) return;
    dashSnap = j.snap;
    dashSince = j.v;
    drawWide();
  } catch { /* 본 폴링이 알린다 */ }
}, 2000);

function openSession(id) {
  focus = id;
  since = '';
  $('sh-dash').hidden = true;
  document.scrollingElement.dataset.seen = '';
  if (isWide()) { drawOrg(dashSnap.sessions, focus, dashSnap.links ?? []); renderWide(); }
  later(0);
}
$('sh-dash').addEventListener('click', (e) => { const b = e.target.closest('[data-sid]'); if (b) openSession(b.dataset.sid); });
$('sh-graph').addEventListener('click', (e) => { const b = e.target.closest('[data-sid]'); if (b) openSession(b.dataset.sid); });
$('sh-graph').addEventListener('keydown', (e) => { const b = e.target.closest?.('[data-sid]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openSession(b.dataset.sid); } });
const closeSession = () => { focus = null; since = ''; if (isWide()) renderWide(); later(0); };
$('sh-back').addEventListener('click', closeSession);
$('sh-close').addEventListener('click', closeSession);
$('sh-side').addEventListener('click', (e) => { const b = e.target.closest('[data-sid]'); if (b) openSession(b.dataset.sid); });
