// 대시보드 보기 공유 · 넓은 화면의 「서로의 커서」(org.js 다음에 불러옴): 주인이 공유 창에서 「커서 함께 보기」를 켰을 때만(피드의 cursors: true).
// 1초마다 내 커서를 조직도 세션 노드 기준 { id, fx, fy } 로 보내고(POST ./presence), 응답의 주인 커서를 같은 노드 기준으로 되돌려 부드럽게(보간) 그린다.
// 보는 사람끼리는 서로 안 보인다. 휴대폰(좁은 화면 · 목록)은 보내지도 그리지도 않는다
let curOn = false, curMine = null, curOwner = null, curRaf = 0;
const curAt = { x: 0, y: 0, shown: false };

// share.js 의 폴링이 피드를 받을 때마다 — 꺼졌으면 주인 커서를 지운다
function cursorFeed(j) {
  curOn = Boolean(j.cursors);
  if (!curOn) { curOwner = null; drawOwner(); }
}

// 화면 좌표 → 가장 가까운 세션 노드 기준(상자 비율, 둘레 조금 밖까지 — 서버도 자른다)
function nearest(lx, ly) {
  let best = null, bd = Infinity;
  for (const n of orgNodes) {
    const dx = Math.max(n.x - lx, 0, lx - n.x - n.w), dy = Math.max(n.y - ly, 0, ly - n.y - n.h), d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = n; }
  }
  if (!best) return null;
  const f = (v) => Math.round(Math.max(-1.5, Math.min(2.5, v)) * 1000) / 1000;
  return [best.id, f((lx - best.x) / best.w), f((ly - best.y) / best.h)];
}
$('sh-graph').addEventListener('pointermove', (e) => {
  if (!curOn || !isWide()) return;
  const r = $('sh-graph').getBoundingClientRect();
  curMine = nearest((e.clientX - r.left - orgView.x) / orgView.k, (e.clientY - r.top - orgView.y) / orgView.k);
});
$('sh-graph').addEventListener('pointerleave', () => { curMine = null; });

// 1초마다 보내고 받기 — 마우스를 안 움직여도 주인 커서를 받으려고 묻는다(c: null)
setInterval(async () => {
  if (stopped || !curOn || !isWide()) return;
  try {
    const r = await fetch(`./presence?v=${VID}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c: curMine }), cache: 'no-store', redirect: 'manual' });
    if (r.status === 404) { curOn = false; curOwner = null; return drawOwner(); } // 주인이 껐다
    if (r.status !== 200 || !isJson(r)) return;
    const j = await r.json();
    curOwner = (j.cursors ?? []).find((c) => c.who === 'owner') ?? null;
    drawOwner();
  } catch { /* 다음 번에 */ }
}, 1000);

// 주인 커서: 노드 기준 → 조직도 좌표, 매 프레임 목표로 조금씩(보간). 크기는 확대와 상관없이 같게
function drawOwner() {
  const g = $('sh-cur');
  const n = curOwner && isWide() ? orgNodes.find((x) => x.id === curOwner.id) : null;
  if (!n) { g.innerHTML = ''; curAt.shown = false; if (curRaf) cancelAnimationFrame(curRaf); curRaf = 0; return; }
  if (!g.firstChild) g.innerHTML = `<g class="sh-cursor"><path d="M0,0 L0,15 L4,11 L7,18 L10,17 L7,10 L12,10 Z"/><text x="14" y="24">${esc(t('Sharer'))}</text></g>`;
  const tx = n.x + curOwner.fx * n.w, ty = n.y + curOwner.fy * n.h;
  if (!curAt.shown) Object.assign(curAt, { x: tx, y: ty, shown: true });
  const step = () => {
    curAt.x += (tx - curAt.x) * 0.18;
    curAt.y += (ty - curAt.y) * 0.18;
    g.firstChild?.setAttribute('transform', `translate(${curAt.x},${curAt.y}) scale(${1 / orgView.k})`);
    curRaf = Math.hypot(tx - curAt.x, ty - curAt.y) > 0.3 ? requestAnimationFrame(step) : 0;
  };
  if (curRaf) cancelAnimationFrame(curRaf);
  step();
}
