// 「내 문장」 패널 안 오른쪽 목록(Cursor 터미널 목록 꼴 — 사용자 12-08): 대화 | 목록 190. 머리 ≣ 단추로 펴고 접는다(기본 접힘 · 한 번 펴면 pref.phrSide 기억).
// 패널이 좁으면(PHR_SIDE_MIN 아래 — 대화가 360 아래) 저절로 접히고, 넓히면 기억한 대로. 좁은 화면(860 이하)은 목록 대신 「내 문장」 탭(12-narrow.css).
// 줄은 25-phrases.js 와 같은 차례(phrRows) · 누르면 넣기만(보내지 않음) · 저장한 틀 × 지우기 · 자주 쓴 것 ☆ 그대로 저장({빈칸} 고쳐 저장은 좁은 화면 탭에서)
// 키보드: ↑↓ 줄 사이 · Enter 넣기(단추) · Esc 입력 칸으로
const PHR_SIDE_MIN = 550, PHR_NARROW = 860;
const phrSide = $('#phr-side'), phrSideBtn = $('#phr-side-btn');
const sideFits = () => innerWidth > PHR_NARROW && $('#drawer').getBoundingClientRect().width >= PHR_SIDE_MIN;

// 펼침 = 기억한 값 && 폭이 됨. 위 · 아래는 패널 머리 · 입력 칸 높이에 맞춘다(입력 칸은 글이 길면 자란다)
function sideLayout() {
  const open = Boolean(pref.phrSide) && sideFits(), changed = open !== phr.side;
  phr.side = open;
  $('#drawer').classList.toggle('side', open);
  phrSide.hidden = !open;
  phrSideBtn.setAttribute('aria-pressed', String(open));
  phrSideBtn.classList.toggle('on', open);
  if (open) { phrSide.style.top = `${$('#drawer .head').offsetHeight}px`; phrSide.style.bottom = `${$('#composer').offsetHeight}px`; }
  if (innerWidth > PHR_NARROW && drawerTab === 'phr') setTab('now'); // 넓은 화면엔 「내 문장」 탭이 없다
  if (!changed) return;
  phrStripRender(); // 목록이 펴져 있으면 입력 칸 위 「자주」 줄은 숨김
  if (open) { if (phr.data) phr.proj = phrCurrent() ?? phr.proj; sideRender(); if (!phr.data && !phr.loading) phrLoad(); }
}
// 프로젝트 고르기(좁아서 탭 대신): 이 세션 프로젝트 → 다른 프로젝트 → 홈 → 명령 — 25 의 탭 차례에 「다른 프로젝트」 를 펼쳐 붙인 것
function sideRender() {
  if (!phr.side) return;
  const { shown, rest } = phrTabs(), all = [...shown.slice(0, -1), ...rest, 'cmd'], cur = phrCurrent();
  if (!all.includes(phr.proj)) phr.proj = all[0];
  const rows = phr.data ? phrRows(phr.proj) : [];
  const row = (r) => { const i = rows.indexOf(r); return `<div class="ps-r"><button type="button" class="ps-t" data-side="${i}" title="${esc(r.text)}">${phrHtml(r.text)}</button>${r.saved ? `<button type="button" class="ghost icon-btn sm" data-side-del="${i}" aria-label="${t('Delete')}" title="${t('Delete')}">×</button>` : `<button type="button" class="ghost icon-btn sm" data-side-save="${i}" aria-label="${t('Save to My phrases')}" title="${t('Save to My phrases')}">☆</button>`}</div>`; };
  const sec = (title, xs) => (xs.length ? `<h5>${t(title)}</h5>${xs.map(row).join('')}` : '');
  const body = phr.error ? `<p class="phr-note">${esc(phr.error)}</p>`
    : !phr.data ? `<p class="phr-note"><span class="spinner"></span> ${t('Reading your history… the first time can take a few seconds')}</p>`
    : !rows.length ? `<p class="phr-note">${t('Nothing here yet — requests you use twice or more in this project show up here')}</p>`
    : sec('Saved', rows.filter((r) => r.saved)) + sec('Well-formed request', rows.filter((r) => r.well)) + sec(phr.proj === 'cmd' ? 'Commands' : 'Often', rows.filter((r) => r.group));
  setHtml(phrSide, `<div class="ps-h"><select id="ps-proj" aria-label="${t('Projects')}">${all.map((r) => `<option value="${esc(r)}"${r === phr.proj ? ' selected' : ''}>${esc(projName(r))}${r === cur ? ` · ${t('this session')}` : ''}</option>`).join('')}</select><button type="button" class="ghost icon-btn sm" data-side-fold aria-label="${t('Close list')}" title="${t('Close list')}">›</button></div><div class="ps-b">${body}</div>`);
}
phrOnRender.push(sideRender);

phrSideBtn.addEventListener('click', () => {
  pref.phrSide = !phr.side;
  savePref();
  if (pref.phrSide && !sideFits()) toast(t('Widen the panel to see the list'));
  sideLayout();
  if (phr.side) $('#ps-proj')?.focus();
});
phrSide.addEventListener('change', (e) => { if (e.target.id === 'ps-proj') { phr.proj = e.target.value; sideRender(); } });
phrSide.addEventListener('click', async (e) => {
  if (e.target.closest('[data-side-fold]')) { pref.phrSide = false; savePref(); sideLayout(); return phrSideBtn.focus(); }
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
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...phrSide.querySelectorAll('.ps-t')], at = rows.indexOf(document.activeElement);
  if (e.target.tagName === 'SELECT' && e.key === 'ArrowUp') return;
  if (e.target.tagName === 'SELECT' && !e.altKey) { e.preventDefault(); return rows[0]?.focus(); } // 고르기에서 ↓ 는 첫 줄로(목록 펼치기는 Alt+↓ · 누르기)
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
});
// 세션을 바꾸면 그 세션 프로젝트로 · 폭이 바뀌면(창 · 패널 끌기 · 입력 칸이 자람) 다시 맞춤
let sideKey = null;
document.querySelector('.tabs').addEventListener('tabchange', () => { if (sideKey === selected) return; sideKey = selected; if (phr.data) phr.proj = phrCurrent() ?? phr.proj; sideRender(); });
window.addEventListener('resize', sideLayout);
if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => sideLayout()); ro.observe($('#drawer')); ro.observe($('#composer')); }
sideLayout();
