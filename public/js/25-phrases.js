// 「내 문장」: 입력 칸 단추 → 저장한 틀 · 잘 갖춘 내 요청 · 자주 쓴 지시문(일상 · 개발 · 명령), 입력 칸 아래 줄 왼쪽의 실시간 점검 칩, 내 말풍선 「☆ 저장」.
// 계산 · 점검 규칙은 서버(lib/phrases.mjs — 화면 js 에 한글 규칙을 두지 않으려고 /api/phrases/check) — 여기는 보여 주기만.
// 「넣기」는 입력 칸에 넣고 첫 {빈칸}을 골라 둘 뿐 보내지 않는다(보내기는 사용자가). 점검은 빠진 것만 보여 주고 고쳐 쓰지 않는다 — 효과를 주장하는 문구도 두지 않는다(ROADMAP 0단계 실측).
// 키보드: ↑↓ 줄 사이 · Enter 넣기 · Esc 닫기(초점은 단추로). 판 밖을 누르면 닫힌다
const phr = { data: null, error: '', tab: 'dev', edit: null };
const phrPop = $('#phr-pop'), phrBtn = $('#phr-btn'), phrMsg = $('#msg');
const PHR_TABS = [['daily', 'Daily'], ['dev', 'Dev'], ['cmd', 'Commands']];
const PHR_BLANK = { file: 'file', path: 'path', number: 'number', url: 'address', attach: 'attachment', hash: 'hash', text: 'text' };
const PHR_CHECKS = [['purpose', 'Purpose', 'Why · what for'], ['context', 'Background', 'What to base it on'], ['format', 'Output format', 'Shape of the result'], ['scope', 'Scope', 'How far · what to leave out'], ['done', 'Done when', 'How to check it']];
const blankLabel = (b) => t(PHR_BLANK[b] ?? 'text');
// 틀 → 고칠 수 있는 글(빈칸은 {이름}) · 보여 줄 HTML(빈칸은 점선 칩). 틀이 없으면 쓴 그대로
const phrText = (g) => (g.template ? g.template.map((p) => (p.blank ? `{${blankLabel(p.blank)}}` : p.text)).join(' ') : g.text);
const phrHtml = (text) => esc(text).replace(/\{([^{}\n]{1,30})\}/g, '<span class="blank">$1</span>');

// 지금 탭에 보일 줄: 저장한 틀 → 잘 갖춘 내 요청(점검 4항목↑ · 다시 시키지 않음) → 자주 쓴 지시문(많이 쓴 순 — 서버 순서 그대로)
function phrRows(kind) {
  const d = phr.data ?? {};
  return [...(d.saved ?? []).filter((s) => s.kind === kind).map((s) => ({ saved: s, text: s.text })),
    ...(d.wellFormed ?? []).filter((w) => w.kind === kind).map((w) => ({ well: w, text: w.text, kind: w.kind, keys: [w.key] })),
    ...(d.groups ?? []).filter((g) => g.kind === kind).map((g) => ({ group: g, text: phrText(g), kind: g.kind, keys: g.keys }))];
}
function phrRowHtml(r, i) {
  if (phr.edit && phr.edit.i === i) {
    return `<div class="phr-edit" id="phr-r-${i}"><label id="phr-edit-l" for="phr-edit-t">${t('Phrase to save — write the parts that change as {…}')}</label><textarea id="phr-edit-t" maxlength="500" aria-labelledby="phr-edit-l">${esc(phr.edit.text)}</textarea>
      <div class="row"><small>${t('Inserting selects the first {…}')}</small><button type="button" class="ghost" data-phr="cancel">${t('Cancel')}</button><button type="button" class="primary" data-phr="store">${t('Save')}</button></div></div>`;
  }
  const meta = r.saved ? t('Saved') : r.well ? t('Well-formed request') : t('{n} times · re-asked {m}', { n: r.group.count, m: r.group.reask });
  return `<div class="phr-row${r.saved ? ' saved' : r.well ? ' well' : ''}" id="phr-r-${i}" tabindex="-1" data-i="${i}"><div class="phr-t">${phrHtml(r.text)}</div><div class="phr-m">${esc(meta)}</div>
    <div class="phr-a">${r.saved ? `<button type="button" class="ghost" data-phr="del">${t('Delete')}</button>` : `<button type="button" class="ghost" data-phr="edit">${t('Save')}</button>`}<button type="button" data-phr="insert">${t('Insert')}</button></div></div>`;
}
function phrRender() {
  if (phrPop.hidden) return;
  const counts = Object.fromEntries(PHR_TABS.map(([k]) => [k, phrRows(k).length]));
  const top = `<div class="phr-top"><div class="seg" role="tablist">${PHR_TABS.map(([k, label]) => `<button type="button" class="tab" role="tab" aria-selected="${phr.tab === k}" data-tab="${k}">${t(label)} <b class="${counts[k] ? '' : 'zero'}">${counts[k]}</b></button>`).join('')}</div><span class="grow"></span><small>${t('Last 30 days · from this Mac’s history')}</small></div>`;
  const rows = phrRows(phr.tab);
  const body = phr.error ? `<p class="phr-note">${esc(phr.error)}</p>`
    : !phr.data ? `<p class="phr-note"><span class="spinner"></span> ${t('Reading your history… the first time can take a few seconds')}</p>`
    : rows.length ? rows.map(phrRowHtml).join('') : `<p class="phr-note">${t('Nothing here yet — requests you use 3 or more times show up here')}</p>`;
  setHtml(phrPop, `${top}<div class="phr-list">${body}</div><div class="phr-check" id="phr-check" hidden></div>`);
  liveRender();
}

async function phrLoad() {
  phr.error = '';
  try { phr.data = await apiJson('/api/phrases'); } catch (err) { phr.error = err.message; }
  phrRender();
  // 다시 그리면 초점 받은 칸이 바뀐다 — 초점이 판에 있었거나 어디에도 없으면(body) 첫 줄로, 입력 칸 등 다른 곳이면 그대로
  if (!phrPop.hidden && (document.activeElement === document.body || !document.activeElement)) (phrPop.querySelector('.phr-row') ?? phrPop.querySelector('.tab'))?.focus();
}
function phrOpen(on) {
  phrPop.hidden = !on;
  phrBtn.setAttribute('aria-expanded', String(on));
  phrBtn.classList.toggle('on', on);
  if (!on) { phr.edit = null; forget(phrPop); return; }
  $('#slash-pop').hidden = true; // 같은 자리 — 「/」 목록은 닫는다
  phrRender();
  phrLoad(); // 열 때마다 새로(서버가 요청 수가 그대로면 앞 결과를 바로 준다)
  (phrPop.querySelector('.phr-row') ?? phrPop.querySelector('.tab'))?.focus();
}

// 넣기: 입력 칸에 넣고 첫 {빈칸}을 골라 둔다 — 보내지 않는다(input 이벤트로 임시 저장 · 보내기 단추 상태 · 점검 칩만 따라온다)
function phrInsert(text) {
  phrMsg.value = text;
  phrMsg.dispatchEvent(new Event('input', { bubbles: true }));
  phrOpen(false);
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
  // 판 안에는 칩과 겹치지 않게 「비슷했던 내 요청」만
  const sim = $('#phr-check');
  if (!sim || phrPop.hidden) return;
  sim.hidden = !r.similar;
  if (r.similar) setHtml(sim, `<div class="phr-ex"><b>${t('A similar request of yours (not re-asked)')}</b><br>${esc(r.similar.text)}</div>`);
}

phrBtn.addEventListener('click', () => phrOpen(phrPop.hidden));
phrMsg.addEventListener('input', liveCheck);
phrMsg.addEventListener('focus', liveCheck); // 세션을 바꾸면 임시 저장 글이 input 없이 바뀐다
liveRender(); // 처음부터 ○ 다섯
// 판 밖 누름이면 닫기 — 누른 단추가 판을 다시 그리며 떨어져 나가도(저장 · 탭) 안에서 누른 것으로: contains 대신 이벤트 길(composedPath)
document.addEventListener('click', async (e) => {
  if (!phrPop.hidden && !e.composedPath().some((n) => n === phrPop || n === phrBtn)) phrOpen(false);
  // 내 말풍선 「☆ 저장」(06-history.js askBubble): 그 세션 key 와 함께 저장 — 잠기면 숨김(서버). 길면 서버가 거절(500자)
  const b = e.target.closest?.('[data-phr-save]');
  const s = b && state?.sessions?.find((x) => x.key === selected);
  if (!s) return;
  const text = b.closest('.ask')?.querySelector('.ask-p')?.innerText.trim() ?? '';
  try {
    const res = JSON.parse(await api('/api/phrases/save', { text, kind: text.startsWith('/') ? 'cmd' : s.cwd && s.cwd === state.home ? 'daily' : 'dev', keys: [s.key] }));
    if (phr.data) phr.data = { ...phr.data, saved: res.saved };
    toast(t('Saved to My phrases'));
  } catch (err) { toast(err.message); }
});
phrPop.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { phr.tab = tab.dataset.tab; phr.edit = null; return phrRender(); }
  const b = e.target.closest('[data-phr]');
  if (!b) return;
  const row = b.closest('[data-i], .phr-edit');
  const r = phrRows(phr.tab)[Number(row?.dataset.i ?? phr.edit?.i)];
  try {
    if (b.dataset.phr === 'insert') return phrInsert(r.text);
    if (b.dataset.phr === 'edit') { phr.edit = { i: Number(row.dataset.i), text: r.text, kind: r.kind, keys: r.keys }; phrRender(); return $('#phr-edit-t')?.focus(); }
    if (b.dataset.phr === 'cancel') { phr.edit = null; return phrRender(); }
    if (b.dataset.phr === 'store') {
      const res = JSON.parse(await api('/api/phrases/save', { text: $('#phr-edit-t').value, kind: phr.edit.kind, keys: phr.edit.keys }));
      Object.assign(phr, { edit: null, data: { ...phr.data, saved: res.saved } });
      toast(t('Saved to My phrases'));
      return phrRender();
    }
    if (b.dataset.phr === 'del') { phr.data = { ...phr.data, saved: JSON.parse(await api('/api/phrases/remove', { id: r.saved.id })).saved }; phrRender(); }
  } catch (err) { toast(err.message); }
});
// 판 안의 키: Esc 닫기(승인 거절 · 패널 닫기로 가지 않게 여기서 멈춤) · ↑↓ 줄 사이 · Enter 넣기(고치는 칸 · 단추 위에서는 그대로)
phrPop.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (phr.edit) { phr.edit = null; return phrRender(); } phrOpen(false); return phrBtn.focus(); }
  const rows = [...phrPop.querySelectorAll('.phr-row')];
  const at = rows.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (e.target.tagName === 'TEXTAREA') return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  } else if (e.key === 'Enter' && at >= 0 && !e.isComposing) {
    e.preventDefault();
    phrInsert(phrRows(phr.tab)[Number(rows[at].dataset.i)].text);
  }
});
