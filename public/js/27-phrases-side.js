// 「내 문장」 옆 칸(Cursor 옆 패널 꼴 — 사용자 12-08 「옆 패널로 아예 새로 열려야」): 세션 패널 오른쪽에 넷째 칸 — 자기 머리 · 닫기 · 왼쪽 가장자리 끌어 폭.
// 패널 머리 ≣ 로 열고 닫는다(열림 · 폭 pref.phrSide · pref.phrSideW 기억). 자리는 패널 오른쪽 여백(padding)이라, 조직도 폭을 재는 곳(07-center · 03-graph 가
// 패널 사각형 폭을 씀)이 저절로 그만큼 비킨다. 그러면 조직도가 PHR_GRAPH_MIN 보다 좁아질 때는 자리를 잡지 않고 조직도 위에 겹쳐 띄운다(.over).
// 좁은 화면(860 이하)은 칸 대신 「내 문장」 탭(12-narrow.css). 줄은 25-phrases.js 와 같은 차례(phrAll) · 누르면 넣기만(보내지 않음) · × 지우기 · ☆ 그대로 저장
// 키보드: ↑↓ 줄 사이 · Enter 넣기(단추) · Esc 입력 칸으로 · 폭 손잡이 ← → 20px
const PHR_NARROW = 860, PHR_GRAPH_MIN = 160, SIDE_MIN = 220, SIDE_MAX = 420, SIDE_DEFAULT = 280; // 기본 280: 칩 넷(이 세션 · 다른 · 홈 · 명령)이 한 줄에 — 260 이면 「명령」 이 혼자 다음 줄
const phrSide = $('#phr-side'), phrSideBtn = $('#phr-side-btn'), drawerEl = $('#drawer');
const sideW = () => Math.min(SIDE_MAX, Math.max(SIDE_MIN, pref.phrSideW || SIDE_DEFAULT));

// 열림 = 기억한 값 && 넓은 화면. 자리 잡기(패널 오른쪽 여백) vs 겹쳐 띄우기(조직도가 너무 좁아질 때)
function sideLayout() {
  const open = Boolean(pref.phrSide) && innerWidth > PHR_NARROW, w = sideW(), changed = open !== phr.side;
  const bodyW = drawerEl.getBoundingClientRect().width - (drawerEl.classList.contains('side-dock') ? parseFloat(drawerEl.style.getPropertyValue('--side-w')) || 0 : 0);
  const over = open && $('main').clientWidth - asideW() - bodyW - w < PHR_GRAPH_MIN;
  phr.side = open;
  drawerEl.style.setProperty('--side-w', `${w}px`);
  drawerEl.classList.toggle('side-dock', open && !over);
  phrSide.classList.toggle('over', over);
  // 겹쳐 띄울 때는 화면 고정 자리(패널 왼쪽 바깥) — 패널은 overflow: hidden 이라 안쪽 absolute 로는 잘린다(측정 12-08: 1280 에서 안 보였음).
  // 패널 사각형은 미끄러지는 중엔 화면 밖이라, 움직이지 않는 main 오른쪽 끝 − 패널 폭(offsetWidth)으로 잰다
  const m = $('main').getBoundingClientRect();
  Object.assign(phrSide.style, over ? { left: `${m.right - drawerEl.offsetWidth - w}px`, top: `${m.top}px`, height: `${m.height}px` } : { left: '', top: '', height: '' });
  $('main').classList.toggle('side-over', over); // 겹쳐 띄우면 조직도 위 뜬 것(상태 칩 · 확대 · 범례)을 숨김 — 칸 위로 겹쳐 보였다(11-center.css)
  phrSide.hidden = !open;
  phrSideBtn.setAttribute('aria-pressed', String(open));
  phrSideBtn.classList.toggle('on', open);
  if (innerWidth > PHR_NARROW && drawerTab === 'phr') setTab('now'); // 넓은 화면엔 「내 문장」 탭이 없다
  if (!changed) return;
  phrStripRender(); // 칸이 열려 있으면 입력 칸 위 「자주」 줄은 숨김
  if (open) { sideRender(); if (phr.key !== selected && !phr.loading) phrLoad(); }
}
// 모양은 있는 구성 요소만(사용자 12-08 「정렬이 엉망」): 머리 = 세션 패널 머리(.head · .head-top · h2 — 같은 높이 · 선 · 제목 크기),
// 구역 이름 = 「변경한 파일」 소제목(.chg-h), 보조 줄 = .phr-m, 단추 = .icon-btn.sm. 왼쪽 끝은 한 줄(구역 이름 · 글 · 보조 줄), 간격은 구역 > 항목 > 줄(05-approval.css)
// 내용은 고른 세션의 프로젝트 몫만(25 의 phrAll — 프로젝트 고르기 없음), 「명령」 은 맨 아래 접힌 구역
function sideRender() {
  if (!phr.side) return;
  const all = phrAll().map((r, i) => [i, r]);
  const meta = (r) => (r.saved ? (r.saved.root || r.cmd ? '' : t('Saved · all projects')) : r.well ? '' : t('{n} times · re-asked {m}', { n: r.group.count, m: r.group.reask }));
  const row = (r, i) => { const m = meta(r); return `<div class="ps-r"><button type="button" class="ps-t" data-side="${i}" title="${esc(r.text)}">${phrHtml(r.text)}</button>${r.saved ? `<button type="button" class="ghost icon-btn sm" data-side-del="${i}" aria-label="${t('Delete')}" title="${t('Delete')}">×</button>` : `<button type="button" class="ghost icon-btn sm" data-side-save="${i}" aria-label="${t('Save to My phrases')}" title="${t('Save to My phrases')}">☆</button>`}${m ? `<div class="phr-m">${esc(m)}</div>` : ''}</div>`; };
  const sec = (title, xs) => (xs.length ? `<section class="ps-sec"><div class="chg-h">${t(title)}</div><div class="ps-list">${xs.map(([i, r]) => row(r, i)).join('')}</div></section>` : '');
  const main = all.filter(([, r]) => !r.cmd);
  const body = phr.error ? `<p class="phr-note">${esc(phr.error)}</p>`
    : !phr.data ? `<p class="phr-note"><span class="spinner"></span> ${t('Reading your history… the first time can take a few seconds')}</p>`
    : (main.length ? sec('Saved', main.filter(([, r]) => r.saved)) + sec('Well-formed request', main.filter(([, r]) => r.well)) + sec('Often', main.filter(([, r]) => r.group)) : phrEmpty())
      + phrCmdHtml(all.filter(([, r]) => r.cmd), row, 'ps-sec');
  setHtml(phrSide, `<div class="ps-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${t('Resize the My phrases panel')}" title="${t('Drag to resize · ← →')}"></div>
    <div class="head"><div class="head-top"><h2>${t('My phrases')}</h2><span class="grow"></span><button type="button" class="ghost icon-btn sm" data-side-fold aria-label="${t('Close')}" title="${t('Close')}">×</button></div></div>
    <div class="ps-b">${body}</div>`);
}
phrOnRender.push(sideRender);
const sideSetW = (w) => { pref.phrSideW = Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w))); sideLayout(); };

phrSideBtn.addEventListener('click', () => {
  pref.phrSide = !phr.side;
  savePref();
  sideLayout();
  if (phr.side) phrSide.querySelector('.ps-t')?.focus();
});
phrSide.addEventListener('toggle', (e) => { if (e.target.matches?.('.phr-cmd')) phr.cmdOpen = e.target.open; }, true);
phrSide.addEventListener('click', async (e) => {
  if (e.target.closest('[data-side-fold]')) { pref.phrSide = false; savePref(); sideLayout(); return phrSideBtn.focus(); }
  const b = e.target.closest('[data-side], [data-side-del], [data-side-save]');
  if (!b) return;
  const r = phrAll()[Number(b.dataset.side ?? b.dataset.sideDel ?? b.dataset.sideSave)];
  if (!r) return;
  if (b.dataset.side != null) return phrInsert(r.text);
  try { await (b.dataset.sideDel != null ? phrRemove(r) : phrSave(r)); phrRender(); } catch (err) { toast(err.message); }
});
phrSide.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); return phrMsg.focus(); } // 패널 닫기 · 승인 거절로 가지 않게
  if (e.target.classList?.contains('ps-grip') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); sideSetW(sideW() + (e.key === 'ArrowLeft' ? 20 : -20)); return savePref(); }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...phrSide.querySelectorAll('.ps-t')], at = rows.indexOf(document.activeElement);
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
});
// 폭 끌기: 왼쪽 가장자리를 왼쪽으로 끌면 넓어진다(220~420) · 놓으면 기억
let sideDrag = null;
phrSide.addEventListener('pointerdown', (e) => { if (!e.target.classList?.contains('ps-grip')) return; sideDrag = { x: e.clientX, w: sideW() }; e.target.setPointerCapture?.(e.pointerId); drawerEl.classList.add('dragging'); });
phrSide.addEventListener('pointermove', (e) => { if (sideDrag) sideSetW(sideDrag.w - (e.clientX - sideDrag.x)); });
phrSide.addEventListener('pointerup', () => { if (!sideDrag) return; sideDrag = null; drawerEl.classList.remove('dragging'); savePref(); });
// 창 · 패널 폭이 바뀌면 자리 잡기 / 겹쳐 띄우기를 다시 정한다(세션을 바꾸면 25 의 phrLoad 가 그 세션 몫으로 다시 그림)
window.addEventListener('resize', sideLayout);
if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => sideLayout()); ro.observe($('main')); ro.observe(drawerEl); } // 판 폭을 끌 때도
sideLayout();
