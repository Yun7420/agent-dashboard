// 「내 문장」: 입력 칸 단추 → 내가 자주 쓴 요청 묶음(일상 · 개발 · 명령) · 저장한 틀 · 쓰는 중인 요청 점검. 계산 · 점검 규칙은 서버(lib/phrases.mjs) — 여기는 보여 주기만.
// 「넣기」는 입력 칸에 넣고 첫 {빈칸}을 골라 둘 뿐 보내지 않는다(보내기는 사용자가). 점검은 빠진 것만 보여 주고 고쳐 쓰지 않는다 — 효과를 주장하는 문구도 두지 않는다(ROADMAP 0단계 실측).
// 키보드: ↑↓ 줄 사이 · Enter 넣기 · Esc 닫기(초점은 단추로). 판 밖을 누르면 닫힌다
const phr = { data: null, error: '', tab: 'dev', edit: null, checkSeq: 0, checkTimer: 0 };
const phrPop = $('#phr-pop'), phrBtn = $('#phr-btn'), phrMsg = $('#msg');
const PHR_TABS = [['daily', 'Daily'], ['dev', 'Dev'], ['cmd', 'Commands']];
const PHR_BLANK = { file: 'file', path: 'path', number: 'number', url: 'address', attach: 'attachment', hash: 'hash', text: 'text' };
const PHR_CHECKS = [['purpose', 'Purpose', 'Why · what for'], ['context', 'Background', 'What to base it on'], ['format', 'Output format', 'Shape of the result'], ['scope', 'Scope', 'How far · what to leave out'], ['done', 'Done when', 'How to check it']];
const blankLabel = (b) => t(PHR_BLANK[b] ?? 'text');
// 틀 → 고칠 수 있는 글(빈칸은 {이름}) · 보여 줄 HTML(빈칸은 점선 칩). 틀이 없으면 쓴 그대로
const phrText = (g) => (g.template ? g.template.map((p) => (p.blank ? `{${blankLabel(p.blank)}}` : p.text)).join(' ') : g.text);
const phrHtml = (text) => esc(text).replace(/\{([^{}\n]{1,30})\}/g, '<span class="blank">$1</span>');

// 지금 탭에 보일 줄: 저장한 틀이 먼저, 그다음 자주 쓴 묶음(많이 쓴 순 — 서버 순서 그대로)
function phrRows(kind) {
  const d = phr.data ?? { saved: [], groups: [] };
  return [...d.saved.filter((s) => s.kind === kind).map((s) => ({ saved: s, text: s.text })), ...d.groups.filter((g) => g.kind === kind).map((g) => ({ group: g, text: phrText(g) }))];
}
function phrRowHtml(r, i) {
  if (phr.edit && phr.edit.i === i) {
    return `<div class="phr-edit" id="phr-r-${i}"><label id="phr-edit-l" for="phr-edit-t">${t('Phrase to save — write the parts that change as {…}')}</label><textarea id="phr-edit-t" maxlength="500" aria-labelledby="phr-edit-l">${esc(phr.edit.text)}</textarea>
      <div class="row"><small>${t('Inserting selects the first {…}')}</small><button type="button" class="ghost" data-phr="cancel">${t('Cancel')}</button><button type="button" class="primary" data-phr="store">${t('Save')}</button></div></div>`;
  }
  const meta = r.saved ? t('Saved') : t('{n} times · re-asked {m}', { n: r.group.count, m: r.group.reask });
  return `<div class="phr-row${r.saved ? ' saved' : ''}" id="phr-r-${i}" tabindex="-1" data-i="${i}"><div class="phr-t">${phrHtml(r.text)}</div><div class="phr-m">${esc(meta)}</div>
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
  phrCheck(true);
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

// 넣기: 입력 칸에 넣고 첫 {빈칸}을 골라 둔다 — 보내지 않는다(input 이벤트로 임시 저장 · 보내기 단추 상태만 따라온다)
function phrInsert(text) {
  phrMsg.value = text;
  phrMsg.dispatchEvent(new Event('input', { bubbles: true }));
  phrOpen(false);
  phrMsg.focus();
  const m = /\{[^{}\n]+\}/.exec(text);
  if (m) phrMsg.setSelectionRange(m.index, m.index + m[0].length);
}

// 쓰는 중인 요청 점검(서버 lib/phrases.mjs checkPrompt): 빠진 항목 · 흐린 말 · 비슷했던 내 요청. 글이 짧으면 숨김
function phrCheck(now = false) {
  clearTimeout(phr.checkTimer);
  phr.checkTimer = setTimeout(async () => {
    const box = $('#phr-check');
    const text = phrMsg.value.trim();
    if (!box || phrPop.hidden) return;
    if (text.length < 4) { box.hidden = true; return; }
    const seq = ++phr.checkSeq;
    let r;
    try { r = JSON.parse(await api('/api/phrases/check', { text })); } catch { return; }
    if (seq !== phr.checkSeq || phrPop.hidden) return;
    const chips = PHR_CHECKS.map(([k, label, tip]) => `<span class="${r.have.includes(k) ? 'ok' : ''}" title="${t(tip)}">${r.have.includes(k) ? '✓' : '○'} ${t(label)}</span>`).join('');
    const vague = r.vague.length ? `<p class="phr-note">${t('Vague words: {words} — try saying what they point to', { words: r.vague.map((w) => `「${esc(w)}」`).join(' ') })}</p>` : '';
    const similar = r.similar ? `<div class="phr-ex"><b>${t('A similar request of yours (not re-asked)')}</b><br>${esc(r.similar.text)}</div>` : '';
    setHtml(box, `<h4>${t('Checking your request — only what’s missing; it won’t rewrite it')}</h4><div class="phr-items">${chips}</div>${vague}${similar}`);
    box.hidden = false;
  }, now ? 0 : 300);
}

phrBtn.addEventListener('click', () => phrOpen(phrPop.hidden));
phrMsg.addEventListener('input', () => { if (!phrPop.hidden) phrCheck(); });
// 판 밖 누름이면 닫기 — 누른 단추가 판을 다시 그리며 떨어져 나가도(저장 · 탭) 안에서 누른 것으로: contains 대신 이벤트 길(composedPath)
document.addEventListener('click', (e) => { if (!phrPop.hidden && !e.composedPath().some((n) => n === phrPop || n === phrBtn)) phrOpen(false); });
phrPop.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { phr.tab = tab.dataset.tab; phr.edit = null; return phrRender(); }
  const b = e.target.closest('[data-phr]');
  if (!b) return;
  const row = b.closest('[data-i], .phr-edit');
  const r = phrRows(phr.tab)[Number(row?.dataset.i ?? phr.edit?.i)];
  try {
    if (b.dataset.phr === 'insert') return phrInsert(r.text);
    if (b.dataset.phr === 'edit') { phr.edit = { i: Number(row.dataset.i), text: r.text, kind: r.group.kind, keys: r.group.keys }; phrRender(); return $('#phr-edit-t')?.focus(); }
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
