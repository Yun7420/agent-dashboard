// 「이 세션 요청」 옆 칸(Cursor 옆 패널 꼴 — 사용자 12-08): 세션 패널 오른쪽 넷째 칸 — 자기 머리 · 왼쪽 가장자리 끌어 폭 · 가장자리 둥근 탭으로 접기(12-11 — 왼쪽 목록 접기와 같은 꼴 · 동작,
// 접으면 얇은 띠 + 펼치기 탭. 예전 머리 × · 패널 머리 칸 단추는 뺐다). 좁은 화면(860 이하)은 패널 「요청」 탭.
// 내 요청을 최근 순(지금 턴이 맨 위)으로 카드 한 장씩 — 모든 카드 같은 꼴 · 같은 높이: 요청 글 한 줄(말줄임) + 보조 한 줄(상태 · 걸린 시간 · ↙ 보낸 세션 · 고친 파일).
// 명령 · 실패 수는 넣지 않는다(지금 탭에 있음 — 사용자 12-08).
// 데이터는 기록 탭이 이미 받은 것(06-history.js promptLog — 고른 세션의 최근 80개, 검색어와 무관) + 「더 보기」 는 같은 /api/history 나눠 받기. 새로 전체를 읽지 않는다.
// 상태: 맨 위는 세션 상태(작업 중 ▶ · 승인 필요 ⏸ · 백그라운드 ▶), 그 아래는 ✓ 끝남, 다음 줄이 중단(Esc)이면 ✕ 중단(그 중단 줄은 목록에서 뺌). 카드를 누르면 기록 탭의 그 요청으로.
// 자리: 패널 오른쪽 여백(padding) — 조직도 폭을 재는 곳(07-center · 03-graph)이 저절로 비킨다. 조직도가 REQ_GRAPH_MIN 보다 좁아지면 겹쳐 띄운다(.over).
// 잠긴 세션은 패널째 가림(08-lock.css) · 기록도 서버가 주지 않음(lock gate). 접힘 · 폭은 pref.reqFolded · pref.reqSideW
// 키보드: 카드 ↑↓ · Enter 기록 탭으로(단추) · Esc 입력 칸으로 · 폭 손잡이 ← → 20px
const REQ_NARROW = 860, REQ_GRAPH_MIN = 160, SIDE_MIN = 220, SIDE_MAX = 420, SIDE_DEFAULT = 280, SIDE_FOLDED = 28, REQ_FIRST = 30, REQ_STEP = 30;
const reqSide = $('#req-side'), reqFold = $('#req-fold'), reqView = $('#req-view'), drawerEl = $('#drawer');
const req = { open: false, shown: REQ_FIRST, extra: [], key: null, next: null, loading: false };
const sideW = () => Math.min(SIDE_MAX, Math.max(SIDE_MIN, pref.reqSideW || SIDE_DEFAULT));
const INTERRUPT = '[Request interrupted';

// 칸이 있음 = 넓은 화면 && 잠긴 세션이 아님(접혀도 띠로 있음). 자리 잡기(패널 오른쪽 여백) vs 겹쳐 띄우기(조직도가 너무 좁아질 때)
// 잠긴 동안(#drawer.sealed — 23-lock.js)은 자리 · 겹쳐 띄우기 모두 없음 — 예전엔 칸만 css 로 숨고 패널 여백이 빈 채 남았다(실사용 0.1.32). 풀리면 기억한 대로
function sideLayout() {
  const folded = Boolean(pref.reqFolded), open = innerWidth > REQ_NARROW && !drawerEl.classList.contains('sealed'), w = folded ? SIDE_FOLDED : sideW();
  const changed = open !== req.open || folded !== reqSide.classList.contains('folded');
  const bodyW = drawerEl.getBoundingClientRect().width - (drawerEl.classList.contains('side-dock') ? parseFloat(drawerEl.style.getPropertyValue('--side-w')) || 0 : 0);
  const over = open && $('main').clientWidth - asideW() - bodyW - w < REQ_GRAPH_MIN;
  req.open = open;
  drawerEl.style.setProperty('--side-w', `${w}px`);
  drawerEl.classList.toggle('side-dock', open && !over);
  reqSide.classList.toggle('over', over);
  // 겹쳐 띄울 때는 화면 고정 자리(패널 왼쪽 바깥) — 패널은 overflow: hidden 이라 안쪽 absolute 로는 잘린다(측정 12-08: 1280 에서 안 보였음).
  // 패널 사각형은 미끄러지는 중엔 화면 밖이라, 움직이지 않는 main 오른쪽 끝 − 패널 폭(offsetWidth)으로 잰다
  const m = $('main').getBoundingClientRect();
  Object.assign(reqSide.style, over ? { left: `${m.right - drawerEl.offsetWidth - w}px`, top: `${m.top}px`, height: `${m.height}px` } : { left: '', top: '', height: '' });
  Object.assign(reqFold.style, over ? { left: `${m.right - drawerEl.offsetWidth - w - 12}px`, top: `${m.top + m.height / 2 - 20}px` } : { left: '', top: '' });
  reqFold.classList.toggle('over', over);
  $('main').classList.toggle('side-over', over); // 겹쳐 띄우면 조직도 위 뜬 것(상태 칩 · 범례)을 숨김 — 칸 위로 겹쳐 보였다(11-center.css)
  reqSide.hidden = !open;
  reqFold.hidden = !open;
  reqSide.classList.toggle('folded', folded);
  reqFold.classList.toggle('folded', folded);
  const label = folded ? t('Unfold requests') : t('Fold requests');
  reqFold.title = label; reqFold.setAttribute('aria-label', label); reqFold.setAttribute('aria-expanded', String(!folded));
  if (innerWidth > REQ_NARROW && drawerTab === 'req') setTab('now'); // 넓은 화면엔 「요청」 탭이 없다
  if (changed && open && !folded) reqRender();
}

// 목록: 기록 탭이 받은 최근 80개(promptLog) + 「더 보기」로 받은 것. 중단 줄은 빼고 바로 앞(더 오래된) 요청에 ✕ 표시
function reqItems() {
  const s = state?.sessions?.find((x) => x.key === selected);
  const base = compact.key === selected ? promptLog : []; // promptLog 와 같이 채워지는 compact.key 로 어느 세션 몫인지 안다(06-history.js loadHistory)
  const all = [...base, ...(req.key === selected ? req.extra : [])], out = [];
  let stopped = false;
  for (const h of all) {
    if (h.prompt.startsWith(INTERRUPT)) { stopped = true; continue; }
    out.push({ ...h, stopped });
    stopped = false;
  }
  return { items: out, s };
}
const reqDur = (h, now) => { const sec = Math.max(0, Math.round(((now ?? Date.parse(h.end ?? h.at)) - Date.parse(h.at)) / 1000)); const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = String(sec % 60).padStart(2, '0'); return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`; };
// 상태 · 보조 줄(한 줄 · 넘치면 말줄임): 맨 위 카드는 세션 상태, 나머지는 끝남 / 중단.
// background(백그라운드 명령만 도는 중)는 턴이 끝난 것 — 턴 중엔 명령이 돌아도 공식 상태가 busy(실측 12-09), 답 뒤 묻는 중에 ▶ 로 남았다
function reqMeta(h, top, s) {
  const st = h.stopped ? ['x', '✕', t('Stopped')] : top && s?.status === 'working' ? ['cur', '▶', t('Working')] : top && s?.status === 'waiting' ? ['wait', '⏸', t('Needs approval')] : ['done', '✓', t('Done')];
  const parts = [reqDur(h, st[0] === 'cur' || st[0] === 'wait' ? Date.now() : null)];
  if (h.from) parts.push(esc(`↙ ${h.from.name}`)); // 보낸 세션은 따로 줄 없이 여기(카드 높이를 같게)
  if (h.edits) parts.push(t('files {n}', { n: h.edits }));
  return { cls: st[0], html: `<b class="st">${st[1]} ${st[2]}</b> · ${parts.join(' · ')}` };
}
function reqHtml() {
  const { items, s } = reqItems();
  if (!selected || !s) return '';
  if (!items.length) return `<p class="rq-note">${hist.key === selected ? t('No prompts yet') : t('Reading log…')}</p>`;
  const cards = items.slice(0, req.shown).map((h, i) => {
    const m = reqMeta(h, i === 0, s);
    return `<button type="button" class="rq-card ${m.cls}" data-req-n="${h.n}" title="${esc(h.prompt.slice(0, 300))}"><span class="rq-t">${esc(h.prompt.split('\n')[0])}</span><span class="rq-m">${m.html}</span></button>`;
  }).join('');
  const hasMore = items.length > req.shown || (req.key === selected && req.extra.length ? req.next != null : promptLog.length >= 80); // 80 = 기록 탭 첫 묶음(06-history.js)
  const more = hasMore ? `<button type="button" class="ghost rq-more" data-req-more>${t('Show {n} more', { n: REQ_STEP })}</button>` : '';
  const top = reqMeta(items[0], true, s).cls;
  return `<section class="ps-sec"><div class="chg-h">${t('{n} requests', { n: promptLog.length < 80 || !(hist.key === selected && !hist.q) ? items.length : hist.total })}${top === 'cur' ? ` · ${t('1 working')}` : top === 'wait' ? ` · ${t('Needs approval')}` : ''}</div><div class="ps-list">${cards}</div>${more}</section>`;
}
function reqRender() {
  const body = reqHtml();
  if (req.open && !pref.reqFolded) setHtml(reqSide, `<div class="ps-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${t('Resize the requests panel')}" title="${t('Drag to resize · ← →')}"></div>
    <div class="head"><div class="head-top"><h2>${t('This session’s requests')}</h2></div></div>
    <div class="ps-b">${body}</div>`);
  if (!reqView.hidden) setHtml(reqView, body);
}
const sideSetW = (w) => { pref.reqSideW = Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w))); sideLayout(); };

// 「더 보기」: promptLog 뒤를 같은 /api/history 나눠 받기로(검색어 없이)
async function reqMore() {
  const { items } = reqItems();
  if (items.length > req.shown) { req.shown += REQ_STEP; return reqRender(); }
  if (req.loading) return;
  req.loading = true;
  const key = selected, offset = promptLog.length + (req.key === key ? req.extra.length : 0);
  try {
    const r = await fetchHistory(key, { offset, limit: 80 });
    if (selected === key) { if (req.key !== key) Object.assign(req, { key, extra: [] }); req.extra.push(...r.items); req.next = r.nextOffset; req.shown += REQ_STEP; }
  } catch (err) { toast(err.message); }
  req.loading = false;
  reqRender();
}
// 카드를 누르면 기록 탭의 그 요청으로(#번호 줄까지 내림)
async function reqOpen(n) {
  setTab('log');
  if (hist.key !== selected) await loadHistory(selected);
  renderHistory();
  [...$('#log-list').querySelectorAll('.commit .sha')].find((x) => x.textContent === `#${n}`)?.closest('.commit')?.scrollIntoView({ block: 'start' });
}

// 접기 탭: 누를 때마다 접기 ↔ 펼치기(왼쪽 목록 접기와 같이 한 단추) · 기억. 칸이 줄고 늘면 조직도도 그만큼(ResizeObserver 가 다시 맞춤)
reqFold.addEventListener('click', () => { pref.reqFolded = !pref.reqFolded; savePref(); sideLayout(); });
for (const box of [reqSide, reqView]) {
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-req-more]')) return reqMore();
    const c = e.target.closest('[data-req-n]');
    if (c) reqOpen(c.dataset.reqN);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); return $('#msg').focus(); } // 패널 닫기 · 승인 거절로 가지 않게
    if (e.target.classList?.contains('ps-grip') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); sideSetW(sideW() + (e.key === 'ArrowLeft' ? 20 : -20)); return savePref(); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const cards = [...box.querySelectorAll('.rq-card')], at = cards.indexOf(document.activeElement);
    e.preventDefault();
    cards[Math.max(0, Math.min(cards.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  });
}
// 폭 끌기: 왼쪽 가장자리를 왼쪽으로 끌면 넓어진다(220~420) · 놓으면 기억
let sideDrag = null;
reqSide.addEventListener('pointerdown', (e) => { if (!e.target.classList?.contains('ps-grip')) return; sideDrag = { x: e.clientX, w: sideW() }; e.target.setPointerCapture?.(e.pointerId); drawerEl.classList.add('dragging'); });
reqSide.addEventListener('pointermove', (e) => { if (sideDrag) sideSetW(sideDrag.w - (e.clientX - sideDrag.x)); });
reqSide.addEventListener('pointerup', () => { if (!sideDrag) return; sideDrag = null; drawerEl.classList.remove('dragging'); savePref(); });
// 다시 그리기: 기록을 받았을 때(06-history.js 가 histload) · 세션 상태가 바뀔 때(패널 머리 점) · 세션을 바꿀 때(더 받은 것은 버림) · 「요청」 탭을 열 때
$('#log-list').addEventListener('histload', reqRender);
if (typeof MutationObserver === 'function') new MutationObserver(reqRender).observe($('#d-dot'), { attributes: true, attributeFilter: ['class'] });
document.querySelector('.tabs').addEventListener('tabchange', () => { if (req.key !== selected) Object.assign(req, { key: selected, extra: [], next: null, shown: REQ_FIRST }); reqRender(); });
window.addEventListener('resize', sideLayout);
// 잠김 · 풀림(세션을 옮겨 오거나 · 10분이 지나 다시 잠기거나 · 「지금 잠그기」 — 모두 #drawer 의 sealed class)이면 다시 맞춤. side-dock 같은 값 다시 넣기는 바뀜이 아니라 돌지 않는다
if (typeof MutationObserver === 'function') new MutationObserver(sideLayout).observe(drawerEl, { attributes: true, attributeFilter: ['class'] });
if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => sideLayout()); ro.observe($('main')); ro.observe(drawerEl); } // 판 폭을 끌 때도
sideLayout();
