// 「내 문장」 옆 칸(Cursor 옆 패널 꼴 — 사용자 12-08 「옆 패널로 아예 새로 열려야」): 세션 패널 오른쪽에 넷째 칸 — 자기 머리 · 닫기 · 왼쪽 가장자리 끌어 폭.
// 패널 머리 ≣ 로 열고 닫는다(열림 · 폭 pref.phrSide · pref.phrSideW 기억). 자리는 패널 오른쪽 여백(padding)이라, 조직도 폭을 재는 곳(07-center · 03-graph 가
// 패널 사각형 폭을 씀)이 저절로 그만큼 비킨다. 그러면 조직도가 PHR_GRAPH_MIN 보다 좁아질 때는 자리를 잡지 않고 조직도 위에 겹쳐 띄운다(.over).
// 좁은 화면(860 이하)은 칸 대신 「내 문장」 탭(12-narrow.css). 줄은 25-phrases.js 와 같은 차례(phrRows) · 누르면 넣기만(보내지 않음) · × 지우기 · ☆ 그대로 저장
// 키보드: 프로젝트 칩 ← → · 칩에서 ↓ 첫 줄 · ↑↓ 줄 사이 · Enter 넣기(단추) · Esc 입력 칸으로 · 폭 손잡이 ← → 20px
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
  if (open) { if (phr.data) phr.proj = phrCurrent() ?? phr.proj; sideRender(); if (!phr.data && !phr.loading) phrLoad(); }
}
// 모양은 있는 구성 요소만(사용자 12-08 「정렬이 엉망」): 머리 = 세션 패널 머리(.head · .head-top · h2 — 같은 높이 · 선 · 제목 크기), 프로젝트 = .seg · .tab,
// 구역 이름 = 「변경한 파일」 소제목(.chg-h), 보조 줄 = .phr-m, 단추 = .icon-btn.sm. 왼쪽 끝은 한 줄(칩 · 구역 이름 · 글 · 보조 줄), 간격은 구역 > 항목 > 줄(05-approval.css)
// 프로젝트 칩: 이 세션 프로젝트 → 다른 프로젝트 → 홈 → 명령(25 의 탭 차례), 다섯 넘는 프로젝트는 「다른 프로젝트」 고르기
function sideRender() {
  if (!phr.side) return;
  const { shown, rest } = phrTabs(), cur = phrCurrent();
  if (!shown.includes(phr.proj) && !rest.includes(phr.proj)) phr.proj = shown[0];
  const chip = (r) => `<button type="button" class="tab" role="tab" aria-selected="${phr.proj === r}" tabindex="${phr.proj === r ? 0 : -1}" data-side-proj="${esc(r)}" title="${esc(r === 'cmd' ? t('Commands') : r)}${r === cur ? ` · ${t('this session')}` : ''}">${esc(projName(r))}</button>`;
  const more = rest.length ? `<select id="ps-more" aria-label="${t('Other projects')}"><option value="">${t('Other projects {n}', { n: rest.length })}</option>${rest.map((r) => `<option value="${esc(r)}"${phr.proj === r ? ' selected' : ''}>${esc(projName(r))}</option>`).join('')}</select>` : '';
  const rows = phr.data ? phrRows(phr.proj) : [];
  const meta = (r) => (r.saved ? (r.saved.root || r.saved.kind === 'cmd' ? '' : t('Saved · all projects')) : r.well ? '' : t('{n} times · re-asked {m}', { n: r.group.count, m: r.group.reask }));
  const row = (r) => { const i = rows.indexOf(r), m = meta(r); return `<div class="ps-r"><button type="button" class="ps-t" data-side="${i}" title="${esc(r.text)}">${phrHtml(r.text)}</button>${r.saved ? `<button type="button" class="ghost icon-btn sm" data-side-del="${i}" aria-label="${t('Delete')}" title="${t('Delete')}">×</button>` : `<button type="button" class="ghost icon-btn sm" data-side-save="${i}" aria-label="${t('Save to My phrases')}" title="${t('Save to My phrases')}">☆</button>`}${m ? `<div class="phr-m">${esc(m)}</div>` : ''}</div>`; };
  const sec = (title, xs) => (xs.length ? `<section class="ps-sec"><div class="chg-h">${t(title)}</div><div class="ps-list">${xs.map(row).join('')}</div></section>` : '');
  const body = phr.error ? `<p class="phr-note">${esc(phr.error)}</p>`
    : !phr.data ? `<p class="phr-note"><span class="spinner"></span> ${t('Reading your history… the first time can take a few seconds')}</p>`
    : !rows.length ? `<p class="phr-note">${t('Nothing here yet — requests you use twice or more in this project show up here')}</p>`
    : sec('Saved', rows.filter((r) => r.saved)) + sec('Well-formed request', rows.filter((r) => r.well)) + sec(phr.proj === 'cmd' ? 'Commands' : 'Often', rows.filter((r) => r.group));
  setHtml(phrSide, `<div class="ps-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${t('Resize the My phrases panel')}" title="${t('Drag to resize · ← →')}"></div>
    <div class="head"><div class="head-top"><h2>${t('My phrases')}</h2><span class="grow"></span><button type="button" class="ghost icon-btn sm" data-side-fold aria-label="${t('Close')}" title="${t('Close')}">×</button></div></div>
    <div class="ps-b"><div class="ps-proj"><div class="seg" role="tablist" aria-label="${t('Projects')}">${shown.map(chip).join('')}</div>${more}</div>${body}</div>`);
}
phrOnRender.push(sideRender);
const sideSetW = (w) => { pref.phrSideW = Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w))); sideLayout(); };

phrSideBtn.addEventListener('click', () => {
  pref.phrSide = !phr.side;
  savePref();
  sideLayout();
  if (phr.side) phrSide.querySelector('[data-side-proj][aria-selected=true]')?.focus();
});
phrSide.addEventListener('change', (e) => { if (e.target.id === 'ps-more' && e.target.value) { phr.proj = e.target.value; sideRender(); } });
phrSide.addEventListener('click', async (e) => {
  if (e.target.closest('[data-side-fold]')) { pref.phrSide = false; savePref(); sideLayout(); return phrSideBtn.focus(); }
  const tab = e.target.closest('[data-side-proj]');
  if (tab) { phr.proj = tab.dataset.sideProj; return sideRender(); }
  const b = e.target.closest('[data-side], [data-side-del], [data-side-save]');
  if (!b) return;
  const r = phrRows(phr.proj)[Number(b.dataset.side ?? b.dataset.sideDel ?? b.dataset.sideSave)];
  if (!r) return;
  if (b.dataset.side != null) return phrInsert(r.text);
  try {
    const res = b.dataset.sideDel != null ? await api('/api/phrases/remove', { id: r.saved.id })
      : await api('/api/phrases/save', { text: r.text, kind: phr.proj === 'cmd' ? 'cmd' : 'dev', keys: r.keys ?? [], ...(r.root ? { root: r.root } : {}) });
    phr.data = { ...phr.data, saved: JSON.parse(res).saved };
    if (b.dataset.sideSave != null) toast(t('Saved to My phrases'));
    phrRender();
  } catch (err) { toast(err.message); }
});
phrSide.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); return phrMsg.focus(); } // 패널 닫기 · 승인 거절로 가지 않게
  if (e.target.classList?.contains('ps-grip') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); sideSetW(sideW() + (e.key === 'ArrowLeft' ? 20 : -20)); return savePref(); }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target.closest?.('.ps-proj .seg')) { // 프로젝트 칩 ← →(끝에서 돎)
    e.preventDefault();
    const tabs = [...phrSide.querySelectorAll('[data-side-proj]')], i = tabs.findIndex((x) => x.dataset.sideProj === phr.proj);
    phr.proj = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].dataset.sideProj;
    sideRender();
    return phrSide.querySelector('[data-side-proj][aria-selected=true]')?.focus();
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...phrSide.querySelectorAll('.ps-t')], at = rows.indexOf(document.activeElement);
  if (e.target.tagName === 'SELECT') return;
  if (e.target.closest?.('.ps-proj .seg') && e.key === 'ArrowDown') { e.preventDefault(); return rows[0]?.focus(); } // 칩에서 ↓ 는 첫 줄로
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
});
// 폭 끌기: 왼쪽 가장자리를 왼쪽으로 끌면 넓어진다(220~420) · 놓으면 기억
let sideDrag = null;
phrSide.addEventListener('pointerdown', (e) => { if (!e.target.classList?.contains('ps-grip')) return; sideDrag = { x: e.clientX, w: sideW() }; e.target.setPointerCapture?.(e.pointerId); drawerEl.classList.add('dragging'); });
phrSide.addEventListener('pointermove', (e) => { if (sideDrag) sideSetW(sideDrag.w - (e.clientX - sideDrag.x)); });
phrSide.addEventListener('pointerup', () => { if (!sideDrag) return; sideDrag = null; drawerEl.classList.remove('dragging'); savePref(); });
// 세션을 바꾸면 그 세션 프로젝트로 · 창 · 패널 폭이 바뀌면 자리 잡기 / 겹쳐 띄우기를 다시 정한다
let sideKey = null;
document.querySelector('.tabs').addEventListener('tabchange', () => { if (sideKey === selected) return; sideKey = selected; if (phr.data) phr.proj = phrCurrent() ?? phr.proj; sideRender(); });
window.addEventListener('resize', sideLayout);
if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => sideLayout()); ro.observe($('main')); ro.observe(drawerEl); } // 판 폭을 끌 때도
sideLayout();
