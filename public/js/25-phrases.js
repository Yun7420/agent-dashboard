// 「내 문장」(사용자 12-08 — 목록 칸 · 탭은 없앰, 옆 칸은 「이 세션 요청」 27-requests.js): 입력 칸 위 「자주」 줄 · 입력 칸 아래 실시간 점검 칩 · 내 말풍선 「☆ 저장」.
// 「자주」 줄 = 고른 세션의 프로젝트에 ☆ 저장한 틀 → 그 프로젝트에서 두 번 이상 쓴 요청, 셋까지(서버 lib/phrases-api.mjs — 프로젝트 = 요청을 친 때 폴더의 저장소 뿌리).
// 계산 · 점검 규칙은 서버(화면 js 에 한글 규칙을 두지 않으려고 /api/phrases/check) — 여기는 보여 주기만.
// 「넣기」는 입력 칸에 넣고 첫 {빈칸}을 골라 둘 뿐 보내지 않는다(보내기는 사용자가). 점검은 빠진 것만 보여 주고 고쳐 쓰지 않는다 — 효과를 주장하는 문구도 두지 않는다(ROADMAP 0단계 실측).
const phr = { data: null, key: null, loading: null };
const phrStrip = $('#phr-strip'), phrMsg = $('#msg');
const PHR_STRIP_MAX = 3; // 입력 칸 위 줄은 셋까지(좁으면 12-narrow 가 줄임)
const PHR_BLANK = { file: 'file', path: 'path', number: 'number', url: 'address', attach: 'attachment', hash: 'hash', text: 'text' };
const PHR_CHECKS = [['purpose', 'Purpose', 'Why · what for'], ['context', 'Background', 'What to base it on'], ['format', 'Output format', 'Shape of the result'], ['scope', 'Scope', 'How far · what to leave out'], ['done', 'Done when', 'How to check it']];
const blankLabel = (b) => t(PHR_BLANK[b] ?? 'text');
// 틀 → 넣을 글(빈칸은 {이름}) · 보여 줄 HTML(빈칸은 점선 칩). 틀이 없으면 쓴 그대로
const phrText = (g) => (g.template ? g.template.map((p) => (p.blank ? `{${blankLabel(p.blank)}}` : p.text)).join(' ') : g.text);
const phrHtml = (text) => esc(text).replace(/\{([^{}\n]{1,30})\}/g, '<span class="blank">$1</span>');

// 「자주」 줄: 이 프로젝트에 저장한 틀(서버가 이 프로젝트 · 프로젝트 모름만 줌 — 모름은 빼고) → 자주 쓴 요청, 셋까지. 없으면 줄을 그리지 않는다(자리 차지 안 함)
const phrStripItems = () => [...(phr.data?.saved ?? []).filter((s) => s.root).map((s) => s.text), ...(phr.data?.groups ?? []).map(phrText)].slice(0, PHR_STRIP_MAX);
function phrStripRender() {
  const items = phrStripItems();
  phrStrip.hidden = !items.length;
  setHtml(phrStrip, items.length ? `<small>${t('Often')}</small>${items.map((text, i) => `<button type="button" data-strip="${i}" title="${esc(text)}">${phrHtml(text)}</button>`).join('')}` : '');
}
// 고른 세션 몫을 묻는다 — 세션을 바꾸면 그 세션으로(묻는 중에 바뀌면 끝난 뒤 한 번 더). 서버가 기록이 그대로면 앞 결과를 바로 준다
function phrLoad() {
  phr.loading ??= (async () => {
    const key = selected;
    try { phr.data = await apiJson(`/api/phrases?key=${encodeURIComponent(key ?? '')}`); phr.key = key; } catch { /* 줄 없이 */ }
    phr.loading = null;
    if (selected !== key) return phrLoad();
    phrStripRender();
  })();
  return phr.loading;
}
// 세션을 바꾸면(06-history.js 가 setTab('now') → 08-now.js 가 tabchange) 그 세션 몫으로
document.querySelector('.tabs').addEventListener('tabchange', () => { if (phr.key !== selected && !phr.loading) phrLoad(); });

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
}

phrMsg.addEventListener('input', liveCheck);
phrMsg.addEventListener('focus', liveCheck); // 세션을 바꾸면 임시 저장 글이 input 없이 바뀐다
liveRender(); // 처음부터 ○ 다섯
phrStrip.addEventListener('click', (e) => {
  const b = e.target.closest('[data-strip]');
  const text = b && phrStripItems()[Number(b.dataset.strip)];
  if (text) phrInsert(text);
});
// 내 말풍선 「☆ 저장」(06-history.js askBubble): 그 세션 key · 프로젝트와 함께 저장 — 잠기면 숨김(서버). 길면 서버가 거절(500자)
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-phr-save]');
  const s = b && state?.sessions?.find((x) => x.key === selected);
  if (!s) return;
  const text = b.closest('.ask')?.querySelector('.ask-p')?.innerText.trim() ?? '';
  try {
    const root = phr.key === s.key ? phr.data?.root : undefined;
    const res = JSON.parse(await api('/api/phrases/save', { text, kind: text.startsWith('/') ? 'cmd' : 'dev', keys: [s.key], ...(root ? { root } : {}) }));
    if (phr.data) phr.data = { ...phr.data, saved: res.saved };
    phrStripRender();
    toast(t('Saved to My phrases'));
  } catch (err) { toast(err.message); }
});
