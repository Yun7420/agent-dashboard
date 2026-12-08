// 「내 문장」: 세션 패널 「내 문장」 탭(프로젝트 탭 → 저장한 틀 · 잘 갖춘 내 요청 · 이 프로젝트에서 자주) · 입력 칸 위 「자주」 줄(이 세션 프로젝트 몫 셋까지) ·
// 입력 칸 아래 줄 왼쪽의 실시간 점검 칩 · 내 말풍선 「☆ 저장」. 프로젝트 = 요청을 친 때 폴더의 저장소 뿌리(서버 lib/phrases-api.mjs) — 같은 폴더 세션은 같은 일을 되풀이(사용자 12-08)
// 계산 · 점검 규칙은 서버(lib/phrases.mjs — 화면 js 에 한글 규칙을 두지 않으려고 /api/phrases/check) — 여기는 보여 주기만.
// 「넣기」는 입력 칸에 넣고 첫 {빈칸}을 골라 둘 뿐 보내지 않는다(보내기는 사용자가). 점검은 빠진 것만 보여 주고 고쳐 쓰지 않는다 — 효과를 주장하는 문구도 두지 않는다(ROADMAP 0단계 실측).
// 키보드(탭 안): 프로젝트 탭 ← → · 줄 ↑↓ · Enter 넣기 · Esc 고치기 취소, 아니면 입력 칸으로
const phr = { data: null, error: '', proj: null, edit: null, at: 0, loading: null, side: false }; // side: 패널 안 목록이 펴져 있나(27-phrases-side.js)
const phrOnRender = []; // 뒤 파일(27-phrases-side.js)이 같이 그릴 것을 건다
const phrView = $('#phr-view'), phrStrip = $('#phr-strip'), phrMsg = $('#msg');
const PHR_TABS_MAX = 5; // 탭 줄에 보일 프로젝트(지금 프로젝트 + 최근 순) — 나머지는 「다른 프로젝트」 고르기로(실측 57개 · 요청 있는 프로젝트가 잘게 나뉨)
const PHR_STRIP_MAX = 3, PHR_STALE = 60_000; // 입력 칸 위 줄은 셋까지(좁으면 12-narrow 가 줄임) · 세션을 바꿀 때 이만큼 지났으면 다시 묻기
const PHR_BLANK = { file: 'file', path: 'path', number: 'number', url: 'address', attach: 'attachment', hash: 'hash', text: 'text' };
const PHR_CHECKS = [['purpose', 'Purpose', 'Why · what for'], ['context', 'Background', 'What to base it on'], ['format', 'Output format', 'Shape of the result'], ['scope', 'Scope', 'How far · what to leave out'], ['done', 'Done when', 'How to check it']];
const blankLabel = (b) => t(PHR_BLANK[b] ?? 'text');
// 틀 → 고칠 수 있는 글(빈칸은 {이름}) · 보여 줄 HTML(빈칸은 점선 칩). 틀이 없으면 쓴 그대로
const phrText = (g) => (g.template ? g.template.map((p) => (p.blank ? `{${blankLabel(p.blank)}}` : p.text)).join(' ') : g.text);
const phrHtml = (text) => esc(text).replace(/\{([^{}\n]{1,30})\}/g, '<span class="blank">$1</span>');
const projName = (root) => (root === 'cmd' ? t('Commands') : root === '~' ? t('Home') : root.split('/').pop());

// 이 세션의 프로젝트: 세션 폴더를 품은 프로젝트 중 가장 깊은 것(홈 「~」 은 홈 폴더 자체일 때만)
function phrCurrent() {
  const s = state?.sessions?.find((x) => x.key === selected);
  const cwd = s?.cwd ? tilde(s.cwd) : '';
  return (phr.data?.projects ?? []).map((p) => p.root).filter((r) => cwd === r || (r !== '~' && cwd.startsWith(`${r}/`))).sort((a, b) => b.length - a.length)[0] ?? null;
}
// 한 탭의 줄: 저장한 틀(이 프로젝트 · 프로젝트 모름) → 잘 갖춘 내 요청 → 자주 쓴 지시문(많이 쓴 순 — 서버 순서). 「명령」 탭은 저장한 명령 · 자주 쓴 명령
function phrRows(root) {
  const d = phr.data ?? {}, p = d.projects?.find((x) => x.root === root);
  const cmd = root === 'cmd';
  return [...(d.saved ?? []).filter((s) => (s.kind === 'cmd') === cmd && (cmd || s.root === root || !s.root)).map((s) => ({ saved: s, text: s.text })),
    ...(p?.wellFormed ?? []).map((w) => ({ well: w, text: w.text, keys: [w.key], root })),
    ...(cmd ? d.commands ?? [] : p?.groups ?? []).map((g) => ({ group: g, text: phrText(g), keys: g.keys, root: cmd ? undefined : root }))];
}
// 탭 차례: 지금 프로젝트 → 다른 프로젝트(최근 순 — 서버 순서) → 홈 → 명령. 제 몫(묶음 · 잘 갖춘 · 이 프로젝트에 저장한 틀)이 있는 프로젝트만(지금 프로젝트는 늘)
function phrTabs() {
  const cur = phrCurrent(), own = (p) => p.groups.length || p.wellFormed.length || phr.data.saved?.some((s) => s.root === p.root);
  const roots = (phr.data?.projects ?? []).filter((p) => p.root === cur || own(p)).map((p) => p.root);
  const order = [...(cur ? [cur] : []), ...roots.filter((r) => r !== cur && r !== '~'), ...(roots.includes('~') && cur !== '~' ? ['~'] : [])];
  return { shown: [...order.slice(0, PHR_TABS_MAX), 'cmd'], rest: order.slice(PHR_TABS_MAX) };
}
function phrRowHtml(r, i) {
  if (phr.edit && phr.edit.i === i) {
    return `<div class="phr-edit" id="phr-r-${i}"><label id="phr-edit-l" for="phr-edit-t">${t('Phrase to save — write the parts that change as {…}')}</label><textarea id="phr-edit-t" maxlength="500" aria-labelledby="phr-edit-l">${esc(phr.edit.text)}</textarea>
      <div class="row"><small>${t('Inserting selects the first {…}')}</small><button type="button" class="ghost" data-phr="cancel">${t('Cancel')}</button><button type="button" class="primary" data-phr="store">${t('Save')}</button></div></div>`;
  }
  const meta = r.saved ? (r.saved.root || r.saved.kind === 'cmd' ? t('Saved') : t('Saved · all projects')) : r.well ? t('Well-formed request') : t('{n} times · re-asked {m}', { n: r.group.count, m: r.group.reask });
  return `<div class="phr-row${r.saved ? ' saved' : r.well ? ' well' : ''}" id="phr-r-${i}" tabindex="-1" data-i="${i}"><div class="phr-t">${phrHtml(r.text)}</div><div class="phr-m">${esc(meta)}</div>
    <div class="phr-a">${r.saved ? `<button type="button" class="ghost" data-phr="del">${t('Delete')}</button>` : `<button type="button" class="ghost" data-phr="edit">${t('Save')}</button>`}<button type="button" data-phr="insert">${t('Insert')}</button></div></div>`;
}
function phrRender() {
  phrStripRender();
  phrOnRender.forEach((f) => f());
  if (phrView.hidden) return;
  const { shown, rest } = phrTabs();
  if (!shown.includes(phr.proj) && !rest.includes(phr.proj)) phr.proj = shown[0];
  const tab = (r) => `<button type="button" class="tab" role="tab" aria-selected="${phr.proj === r}" tabindex="${phr.proj === r ? 0 : -1}" data-proj="${esc(r)}" title="${esc(r === 'cmd' ? t('Commands') : r)}">${esc(projName(r))}${r === phrCurrent() ? ` <small>${t('this session')}</small>` : ''}</button>`;
  const more = rest.length ? `<select class="phr-more" aria-label="${t('Other projects')}"><option value="">${t('Other projects {n}', { n: rest.length })}</option>${rest.map((r) => `<option value="${esc(r)}"${phr.proj === r ? ' selected' : ''}>${esc(projName(r))}</option>`).join('')}</select>` : '';
  const top = `<div class="phr-top"><div class="phr-tabs" role="tablist" aria-label="${t('Projects')}">${shown.map(tab).join('')}</div>${more}</div>`;
  const rows = phrRows(phr.proj);
  const body = phr.error ? `<p class="phr-note">${esc(phr.error)}</p>`
    : !phr.data ? `<p class="phr-note"><span class="spinner"></span> ${t('Reading your history… the first time can take a few seconds')}</p>`
    : rows.length ? rows.map(phrRowHtml).join('') : `<p class="phr-note">${t('Nothing here yet — requests you use twice or more in this project show up here')}</p>`;
  setHtml(phrView, `<div class="phr-check" id="phr-check" hidden></div>${top}<div class="phr-list" role="tabpanel">${body}</div><p class="phr-foot">${t('Last 30 days · from this Mac’s history')}</p>`);
  liveRender();
}
// 입력 칸 위 「자주」 줄: 이 프로젝트에 저장한 틀 → 자동 묶음, 셋까지. 둘 다 없으면 줄을 그리지 않는다(자리 차지 안 함)
function phrStripRender() {
  const cur = phrCurrent();
  const items = cur ? phrRows(cur).filter((r) => (r.saved && r.saved.root === cur) || r.group).slice(0, PHR_STRIP_MAX) : [];
  phrStrip.hidden = !items.length || phr.side; // 패널 안 목록이 펴져 있으면 숨김
  setHtml(phrStrip, items.length ? `<small>${t('Often')}</small>${items.map((r, i) => `<button type="button" data-strip="${i}" title="${esc(r.text)}">${phrHtml(r.text)}</button>`).join('')}<button type="button" class="more" data-strip="all">${t('All')} ›</button>` : '');
}

// 다시 묻기: 탭을 열 때마다 · 세션을 바꿀 때 오래됐으면(서버가 요청 수가 그대로면 앞 결과를 바로 준다). 묻는 중엔 하나만
function phrLoad() {
  phr.loading ??= (async () => {
    phr.error = '';
    try { phr.data = await apiJson('/api/phrases'); phr.at = Date.now(); } catch (err) { phr.error = err.message; }
    phr.loading = null;
    phrRender();
  })();
  return phr.loading;
}
// 패널 탭이 바뀌면(08-now.js setTab 이 알림) — 내 문장 탭이면 지금 프로젝트로 · 새로, 세션을 바꾼 때(setTab('now'))는 줄만 맞추고 오래됐으면 새로
let phrKey = null;
document.querySelector('.tabs').addEventListener('tabchange', () => {
  if (drawerTab === 'phr') { if (phr.data) phr.proj = phrCurrent() ?? phr.proj; phrRender(); return phrLoad(); }
  if (phrKey === selected) return;
  phrKey = selected;
  phrStripRender();
  if (!phr.loading && Date.now() - phr.at > PHR_STALE) phrLoad();
});

// 넣기: 입력 칸에 넣고 첫 {빈칸}을 골라 둔다 — 보내지 않는다(input 이벤트로 임시 저장 · 보내기 단추 상태 · 점검 칩만 따라온다)
function phrInsert(text) {
  phrMsg.value = text;
  phrMsg.dispatchEvent(new Event('input', { bubbles: true }));
  phrMsg.focus();
  const m = /\{[^{}\n]+\}/.exec(text);
  if (m) phrMsg.setSelectionRange(m.index, m.index + m[0].length);
}

// 실시간 점검: 치는 동안 0.35초 멈추면 한 번 · 묻는 중엔 하나만(끝나고 글이 바뀌었으면 한 번 더) · 같은 글이면 다시 묻지 않음.
// 칩 다섯은 늘 그 자리(빈 입력이면 ○ 다섯) — 답이 올 때까지 앞 결과를 그대로 둔다. 예전엔 「지금 글 = 물어본 글」일 때만 보여서, 치는 동안 답이 늘
// 지난 글 몫이라 숨었다가 멈추면 나타났다(실사용 12-08 「나왔다 안 나왔다」, 실측: 낱말마다 멈추며 쳐도 끝날 때까지 10번 다 숨김). 못 물으면 앞 결과 그대로
const LIVE_EMPTY = { have: [], vague: [], similar: null };
const live = { text: '', result: LIVE_EMPTY, busy: false, again: false, timer: 0 };
const liveCheck = () => { clearTimeout(live.timer); live.timer = setTimeout(liveRun, 350); };
async function liveRun() {
  const text = phrMsg.value.trim();
  if (text.length < 4) Object.assign(live, { text: '', result: LIVE_EMPTY }); // 짧으면 ○ 다섯(묻지 않음)
  if (text.length < 4 || text === live.text) return liveRender();
  if (live.busy) { live.again = true; return; }
  live.busy = true;
  try { live.result = JSON.parse(await api('/api/phrases/check', { text })); live.text = text; } catch { /* 앞 결과 그대로 */ }
  live.busy = false;
  if (live.again) { live.again = false; return liveRun(); }
  liveRender();
}
function liveRender() {
  const r = phrMsg.value.trim().length < 4 ? LIVE_EMPTY : live.result;
  const n = r.have.length;
  const chips = PHR_CHECKS.map(([k, label, tip]) => `<span class="lc${r.have.includes(k) ? ' ok' : ''}" title="${t(label)} — ${t(tip)}">${r.have.includes(k) ? '✓' : '○'} ${t(label)}</span>`).join('');
  const vague = r.vague.length ? `<span class="lc warn" title="${t('Vague words: {words} — try saying what they point to', { words: r.vague.map((w) => `「${esc(w)}」`).join(' ') })}">${t('Vague words {n}', { n: r.vague.length })}</span>` : '';
  setHtml($('#phr-live'), `<span class="lc sum${n ? ' ok' : ''}" title="${PHR_CHECKS.map(([k, label]) => `${r.have.includes(k) ? '✓' : '○'} ${t(label)}`).join(' · ')}">${n ? '✓' : '○'} ${n}/5</span>${chips}${vague}`); // 같은 글이면 다시 그리지 않음(setHtml)
  // 「내 문장」 탭 맨 위에 「비슷했던 내 요청」 — 입력 칸 칩과 겹치지 않게(칩은 빠진 항목만)
  const sim = $('#phr-check');
  if (!sim || phrView.hidden) return;
  sim.hidden = !r.similar;
  if (r.similar) setHtml(sim, `<div class="phr-ex"><b>${t('A similar request of yours (not re-asked)')}</b><br>${esc(r.similar.text)}</div>`);
}


phrMsg.addEventListener('input', liveCheck);
phrMsg.addEventListener('focus', liveCheck); // 세션을 바꾸면 임시 저장 글이 input 없이 바뀐다
liveRender(); // 처음부터 ○ 다섯
phrStrip.addEventListener('click', (e) => {
  const b = e.target.closest('[data-strip]');
  if (!b) return;
  if (b.dataset.strip === 'all') { setTab('phr'); return phrView.querySelector('[role=tab][aria-selected=true]')?.focus(); }
  const cur = phrCurrent(), r = cur && phrRows(cur).filter((x) => (x.saved && x.saved.root === cur) || x.group)[Number(b.dataset.strip)];
  if (r) phrInsert(r.text);
});
// 내 말풍선 「☆ 저장」(06-history.js askBubble): 그 세션 key 와 함께 저장 — 프로젝트는 서버가 그 세션에서 찾는다 · 잠기면 숨김(서버). 길면 서버가 거절(500자)
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-phr-save]');
  const s = b && state?.sessions?.find((x) => x.key === selected);
  if (!s) return;
  const text = b.closest('.ask')?.querySelector('.ask-p')?.innerText.trim() ?? '';
  try {
    const res = JSON.parse(await api('/api/phrases/save', { text, kind: text.startsWith('/') ? 'cmd' : 'dev', keys: [s.key], ...(phrCurrent() ? { root: phrCurrent() } : {}) }));
    if (phr.data) phr.data = { ...phr.data, saved: res.saved };
    phrRender();
    toast(t('Saved to My phrases'));
  } catch (err) { toast(err.message); }
});
phrView.addEventListener('change', (e) => { if (e.target.matches('.phr-more') && e.target.value) { phr.proj = e.target.value; phr.edit = null; phrRender(); } });
phrView.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-proj]');
  if (tab) { phr.proj = tab.dataset.proj; phr.edit = null; return phrRender(); }
  const b = e.target.closest('[data-phr]');
  if (!b) return;
  const row = b.closest('[data-i], .phr-edit');
  const r = phrRows(phr.proj)[Number(row?.dataset.i ?? phr.edit?.i)];
  try {
    if (b.dataset.phr === 'insert') return phrInsert(r.text);
    if (b.dataset.phr === 'edit') { phr.edit = { i: Number(row.dataset.i), text: r.text, keys: r.keys, root: r.root }; phrRender(); return $('#phr-edit-t')?.focus(); }
    if (b.dataset.phr === 'cancel') { phr.edit = null; return phrRender(); }
    if (b.dataset.phr === 'store') {
      const text = $('#phr-edit-t').value;
      const res = JSON.parse(await api('/api/phrases/save', { text, kind: phr.proj === 'cmd' ? 'cmd' : 'dev', keys: phr.edit.keys, ...(phr.edit.root ? { root: phr.edit.root } : {}) }));
      Object.assign(phr, { edit: null, data: { ...phr.data, saved: res.saved } });
      toast(t('Saved to My phrases'));
      return phrRender();
    }
    if (b.dataset.phr === 'del') { phr.data = { ...phr.data, saved: JSON.parse(await api('/api/phrases/remove', { id: r.saved.id })).saved }; phrRender(); }
  } catch (err) { toast(err.message); }
});
// 탭 안의 키: Esc 고치기 취소 · 아니면 입력 칸으로(패널 닫기 · 승인 거절로 가지 않게 여기서 멈춤) · 프로젝트 탭 ← → · 줄 ↑↓ · Enter 넣기(고치는 칸 · 단추 위에서는 그대로)
phrView.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (phr.edit) { phr.edit = null; return phrRender(); } return phrMsg.focus(); }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target.closest?.('.phr-tabs')) {
    e.preventDefault();
    const tabs = [...phrView.querySelectorAll('.phr-tabs [data-proj]')];
    const i = tabs.findIndex((x) => x.dataset.proj === phr.proj);
    phr.proj = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].dataset.proj;
    phr.edit = null;
    phrRender();
    return phrView.querySelector('.phr-tabs [aria-selected=true]')?.focus();
  }
  const rows = [...phrView.querySelectorAll('.phr-row')];
  const at = rows.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  } else if (e.key === 'Enter' && at >= 0 && !e.isComposing) {
    e.preventDefault();
    phrInsert(phrRows(phr.proj)[Number(rows[at].dataset.i)].text);
  }
});
