// 「이 세션이 읽는 규칙」(조직도 세션 칸 「기억」 꼬리표 → 창): 도구가 기록에 남긴 목록(lib/rules-api.mjs — 없으면 문서 규칙 어림). 보기 · 에디터로 열기만(쓰기 · 지우기 없음).
// 켤 때 읽음(모든 대화에 늘 들어감) · 열면서 읽음(하위 폴더 파일을 열 때 한 번) 두 덩어리. 파일마다 한 줄: 이름 · 폴더(길면 앞을 …) · 종류 · 토큰 어림 · 고친 날(오래됨 · 읽은 뒤 바뀜은 고친 날 색으로만).
// 줄을 누르면 그 아래에 파일 앞 40줄(/api/rules/peek — 비밀 꼴은 서버가 가림), ↗ 는 위에서 고른 에디터로 열기. 열기 · 보기 모두 경로가 아니라 번호만 보낸다 — 서버가 그 세션 목록에서 다시 찾는다.
// 에디터 고르기는 창 위 한 곳(pref.ruleApp 기억 — 예전엔 줄마다 VS Code · Cursor 단추). 앱 목록은 폴더 열기 메뉴와 같은 환경 점검 editors
const RULE_KIND = { user: 'You', project: 'Project', memory: 'Auto memory', managed: 'Policy', nested: 'Subfolder' }; // 「Memory」 는 사전에서 메모리(RAM)라 따로
const OLD_DAYS = 30; // 이보다 오래 고치지 않은 파일은 고친 날을 경고색
let rulesKey = null;
const rulePeeks = new Map(); // 번호 → 받은 앞부분(창을 열 때마다 비움)

const ruleApps = () => (envData?.editors?.length ? envData.editors : [{ id: 'finder', label: 'Finder' }]);
const ruleApp = () => ruleApps().find((a) => a.id === pref.ruleApp) ?? ruleApps()[0];
const ruleAge = (d) => (d == null ? t('gone') : d === 0 ? t('edited today') : d === 1 ? t('edited yesterday') : t('edited {n} days ago', { n: d }));
const ruleDir = (p) => { const d = p.split('/').slice(0, -1); return d.length > 4 ? [d[0], '…', ...d.slice(-2)].join('/') : d.join('/'); }; // 폴더만 · 길면 앞을 「…」로(전체는 펼치면)
function ruleRow(it) {
  const age = it.missing || it.changed ? 'chg' : it.ageDays >= OLD_DAYS ? 'old' : '', open = rulePeeks.has(it.i);
  const line = `<span class="rl-car" aria-hidden="true">${it.missing ? '' : open ? '▾' : '▸'}</span><b>${esc(it.path.split('/').pop())}</b><span class="rl-dir">${esc(ruleDir(it.path))}</span><span class="rl-k">${t(RULE_KIND[it.kind] ?? 'Project')}</span><span class="grow"></span><span class="rl-m"><span class="rl-tok">${t('{n} tokens', { n: it.tokens.toLocaleString() })} · </span><span class="${age}">${ruleAge(it.ageDays)}</span></span>`;
  const pk = rulePeeks.get(it.i), pre = !open ? '' : `<div class="rl-pre"><small>${esc(it.path)}</small>${pk === 'wait' ? `<p class="rl-note"><span class="spinner"></span> ${t('Reading…')}</p>` : typeof pk === 'string' ? `<p class="rl-note">${esc(pk)}</p>` : `<pre>${pk.lines.map((l) => esc(l)).join('\n')}</pre><small>${t(pk.more ? 'First 40 lines · secrets hidden · edit in your editor' : 'Whole file · secrets hidden · edit in your editor')}</small>`}</div>`;
  return `<div class="rl-row${open ? ' open' : ''}">${it.missing ? `<div class="rl-line">${line}</div>` : `<button type="button" class="rl-line" data-rule-peek="${it.i}" aria-expanded="${open}">${line}</button><button type="button" class="ghost icon-btn sm rl-open" data-rule-open="${it.i}" title="${esc(t('Open in {app}', { app: ruleApp().id === 'finder' ? 'Finder' : ruleApp().label }))}" aria-label="${esc(t('Open in {app}', { app: ruleApp().label }))}">↗</button>`}${pre}</div>`;
}
let rulesData = null;
function rulesRender(r = rulesData?.r, s = rulesData?.s) {
  if (!r) return;
  rulesData = { r, s };
  const start = r.items.filter((x) => x.when === 'start'), opened = r.items.filter((x) => x.when === 'opened');
  const sum = (xs) => xs.reduce((a, x) => a + x.tokens, 0).toLocaleString();
  $('#rules-sub').textContent = `${s.title} · ${tilde(s.cwd ?? '')} · ${r.source === 'record' ? t('from the record') : t('estimated — no record yet')}`;
  const group = (title, note, xs) => (xs.length ? `<h4>${t(title)} <small>${t(note)}</small></h4>${xs.map(ruleRow).join('')}` : '');
  const apps = ruleApps().length > 1 ? `<div class="rl-ed">${t('Open in')} <span class="seg" role="group">${ruleApps().map((a) => `<button type="button" data-rule-app="${esc(a.id)}" aria-pressed="${a.id === ruleApp().id}" class="tab${a.id === ruleApp().id ? " on" : ""}">${esc(a.label)}</button>`).join('')}</span></div>` : '';
  setHtml($('#rules-body'), r.source === 'unsupported' ? `<p class="rl-note">${t('Only Claude Code sessions for now')}</p>` : !r.items.length ? `<p class="rl-note">${t('No rules found for this session')}</p>`
    : apps + `<div class="rl-sum"><span>${t('At start {n} · about {tok} tokens', { n: start.length, tok: sum(start) })}</span>${opened.length ? `<span>${t('While working {n} · about {tok}', { n: opened.length, tok: sum(opened) })}</span>` : ''}${r.items.some((x) => x.changed) ? `<span>${t('Changed since read {n}', { n: r.items.filter((x) => x.changed).length })}</span>` : ''}</div>`
      + group('Read at start', 'In every conversation', start) + group('Read while working', 'Once, when a file in that folder was opened — this conversation', opened));
}
async function openRules(key = selected, opener) {
  const s = state?.sessions?.find((x) => x.key === key);
  if (!s || sealed(s)) return;
  rulesKey = s.key; rulesData = null; rulePeeks.clear();
  $('#rules-sub').textContent = '';
  setHtml($('#rules-body'), `<p class="rl-note"><span class="spinner"></span> ${t('Reading…')}</p>`);
  openModal($('#rules-dlg'), opener);
  try {
    const r = await apiJson(`/api/rules?key=${encodeURIComponent(s.key)}`);
    if (rulesKey === s.key) rulesRender(r, s);
  } catch (err) { setHtml($('#rules-body'), `<p class="rl-note">${esc(err.message)}</p>`); }
}
// 줄 누르기 = 앞부분 펼치기 · 접기(한 번 받은 것은 창이 열린 동안 기억) · ↗ = 고른 에디터로 열기 · 위 에디터 고르기 = 기억
$('#rules-body').addEventListener('click', async (e) => {
  const key = rulesKey, app = e.target.closest('[data-rule-app]'), op = e.target.closest('[data-rule-open]'), pk = e.target.closest('[data-rule-peek]');
  if (app) { pref.ruleApp = app.dataset.ruleApp; savePref(); return rulesRender(); }
  if (op) { try { await api(`/api/rules/open?key=${encodeURIComponent(key)}`, { i: Number(op.dataset.ruleOpen), app: ruleApp().id }); } catch (err) { toast(err.message); } return; }
  if (!pk) return;
  const i = Number(pk.dataset.rulePeek);
  if (rulePeeks.has(i)) { rulePeeks.delete(i); return rulesRender(); }
  rulePeeks.set(i, 'wait'); rulesRender();
  try { const r = JSON.parse(await api(`/api/rules/peek?key=${encodeURIComponent(key)}`, { i })); if (rulesKey === key && rulePeeks.has(i)) rulePeeks.set(i, r); }
  catch (err) { if (rulePeeks.has(i)) rulePeeks.set(i, err.message); }
  if (rulesKey === key) rulesRender();
});

// 조직도 꼬리표(늘 켬 — 12-11 켜기 단추 · ⋯ 「읽는 규칙」은 뺐다): 칸 아래 테두리에 — Claude Code 칸은 내 규칙, 폴더 칸은 그 폴더 안 규칙 파일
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
  if (!state) return;
  if (!rmap.data || rmapSig() !== rmap.sig || Date.now() - rmap.at > RMAP_AGE) { if (!rmap.loading) rmapLoad(); if (!rmap.data) return; }
  // 이 브라우저에서 잠긴 채인 세션은 꼬리표에서 뺀다(서버도 잠긴 세션을 빼고 주지만 — 풀림이 끝난 직후 · 데모 자료에서도 겹으로)
  const shut = new Set((state.sessions ?? []).filter((x) => sealed(x)).map((x) => x.key));
  const by = new Map(rmap.data.sessions.filter((x) => !shut.has(x.key)).map((x) => [x.key, x]));
  const nodes = [...document.querySelectorAll('#viewport g.node')];
  const under = (g) => nodes.filter((x) => x.dataset.key && x.dataset.path.startsWith(`${g.dataset.path}.`) && by.has(x.dataset.key)).map((x) => by.get(x.dataset.key));
  for (const g of nodes) {
    const kids = under(g);
    const s = g.dataset.key && state.sessions.find((x) => x.key === g.dataset.key);
    if (s) { if (s.tool === 'claude' && s.status !== 'ended' && !shut.has(s.key)) { const m = by.get(s.key)?.memory; rmapTag(g, m?.changed ? t('Auto memory · changed') : t('Auto memory'), s.key, m?.changed); } } // Claude 세션 칸마다 늘(잠긴 세션 빼고) — 누르면 규칙 창
    else if (g.dataset.dir && kids.length) {
      const own = new Map(kids.flatMap((x) => x.own.map((f) => [f.path, f.tokens]))), up = new Set(kids.flatMap((x) => x.up));
      const parts = [own.size ? `CLAUDE.md ~${tok([...own.values()].reduce((a, b) => a + b, 0))}` : '', up.size ? t('up {n}', { n: up.size }) : ''].filter(Boolean);
      if (parts.length) rmapTag(g, parts.join(' · '), kids[0].key);
    } else if (g.dataset.path === '0' && kids.length && rmap.data.user.length) { // 내 규칙(~/.claude)은 맥 칸에 — 방(폴더)마다 같은 파일이라(도구 칸은 12-17 에 뺌)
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
// 조직도를 다시 그리면(03-graph.js setHtml — 같은 글이면 그대로) 꼬리표를 다시 붙인다. 꼬리표는 칸 안이라 이 감시(바로 아래 자식만)에 안 걸리고,
// 점선(.rl-line)은 바로 아래에 넣으니 그것만 바뀐 때는 넘긴다(아니면 지우고 다시 그리기가 끝없이 돈다)
const rmapOwn = (n) => n.classList?.contains('rl-line');
if (typeof MutationObserver === 'function') new MutationObserver((ms) => { if (ms.some((m) => [...m.addedNodes, ...m.removedNodes].some((n) => !rmapOwn(n)))) rmapDecorate(); }).observe($('#viewport'), { childList: true });
const rmapOpen = (e) => { const tg = e.target.closest?.('[data-rules-open]'); if (!tg) return; e.stopPropagation(); e.preventDefault(); openRules(tg.dataset.rulesOpen, tg); };
document.addEventListener('click', rmapOpen, true); // 잡기 단계 — 칸 누르기(세션 고르기 · 접기)로 가지 않게
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') rmapOpen(e); }, true);
const rmapHover = (dir) => { if (rmap.hover === dir) return; rmap.hover = dir; document.querySelectorAll('#viewport .rl-line').forEach((x) => x.remove()); if (dir) rmapLines(dir); };
for (const ev of ['mouseover', 'focusin']) $('#viewport').addEventListener(ev, (e) => rmapHover(e.target.closest?.('g.node[data-dir]')?.dataset.dir ?? null));
$('#viewport').addEventListener('mouseleave', () => rmapHover(null));
rmapDecorate();
