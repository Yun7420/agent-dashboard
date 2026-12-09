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
async function openRules(key = selected) {
  $('#more-menu').classList.remove('show');
  const s = state?.sessions?.find((x) => x.key === key);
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
$('#rules-btn').addEventListener('click', () => openRules());
// 열기: 누른 앱으로(서버가 번호 → 파일 · 경로 검사)
$('#rules-body').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rule-open]');
  if (!b) return;
  try { await api(`/api/rules/open?key=${encodeURIComponent(rulesKey)}`, { i: Number(b.dataset.ruleOpen), app: b.dataset.app }); } catch (err) { toast(err.message); }
});

// 조직도 「규칙 보기」(상태 칩 줄 끝 단추 · 기본 켬 · pref.rulesMap 기억): 칸 아래 테두리에 꼬리표 — Claude Code 칸은 내 규칙, 폴더 칸은 그 폴더 안 규칙 파일
// (+ 「위 n」 폴더 밖 · 위 폴더 파일), 세션 칸은 기억(읽은 뒤 바뀌면 경고색). 꼬리표를 누르면 위의 「읽는 규칙」 창. 위 파일을 같이 읽는 폴더는
// 폴더 칸에 올리거나 초점이 갔을 때만 점선으로 잇는다(늘 그리면 도구 → 폴더 선과 엇갈림 — 시안 실측). 데이터는 /api/rules/map 한 번(잠긴 세션은 서버가 뺌)
const RMAP_AGE = 30_000; // 세션들이 그대로면 이만큼 앞 결과
const rmap = { data: null, at: 0, sig: '', loading: false, hover: null };
const SVGNS = 'http://www.w3.org/2000/svg';
const tok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const rmapSig = () => (state?.sessions ?? []).filter((s) => s.status !== 'ended').map((s) => s.key).sort().join('|');
async function rmapLoad() {
  if (rmap.loading) return;
  rmap.loading = true;
  try { rmap.data = await apiJson('/api/rules/map'); rmap.at = Date.now(); rmap.sig = rmapSig(); } catch { rmap.data = null; } // 못 읽으면 꼬리표 없이(조직도는 그대로)
  rmap.loading = false;
  rmapDecorate();
}
// 칸 하나에 꼬리표: 칸(첫 rect) 가운데 아래 테두리에 걸친다 — 칸보다 넓어지지 않게 글자를 줄임(칸 폭 · 7px 기준)
function rmapTag(g, text, open, chg) {
  const rc = g.querySelector(':scope > rect'), w = +rc.getAttribute('width'), h = +rc.getAttribute('height');
  const label = fit(text, Math.floor((w - 20) / 6.2)), t = document.createElementNS(SVGNS, 'g');
  t.setAttribute('class', `rb${chg ? ' chg' : ''}`); t.setAttribute('tabindex', '0'); t.setAttribute('role', 'button'); t.dataset.rulesOpen = open;
  t.innerHTML = `<title>${esc(text)}</title><rect rx="8" height="16"></rect><text text-anchor="middle" x="${w / 2}" y="${h + 3.5}">${esc(label)}</text>`;
  g.append(t);
  const tw = t.querySelector('text').getComputedTextLength?.() + 12 || label.length * 6.2 + 12;
  Object.entries({ width: tw, x: w / 2 - tw / 2, y: h - 8 }).forEach(([k, v]) => t.querySelector('rect').setAttribute(k, v));
}
function rmapDecorate() {
  document.querySelectorAll('#viewport .rb, #viewport .rl-line').forEach((x) => x.remove());
  if (!pref.rulesMap || !state) return;
  if (!rmap.data || rmapSig() !== rmap.sig || Date.now() - rmap.at > RMAP_AGE) { if (!rmap.loading) rmapLoad(); if (!rmap.data) return; }
  // 이 브라우저에서 잠긴 채인 세션은 꼬리표에서 뺀다(서버도 잠긴 세션을 빼고 주지만 — 풀림이 끝난 직후 · 데모 자료에서도 겹으로)
  const shut = new Set((state.sessions ?? []).filter((x) => sealed(x)).map((x) => x.key));
  const by = new Map(rmap.data.sessions.filter((x) => !shut.has(x.key)).map((x) => [x.key, x]));
  const nodes = [...document.querySelectorAll('#viewport g.node')];
  const under = (g) => nodes.filter((x) => x.dataset.key && x.dataset.path.startsWith(`${g.dataset.path}.`) && by.has(x.dataset.key)).map((x) => by.get(x.dataset.key));
  for (const g of nodes) {
    const kids = under(g);
    if (g.dataset.key && by.has(g.dataset.key)) { const m = by.get(g.dataset.key).memory; if (m) rmapTag(g, m.changed ? t('Auto memory · changed') : t('Auto memory'), g.dataset.key, m.changed); }
    else if (g.dataset.dir && kids.length) {
      const own = new Map(kids.flatMap((x) => x.own.map((f) => [f.path, f.tokens]))), up = new Set(kids.flatMap((x) => x.up));
      const parts = [own.size ? `CLAUDE.md ~${tok([...own.values()].reduce((a, b) => a + b, 0))}` : '', up.size ? t('up {n}', { n: up.size }) : ''].filter(Boolean);
      if (parts.length) rmapTag(g, parts.join(' · '), kids[0].key);
    } else if (!g.dataset.key && !g.dataset.dir && g.dataset.path.split('.').length === 2 && kids.length && rmap.data.user.length) {
      rmapTag(g, t('My rules {n} · ~{tok}', { n: rmap.data.user.length, tok: tok(rmap.data.user.reduce((a, f) => a + f.tokens, 0)) }), kids.some((x) => x.key === selected) ? selected : kids[0].key);
    }
  }
  if (rmap.hover) rmapLines(rmap.hover);
}
// 올린 폴더와 같은 위 파일을 읽는 다른 폴더 칸을 점선으로(칸 위 가운데끼리)
function rmapLines(dir) {
  const by = new Map(rmap.data?.sessions.map((x) => [x.key, x]) ?? []), nodes = [...document.querySelectorAll('#viewport g.node')];
  const ups = (g) => new Set(nodes.filter((x) => x.dataset.key && x.dataset.path.startsWith(`${g.dataset.path}.`)).flatMap((x) => by.get(x.dataset.key)?.up ?? []));
  const folders = nodes.filter((g) => g.dataset.dir), from = folders.find((g) => g.dataset.dir === dir);
  if (!from) return;
  const mine = ups(from), at = (g) => { const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(g.getAttribute('transform')); return [+m[1] + +g.querySelector(':scope > rect').getAttribute('width') / 2, +m[2]]; };
  const [x1, y1] = at(from);
  for (const g of folders) {
    if (g === from || ![...ups(g)].some((p) => mine.has(p))) continue;
    const [x2, y2] = at(g), l = document.createElementNS(SVGNS, 'path');
    l.setAttribute('class', 'rl-line'); l.setAttribute('d', `M${x1},${y1} C${x1},${Math.min(y1, y2) - 40} ${x2},${Math.min(y1, y2) - 40} ${x2},${y2}`);
    $('#viewport').prepend(l);
  }
}
pref.rulesMap ??= true; // 기본 켬(사용자 12-08 「조직도에 아직 반영되지 않았네요」 — 기본 끔 · 그림만인 단추라 못 찾음)
function rmapSync() { const b = $('#rules-toggle'); b.setAttribute('aria-pressed', String(Boolean(pref.rulesMap))); b.classList.toggle('on', Boolean(pref.rulesMap)); rmapDecorate(); }
$('#rules-toggle').addEventListener('click', () => { pref.rulesMap = !pref.rulesMap; savePref(); rmapSync(); });
// 조직도를 다시 그리면(03-graph.js setHtml — 같은 글이면 그대로) 꼬리표를 다시 붙인다. 꼬리표는 칸 안이라 이 감시(바로 아래 자식만)에 안 걸리고,
// 점선(.rl-line)은 바로 아래에 넣으니 그것만 바뀐 때는 넘긴다(아니면 지우고 다시 그리기가 끝없이 돈다)
const rmapOwn = (n) => n.classList?.contains('rl-line');
if (typeof MutationObserver === 'function') new MutationObserver((ms) => { if (ms.some((m) => [...m.addedNodes, ...m.removedNodes].some((n) => !rmapOwn(n)))) rmapDecorate(); }).observe($('#viewport'), { childList: true });
const rmapOpen = (e) => { const tg = e.target.closest?.('[data-rules-open]'); if (!tg) return; e.stopPropagation(); e.preventDefault(); openRules(tg.dataset.rulesOpen); };
document.addEventListener('click', rmapOpen, true); // 잡기 단계 — 칸 누르기(세션 고르기 · 접기)로 가지 않게
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') rmapOpen(e); }, true);
const rmapHover = (dir) => { if (rmap.hover === dir) return; rmap.hover = dir; document.querySelectorAll('#viewport .rl-line').forEach((x) => x.remove()); if (dir && pref.rulesMap) rmapLines(dir); };
for (const ev of ['mouseover', 'focusin']) $('#viewport').addEventListener(ev, (e) => rmapHover(e.target.closest?.('g.node[data-dir]')?.dataset.dir ?? null));
$('#viewport').addEventListener('mouseleave', () => rmapHover(null));
rmapSync();
