// 「내 문장」: 고른 세션의 프로젝트에서 저장한 틀 · 잘 갖춘 내 요청 · 자주 쓴 요청(사용자 12-08 「그 세션에서 자주 쓰는 것만」 — 다른 프로젝트 고르기 없음) + 「/」 명령(접힌 구역).
// 넓은 화면은 패널 옆 칸(27-phrases-side.js), 좁은 화면은 패널 「내 문장」 탭 · 입력 칸 위 「자주」 줄(셋까지) · 입력 칸 아래 실시간 점검 칩 · 내 말풍선 「☆ 저장」.
// 프로젝트 = 요청을 친 때 폴더의 저장소 뿌리(서버 lib/phrases-api.mjs). 계산 · 점검 규칙은 서버(화면 js 에 한글 규칙을 두지 않으려고 /api/phrases/check) — 여기는 보여 주기만.
// 「넣기」는 입력 칸에 넣고 첫 {빈칸}을 골라 둘 뿐 보내지 않는다(보내기는 사용자가). 점검은 빠진 것만 보여 주고 고쳐 쓰지 않는다 — 효과를 주장하는 문구도 두지 않는다(ROADMAP 0단계 실측).
// 키보드(탭 안): 줄 ↑↓ · Enter 넣기 · Esc 고치기 취소, 아니면 입력 칸으로
const phr = { data: null, key: null, error: '', edit: null, loading: null, side: false, cmdOpen: false }; // side: 옆 칸이 열려 있나(27) · cmdOpen: 「명령」 구역을 폈나
const phrOnRender = []; // 뒤 파일(27-phrases-side.js)이 같이 그릴 것을 건다
const phrView = $('#phr-view'), phrStrip = $('#phr-strip'), phrMsg = $('#msg');
const PHR_STRIP_MAX = 3; // 입력 칸 위 줄은 셋까지(좁으면 12-narrow 가 줄임)
const PHR_BLANK = { file: 'file', path: 'path', number: 'number', url: 'address', attach: 'attachment', hash: 'hash', text: 'text' };
const PHR_CHECKS = [['purpose', 'Purpose', 'Why · what for'], ['context', 'Background', 'What to base it on'], ['format', 'Output format', 'Shape of the result'], ['scope', 'Scope', 'How far · what to leave out'], ['done', 'Done when', 'How to check it']];
const blankLabel = (b) => t(PHR_BLANK[b] ?? 'text');
// 틀 → 고칠 수 있는 글(빈칸은 {이름}) · 보여 줄 HTML(빈칸은 점선 칩). 틀이 없으면 쓴 그대로
const phrText = (g) => (g.template ? g.template.map((p) => (p.blank ? `{${blankLabel(p.blank)}}` : p.text)).join(' ') : g.text);
const phrHtml = (text) => esc(text).replace(/\{([^{}\n]{1,30})\}/g, '<span class="blank">$1</span>');

// 줄: 저장한 틀(이 프로젝트 · 프로젝트 모름 — 서버가 다른 프로젝트 것은 빼고 줌) → 잘 갖춘 내 요청 → 자주 쓴 지시문(많이 쓴 순), 그 뒤 「명령」(저장한 명령 · 자주 쓴 명령)
// 한 배열로 — 번호(data-i)가 화면 · 옆 칸 · 키보드에서 같다. cmd: 「명령」 구역 줄
function phrAll() {
  const d = phr.data ?? {}, root = d.root ?? undefined;
  return [...(d.saved ?? []).filter((s) => s.kind !== 'cmd').map((s) => ({ saved: s, text: s.text })),
    ...(d.wellFormed ?? []).map((w) => ({ well: w, text: w.text, keys: [w.key], root })),
    ...(d.groups ?? []).map((g) => ({ group: g, text: phrText(g), keys: g.keys, root })),
    ...(d.saved ?? []).filter((s) => s.kind === 'cmd').map((s) => ({ saved: s, text: s.text, cmd: true })),
    ...(d.commands ?? []).map((g) => ({ group: g, text: phrText(g), keys: g.keys, cmd: true }))];
}
const phrEmpty = () => `<p class="phr-note">${t('Requests you ☆ save or use twice or more in this project show up here')}</p>`;
function phrRowHtml(r, i) {
  if (phr.edit && phr.edit.i === i) {
    return `<div class="phr-edit" id="phr-r-${i}"><label id="phr-edit-l" for="phr-edit-t">${t('Phrase to save — write the parts that change as {…}')}</label><textarea id="phr-edit-t" maxlength="500" aria-labelledby="phr-edit-l">${esc(phr.edit.text)}</textarea>
      <div class="row"><small>${t('Inserting selects the first {…}')}</small><button type="button" class="ghost" data-phr="cancel">${t('Cancel')}</button><button type="button" class="primary" data-phr="store">${t('Save')}</button></div></div>`;
  }
  const meta = r.saved ? (r.saved.root || r.saved.kind === 'cmd' ? t('Saved') : t('Saved · all projects')) : r.well ? t('Well-formed request') : t('{n} times · re-asked {m}', { n: r.group.count, m: r.group.reask });
  return `<div class="phr-row${r.saved ? ' saved' : r.well ? ' well' : ''}" id="phr-r-${i}" tabindex="-1" data-i="${i}"><div class="phr-t">${phrHtml(r.text)}</div><div class="phr-m">${esc(meta)}</div>
    <div class="phr-a">${r.saved ? `<button type="button" class="ghost" data-phr="del">${t('Delete')}</button>` : `<button type="button" class="ghost" data-phr="edit">${t('Save')}</button>`}<button type="button" data-phr="insert">${t('Insert')}</button></div></div>`;
}
// 「명령」 구역: 접힌 채(폈는지는 phr.cmdOpen — 다시 그려도 그대로). rows 는 [번호, 줄]
const phrCmdHtml = (rows, rowHtml, cls = '') => (rows.length ? `<details class="phr-cmd ${cls}"${phr.cmdOpen ? ' open' : ''}><summary class="chg-h">${t('Commands')} ${rows.length}</summary>${rows.map(([i, r]) => rowHtml(r, i)).join('')}</details>` : '');
function phrRender() {
  phrStripRender();
  phrOnRender.forEach((f) => f());
  if (phrView.hidden) return;
  const all = phrAll().map((r, i) => [i, r]), main = all.filter(([, r]) => !r.cmd), cmd = all.filter(([, r]) => r.cmd);
  const body = phr.error ? `<p class="phr-note">${esc(phr.error)}</p>`
    : !phr.data ? `<p class="phr-note"><span class="spinner"></span> ${t('Reading your history… the first time can take a few seconds')}</p>`
    : (main.length ? main.map(([i, r]) => phrRowHtml(r, i)).join('') : phrEmpty()) + phrCmdHtml(cmd, phrRowHtml);
  setHtml(phrView, `<div class="phr-check" id="phr-check" hidden></div><div class="phr-list">${body}</div><p class="phr-foot">${t('Last 30 days · from this Mac’s history')}</p>`);
  liveRender();
}
// 입력 칸 위 「자주」 줄: 이 프로젝트에 저장한 틀 → 자주 쓴 요청, 셋까지. 없으면 줄을 그리지 않는다(자리 차지 안 함)
const phrStripItems = () => phrAll().filter((r) => !r.cmd && ((r.saved && r.saved.root) || r.group)).slice(0, PHR_STRIP_MAX);
function phrStripRender() {
  const items = phrStripItems();
  phrStrip.hidden = !items.length || phr.side; // 옆 칸이 열려 있으면 숨김
  setHtml(phrStrip, items.length ? `<small>${t('Often')}</small>${items.map((r, i) => `<button type="button" data-strip="${i}" title="${esc(r.text)}">${phrHtml(r.text)}</button>`).join('')}<button type="button" class="more" data-strip="all">${t('All')} ›</button>` : '');
}

// 고른 세션 몫을 묻는다 — 세션을 바꾸면 그 세션으로(묻는 중에 바뀌면 끝난 뒤 한 번 더). 서버가 기록이 그대로면 앞 결과를 바로 준다
function phrLoad() {
  phr.loading ??= (async () => {
    const key = selected;
    phr.error = '';
    try { phr.data = await apiJson(`/api/phrases?key=${encodeURIComponent(key ?? '')}`); phr.key = key; } catch (err) { phr.error = err.message; }
    phr.loading = null;
    if (selected !== key) return phrLoad();
    phrRender();
  })();
  return phr.loading;
}
// 패널 탭이 바뀌면(08-now.js setTab 이 알림 — 세션을 바꿀 때도 setTab('now')) — 내 문장 탭이면 새로, 다른 세션이면 그 세션 몫으로
document.querySelector('.tabs').addEventListener('tabchange', () => {
  if (drawerTab === 'phr') { phrRender(); return phrLoad(); }
  if (phr.key !== selected && !phr.loading) phrLoad();
});

// 넣기: 입력 칸에 넣고 첫 {빈칸}을 골라 둔다 — 보내지 않는다(input 이벤트로 임시 저장 · 보내기 단추 상태 · 점검 칩만 따라온다)
function phrInsert(text) {
  phrMsg.value = text;
  phrMsg.dispatchEvent(new Event('input', { bubbles: true }));
  phrMsg.focus();
  const m = /\{[^{}\n]+\}/.exec(text);
  if (m) phrMsg.setSelectionRange(m.index, m.index + m[0].length);
}
// 저장 · 지우기 공용: 서버는 이 프로젝트 몫 저장 목록을 돌려준다
async function phrSave(r, text = r.text) {
  const res = JSON.parse(await api('/api/phrases/save', { text, kind: r.cmd ? 'cmd' : 'dev', keys: r.keys ?? [], ...(r.root ? { root: r.root } : {}) }));
  phr.data = { ...phr.data, saved: res.saved };
  toast(t('Saved to My phrases'));
}
async function phrRemove(r) {
  phr.data = { ...phr.data, saved: JSON.parse(await api('/api/phrases/remove', { id: r.saved.id, root: phr.data?.root ?? null })).saved };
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
  try { live.result = JSON.parse(await api('/api/phrases/check', { text, ...(selected ? { key: selected } : {}) })); live.text = text; } catch { /* 앞 결과 그대로 */ }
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
  if (b.dataset.strip === 'all') { // 넓은 화면은 옆 칸을 연다(27), 좁은 화면은 탭
    if (innerWidth > 860) { if (!phr.side) $('#phr-side-btn').click(); return; } // 열기는 ≣ 단추가(27 — 뒤 파일 함수를 직접 부르지 않게)
    setTab('phr'); return phrView.querySelector('.phr-row')?.focus();
  }
  const r = phrStripItems()[Number(b.dataset.strip)];
  if (r) phrInsert(r.text);
});
// 내 말풍선 「☆ 저장」(06-history.js askBubble): 그 세션 key · 프로젝트와 함께 저장 — 잠기면 숨김(서버). 길면 서버가 거절(500자)
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-phr-save]');
  const s = b && state?.sessions?.find((x) => x.key === selected);
  if (!s) return;
  const text = b.closest('.ask')?.querySelector('.ask-p')?.innerText.trim() ?? '';
  try { await phrSave({ text, cmd: text.startsWith('/'), keys: [s.key], root: phr.key === s.key ? phr.data?.root : undefined }); phrRender(); } catch (err) { toast(err.message); }
});
phrView.addEventListener('toggle', (e) => { if (e.target.matches?.('.phr-cmd')) phr.cmdOpen = e.target.open; }, true);
phrView.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-phr]');
  if (!b) return;
  const row = b.closest('[data-i], .phr-edit');
  const r = phrAll()[Number(row?.dataset.i ?? phr.edit?.i)];
  try {
    if (b.dataset.phr === 'insert') return phrInsert(r.text);
    if (b.dataset.phr === 'edit') { phr.edit = { i: Number(row.dataset.i), text: r.text }; phrRender(); return $('#phr-edit-t')?.focus(); }
    if (b.dataset.phr === 'cancel') { phr.edit = null; return phrRender(); }
    if (b.dataset.phr === 'store') { await phrSave(r, $('#phr-edit-t').value); phr.edit = null; return phrRender(); }
    if (b.dataset.phr === 'del') { await phrRemove(r); phrRender(); }
  } catch (err) { toast(err.message); }
});
// 탭 안의 키: Esc 고치기 취소 · 아니면 입력 칸으로(패널 닫기 · 승인 거절로 가지 않게 여기서 멈춤) · 줄 ↑↓ · Enter 넣기(고치는 칸 · 단추 위에서는 그대로)
phrView.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (phr.edit) { phr.edit = null; return phrRender(); } return phrMsg.focus(); }
  const rows = [...phrView.querySelectorAll('.phr-row')];
  const at = rows.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (e.target.tagName === 'TEXTAREA') return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  } else if (e.key === 'Enter' && at >= 0 && !e.isComposing) {
    e.preventDefault();
    phrInsert(phrAll()[Number(rows[at].dataset.i)].text);
  }
});
