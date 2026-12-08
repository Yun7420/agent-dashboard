// 「이 세션이 읽는 규칙」(⋯ → 읽는 규칙): 도구가 기록에 남긴 목록(lib/rules-api.mjs — 없으면 문서 규칙 어림). 보기 · 에디터로 열기만(쓰기 · 지우기 없음).
// 켤 때 읽음(모든 대화에 늘 들어감) · 열면서 읽음(하위 폴더 파일을 열 때 한 번) 두 덩어리. 줄마다 종류 · 토큰 어림 · 고친 날 · 읽은 뒤 바뀜 · 같이 읽는 세션.
// 에디터로 열기는 경로가 아니라 번호만 보낸다 — 서버가 그 세션 목록에서 다시 찾는다. 앱은 폴더 열기 메뉴와 같은 목록(환경 점검 editors) —
// 창(top layer) 위로는 작은 메뉴(#dir-menu)가 뜨지 못해 줄마다 앱 단추로
const RULE_KIND = { user: 'You', project: 'Project', memory: 'Auto memory', managed: 'Policy', nested: 'Subfolder' }; // 「Memory」 는 사전에서 메모리(RAM)라 따로
const OLD_DAYS = 30; // 이보다 오래 고치지 않은 파일은 흐린 경고색
let rulesKey = null;

const ruleApps = () => (envData?.editors?.length ? envData.editors : [{ id: 'finder', label: 'Finder' }]);
const ruleAge = (d) => (d == null ? t('gone') : d === 0 ? t('edited today') : d === 1 ? t('edited yesterday') : t('edited {n} days ago', { n: d }));
function ruleRow(it) {
  const shared = it.shared.length ? `<span tabindex="0" data-tip="${esc(it.shared.join(' · '))}">${t('read by {n} sessions', { n: it.shared.length + 1 })}</span>` : `<span>${t('this session only')}</span>`;
  return `<div class="rl-row"><div class="rl-p"><span>${esc(it.path)}</span><span class="rl-k">${t(RULE_KIND[it.kind] ?? 'Project')}</span></div>
    <div class="rl-m"><span>${t('about {n} tokens', { n: it.tokens.toLocaleString() })}</span><span class="${it.missing || it.changed ? 'chg' : it.ageDays >= OLD_DAYS ? 'old' : ''}">${ruleAge(it.ageDays)}${it.changed ? ` — ${t('changed since read; re-read at auto-compact or a new session')}` : ''}</span>${shared}${it.kind === 'memory' ? `<span>${t('first 200 lines · 25KB only')}</span>` : ''}</div>
    <div class="rl-a">${it.missing ? '' : ruleApps().map((a) => `<button type="button" class="ghost" data-rule-open="${it.i}" data-app="${esc(a.id)}">${esc(a.id === 'finder' ? t('Show') : a.label)}</button>`).join('')}</div></div>`;
}
function rulesRender(r, s) {
  const start = r.items.filter((x) => x.when === 'start'), opened = r.items.filter((x) => x.when === 'opened');
  const sum = (xs) => xs.reduce((a, x) => a + x.tokens, 0).toLocaleString();
  $('#rules-sub').textContent = `${s.title} · ${tilde(s.cwd ?? '')} · ${r.source === 'record' ? t('from the record') : t('estimated — no record yet')}`;
  const group = (title, note, xs) => (xs.length ? `<h4>${t(title)} <small>${t(note)}</small></h4>${xs.map(ruleRow).join('')}` : '');
  setHtml($('#rules-body'), r.source === 'unsupported' ? `<p class="rl-note">${t('Only Claude Code sessions for now')}</p>` : !r.items.length ? `<p class="rl-note">${t('No rules found for this session')}</p>`
    : `<div class="rl-sum"><span>${t('At start {n} · about {tok} tokens', { n: start.length, tok: sum(start) })}</span>${opened.length ? `<span>${t('While working {n} · about {tok}', { n: opened.length, tok: sum(opened) })}</span>` : ''}${r.items.some((x) => x.changed) ? `<span>${t('Changed since read {n}', { n: r.items.filter((x) => x.changed).length })}</span>` : ''}</div>`
      + group('Read at start', 'In every conversation', start) + group('Read while working', 'Once, when a file in that folder was opened — this conversation', opened));
}
async function openRules() {
  $('#more-menu').classList.remove('show');
  const s = state?.sessions?.find((x) => x.key === selected);
  if (!s || sealed(s)) return;
  rulesKey = s.key;
  $('#rules-sub').textContent = '';
  setHtml($('#rules-body'), `<p class="rl-note"><span class="spinner"></span> ${t('Reading…')}</p>`);
  openModal($('#rules-dlg'), $('#more-btn'));
  try {
    const r = await apiJson(`/api/rules?key=${encodeURIComponent(s.key)}`);
    if (rulesKey === s.key) rulesRender(r, s);
  } catch (err) { setHtml($('#rules-body'), `<p class="rl-note">${esc(err.message)}</p>`); }
}
$('#rules-btn').addEventListener('click', openRules);
// 열기: 누른 앱으로(서버가 번호 → 파일 · 경로 검사)
$('#rules-body').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rule-open]');
  if (!b) return;
  try { await api(`/api/rules/open?key=${encodeURIComponent(rulesKey)}`, { i: Number(b.dataset.ruleOpen), app: b.dataset.app }); } catch (err) { toast(err.message); }
});
