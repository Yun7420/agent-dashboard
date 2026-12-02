// 서로의 커서 · 주인 쪽(대시보드 보기 공유에서 「커서 함께 보기」를 켰을 때만): 내 조직도 커서를 세션 노드 기준 [key, fx, fy] 로 0.5초마다 보내고,
// 응답의 보는 사람 커서를 같은 노드 기준으로 되돌려 조직도 위에 그린다(이름표는 서버가 붙인 닉네임 · 익명 번호 — 글자로만).
// 세션 key ↔ 원격 id 바꾸기 · 잠긴 세션 거르기는 서버(lib/share-api.mjs)가 한다. 공유 창의 「내보내기」 목록도 여기
let curKey = null, viewerCurs = [], curHidden = false, curRaf = 0;
const curDraw = new Map(); // 이름표 → { el, x, y }
const curActive = () => Boolean(share?.on && share.kind === 'dash' && share.cursors && shareLeftMs() > 0); // 만료가 지났으면 묻지 않음(22-share.js 의 남은 시간)

// 지금 그린 세션 노드(03-graph.js 의 data-key 노드)의 조직도 좌표
function curNodes() {
  return [...$('#viewport').querySelectorAll('.node[data-key]')].map((g) => {
    const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute('transform') ?? ''), r = g.querySelector('rect');
    return m && r ? { key: g.dataset.key, x: +m[1], y: +m[2], w: +r.getAttribute('width'), h: +r.getAttribute('height') } : null;
  }).filter(Boolean);
}
$('#graph').addEventListener('pointermove', (e) => {
  if (!curActive()) return;
  const r = $('#graph').getBoundingClientRect(), lx = (e.clientX - r.left - view.x) / view.k, ly = (e.clientY - r.top - view.y) / view.k;
  let best = null, bd = Infinity;
  for (const n of curNodes()) {
    const dx = Math.max(n.x - lx, 0, lx - n.x - n.w), dy = Math.max(n.y - ly, 0, ly - n.y - n.h), d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = n; }
  }
  const fx = best ? (lx - best.x) / best.w : NaN, fy = best ? (ly - best.y) / best.h : NaN;
  // 노드 상자 크기의 0.75배 둘레 안쪽일 때만 — 멀면 숨김(두 화면 배치가 노드에서 멀수록 달라서). 잠긴 노드 근처면 서버가 숨긴다
  curKey = fx >= -0.75 && fx <= 1.75 && fy >= -0.75 && fy <= 1.75 ? [best.key, Math.round(fx * 1000) / 1000, Math.round(fy * 1000) / 1000] : null;
});
$('#graph').addEventListener('pointerleave', () => { curKey = null; });
// 조직도 밖(목록 · 패널 · 머리줄 · 떠 있는 판)에 있으면 숨김 — 패널 입력 칸에 있는데 가장 가까운 노드로 붙어 보내던 문제(2026-12-02 실사용)
document.addEventListener('pointermove', (e) => { if (!e.target?.closest?.('#graph')) curKey = null; });

setInterval(async () => {
  if (!curActive()) { if (viewerCurs.length) { viewerCurs = []; drawCursors(); } return; }
  // 실패(공유가 만료 · 꺼짐 · 커서 끔 — 409)면 묻기를 멈춘다: 이 화면의 share 가 낡은 채로 0.5초마다 거절당하지 않게(공유 창을 열면 다시 받음)
  try { viewerCurs = JSON.parse(await api('/api/share/presence', { c: curKey })).cursors ?? []; } catch { viewerCurs = []; if (share) share.cursors = false; }
  drawCursors();
}, 500);

// 보는 사람 커서: 노드 기준 → 화면 좌표, 매 프레임 목표로 조금씩(보간) — 끌기 · 확대 중에도 노드를 따라간다
function drawCursors() {
  const box = $('#cursors'), nodes = new Map(curNodes().map((n) => [n.key, n]));
  const want = curHidden ? [] : viewerCurs.filter((c) => nodes.has(c.key));
  const labels = new Set();
  want.forEach((c, i) => {
    const label = c.name ?? t('Anonymous {n}', { n: c.anon });
    const id = `${label}#${i}`;
    labels.add(id);
    let d = curDraw.get(id);
    if (!d) {
      const el = document.createElement('div');
      el.className = 'vcur';
      el.innerHTML = '<svg width="14" height="20" viewBox="0 0 14 20"><path d="M1,1 L1,16 L5,12 L8,19 L11,18 L8,11 L13,11 Z"/></svg><span></span>';
      el.querySelector('span').textContent = label; // 닉네임은 보는 사람이 넣은 글 — 글자로만
      box.append(el);
      d = { el, x: null, y: null };
      curDraw.set(id, d);
    }
    d.target = c;
  });
  // 사라진 커서는 서서히 투명하게 지운다(다시 나타나면 새로 — 그 자리에서, 보간 없음)
  for (const [id, d] of curDraw) if (!labels.has(id)) { d.el.classList.add('gone'); setTimeout(() => d.el.remove(), 300); curDraw.delete(id); }
  if (!curRaf && curDraw.size) curRaf = requestAnimationFrame(curStep);
}
function curStep() {
  curRaf = 0;
  const nodes = new Map(curNodes().map((n) => [n.key, n])), r = $('#graph').getBoundingClientRect(), base = $('#cursors').getBoundingClientRect();
  for (const d of curDraw.values()) {
    const n = nodes.get(d.target.key);
    if (!n) { d.el.hidden = true; continue; }
    const tx = r.left - base.left + view.x + (n.x + d.target.fx * n.w) * view.k, ty = r.top - base.top + view.y + (n.y + d.target.fy * n.h) * view.k;
    d.x = d.x == null ? tx : d.x + (tx - d.x) * 0.18;
    d.y = d.y == null ? ty : d.y + (ty - d.y) * 0.18;
    d.el.hidden = false;
    d.el.style.transform = `translate(${d.x}px, ${d.y}px)`;
  }
  if (curDraw.size) curRaf = requestAnimationFrame(curStep);
}

// 공유 창: 내보내기 목록(모든 공유) · 커서 함께 보기 켜기/끄기 · 내 화면에서 숨기기(대시보드 보기만) — 22-share.js 가 켜진 화면을 그릴 때 부른다
function renderCurCtl() {
  const list = share?.viewerList ?? [];
  $('#shd-kick').innerHTML = '';
  for (const v of list) {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button type="button" class="ghost"></button>';
    li.querySelector('span').textContent = v.kind === 'email' ? v.name : v.kind === 'anon' ? t('Anonymous {n}', { n: v.anon }) : v.name;
    li.querySelector('button').textContent = t('Remove viewer');
    li.querySelector('button').dataset.h = v.h;
    $('#shd-kick').append(li);
  }
  $('#shd-kick-pin-row').hidden = !list.length || share?.mode !== 'pin'; // 링크 + PIN 만 — PIN 이 같으면 다른 곳에서 다시 들어올 수 있어서
  $('#shd-cur').hidden = share?.kind !== 'dash';
  $('#shd-cur-on').checked = Boolean(share?.cursors);
  $('#shd-cur-hide').checked = curHidden;
}
window.onShareRender = renderCurCtl;
$('#shd-kick').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-h]');
  if (!b) return;
  const newPin = share?.mode === 'pin' && $('#shd-kick-pin').checked;
  try {
    share = { ...JSON.parse(await api('/api/share/kick', { h: b.dataset.h, newPin })), cloudflared: share?.cloudflared, fetchedAt: Date.now() };
    // 실제로 막히는 범위만큼만 말한다: 같은 곳(IP) 10분 · PIN 이 같으면 다른 곳에서 다시 들어올 수 있음
    const invite = share?.mode === 'invite';
    toast(invite ? t('Removed — that email can\'t come back until this share ends') : newPin ? t('Removed — same place (IP) blocked for 10 min · new PIN issued, send it to the others again') : t('Removed — same place (IP) blocked for 10 min · with the same PIN they can come back from elsewhere'));
    renderShareDlg();
  } catch (err) { toast(shareErr(err).error); }
});
$('#shd-cur-on').addEventListener('change', async (e) => {
  try { share = { ...JSON.parse(await api('/api/share/cursors', { on: e.target.checked })), cloudflared: share?.cloudflared, fetchedAt: Date.now() }; } catch (err) { toast(shareErr(err).error); }
  renderCurCtl();
});
$('#shd-cur-hide').addEventListener('change', (e) => { curHidden = e.target.checked; drawCursors(); });
