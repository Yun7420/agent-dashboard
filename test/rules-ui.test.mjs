// 「읽는 규칙」 화면(public/js/26-rules.js, 브라우저 없이 node:vm): 파일마다 한 줄(이름 · 줄인 폴더 · 종류 · 토큰 · 고친 날 — 경고색은 고친 날에만) ·
// 같이 읽는 세션 · 줄마다 앱 단추 없음 · 에디터 고르기는 위 한 곳(기억) · 줄 누르기 = 앞부분 펼치기(번호만 보냄) · ↗ = 고른 에디터 ·
// 조직도 「기억」 알약: 바뀌었으면 색만, 잠긴 세션은 색 없음 · 누르면 비밀번호부터(그 전에는 서버에 묻지 않음)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const els = {};
const el = (sel) => (els[sel] ??= { sel, hidden: false, innerHTML: '', textContent: '', dataset: {}, style: {}, on: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, setAttribute() {}, querySelectorAll: () => [] });
const sent = [];
let nodes = [];
const svgEl = () => { const kids = {}; return { attrs: {}, dataset: {}, setAttribute(k, v) { this.attrs[k] = v; }, set innerHTML(h) { this.html = h; kids.text = { getComputedTextLength: () => 30 }; kids.rect = svgEl(); }, get innerHTML() { return this.html; }, querySelector: (q) => kids[q] }; };
const g = browserStub({
  document: { querySelector: el, querySelectorAll: (q) => (q === '#viewport g.node' ? nodes : []), addEventListener() {}, createElementNS: () => svgEl(), hidden: true },
  setTimeout: () => 0, clearTimeout() {},
  fetch: async (url, o) => { sent.push([url, o?.body ? JSON.parse(o.body) : null]); const body = url.startsWith('/api/rules/peek') ? { lines: ['# 규칙', '<b>꺾쇠</b>', 'API_TOKEN=••••'], more: true } : url.startsWith('/api/rules/map') ? { user: [], sessions: [{ key: 'claude:a', own: [], memory: { tokens: 9, changed: true } }, { key: 'claude:b', own: [], memory: { tokens: 9, changed: false } }, { key: 'claude:locked', own: [], memory: { tokens: 9, changed: true } }] } : { ok: true }; return { status: 200, ok: true, text: async () => JSON.stringify(body), json: async () => body }; },
});
const { run } = loadFront(['00-md.js', '01-core.js', '02-map-cards.js', '26-rules.js'], { ...g, window: { addEventListener() {} }, openModal() {} });
const flush = () => new Promise((r) => setImmediate(r));
const ITEMS = [
  { i: 0, path: '~/.claude/CLAUDE.md', kind: 'user', when: 'start', tokens: 90, ageDays: 84, missing: false, changed: false },
  { i: 1, path: '~/work/project2/CLAUDE.md', kind: 'project', when: 'start', tokens: 4200, ageDays: 0, missing: false, changed: true },
  { i: 2, path: '~/.claude/projects/-Users-me-work-project2/memory/MEMORY.md', kind: 'memory', when: 'start', tokens: 520, ageDays: 1, missing: false, changed: false },
  { i: 3, path: '~/work/project2/src/ui/CLAUDE.md', kind: 'nested', when: 'opened', tokens: 900, ageDays: 3, missing: true, changed: false },
];
run(`state = { home: '/Users/me', sessions: [{ key: 'claude:a', title: 'A', tool: 'claude', status: 'idle', cwd: '/Users/me/work/project2' }] }; envData = { editors: [{ id: 'vscode', label: 'VS Code' }, { id: 'cursor', label: 'Cursor' }] };`);
const body = () => el('#rules-body').innerHTML;
const click = async (target) => { for (const f of el('#rules-body').on.click) await f({ target: { closest: (q) => target[q] ?? null } }); await flush(); };

test('한 줄: 이름 · 줄인 폴더 · 종류 · 토큰 · 고친 날(경고색은 고친 날 span 에만) · 같이 읽는 세션 · 줄마다 앱 단추 없음 · 없어진 파일은 펼치기 · 열기 없음', () => {
  run(`rulesRender({ source: 'record', items: ${JSON.stringify(ITEMS)} }, state.sessions[0])`);
  const rows = body().split('<div class="rl-row').slice(1);
  assert.equal(rows.length, 4);
  assert.match(rows[0], /<b>CLAUDE\.md<\/b><span class="rl-dir">~\/\.claude<\/span><span class="rl-k">나<\/span><span class="grow"><\/span><span class="rl-m"><span class="rl-tok">90 토큰 · <\/span><span class="old">84일 전 고침<\/span><\/span>/);
  assert.match(rows[1], /<span class="chg">오늘 고침<\/span>/);
  assert.match(rows[2], /<span class="rl-dir">~\/…\/-Users-me-work-project2\/memory<\/span>/, '긴 폴더는 앞을 …');
  assert.doesNotMatch(rows[3], /data-rule-peek|data-rule-open/, '없어진 파일');
  assert.doesNotMatch(body(), /같이 읽음|이 세션만|>VS Code<\/button><button[^>]*>Cursor<\/button><button/);
  assert.equal((body().match(/data-rule-open=/g) ?? []).length, 3, '↗ 는 줄마다 하나');
  assert.match(body(), /<div class="rl-ed">에디터로 열기 <span class="seg" role="group"><button type="button" data-rule-app="vscode" aria-pressed="true" class="tab on">VS Code<\/button><button type="button" data-rule-app="cursor" aria-pressed="false" class="tab">Cursor<\/button><\/span><\/div>/);
});

test('줄 누르기 = 앞부분 펼치기(경로 없이 번호만) · 글은 이스케이프 · 다시 누르면 접기 · ↗ 는 위에서 고른 에디터(기억)', async () => {
  run("rulesKey = 'claude:a'");
  await click({ '[data-rule-peek]': { dataset: { rulePeek: '1' } } });
  assert.deepEqual(sent.at(-1), ['/api/rules/peek?key=claude%3Aa', { i: 1 }]);
  assert.match(body(), /<div class="rl-row open">[\s\S]*aria-expanded="true"[\s\S]*<pre># 규칙\n&lt;b&gt;꺾쇠&lt;\/b&gt;\nAPI_TOKEN=••••<\/pre><small>앞 40줄 · 비밀 꼴은 가림 · 고치기는 에디터에서<\/small>/);
  await click({ '[data-rule-peek]': { dataset: { rulePeek: '1' } } });
  assert.doesNotMatch(body(), /<pre>/);
  await click({ '[data-rule-app]': { dataset: { ruleApp: 'cursor' } } });
  assert.equal(run('pref.ruleApp'), 'cursor');
  await click({ '[data-rule-open]': { dataset: { ruleOpen: '0' } } });
  assert.deepEqual(sent.at(-1), ['/api/rules/open?key=claude%3Aa', { i: 0, app: 'cursor' }]);
});

test('조직도 「기억」 알약: 읽은 뒤 바뀌었으면 색과 설명만 · 잠긴 세션은 자료가 와도 색 없음', async () => {
  const node = (key) => { const title = {}, on = new Set(), pill = { on, title, classList: { toggle: (c, v) => (v ? on.add(c) : on.delete(c)) }, setAttribute(k, v) { this[k] = v; }, querySelector: () => title }; return { dataset: { key, path: '0.1' }, pill, querySelector: (q) => (q === '.rb.mem' ? pill : null) }; };
  nodes = ['claude:a', 'claude:b', 'claude:locked'].map(node);
  run(`state.sessions = [{ key: 'claude:a', tool: 'claude', status: 'idle' }, { key: 'claude:b', tool: 'claude', status: 'working' }, { key: 'claude:locked', tool: 'claude', status: 'idle', locked: true }]`);
  run('rmap.data = null; rmapDecorate()'); await flush(); await flush();
  assert.deepEqual(nodes.map((n) => [n.pill.on.has('chg'), n.pill.title.textContent, n.pill['aria-label']]), [[true, '기억 · 바뀜', '기억 · 바뀜'], [false, '기억', '기억'], [false, '기억', '기억']]);
});

test('잠긴 세션의 「기억」: 비밀번호 창부터(/api/rules 를 부르지 않음), 풀리면 그 세션의 「기억」 창', async () => {
  run(`state.sessions = [{ key: 'claude:locked', title: 'L', tool: 'claude', status: 'idle', locked: true }]; asked = []; openModal = () => {}; askUnlock = (s, next) => asked.push([s.key, next]);`);
  const n = sent.length;
  await run("openRules('claude:locked')");
  assert.equal(run('asked.length === 1 && asked[0][0] === "claude:locked" && asked[0][1] === openRules'), true);
  assert.equal(sent.length, n);
  run('state.sessions[0].unlockedView = true; asked[0][1]("claude:locked")'); await flush();
  assert.equal(run('asked.length'), 1);
  assert.equal(sent.at(-1)[0], '/api/rules?key=claude%3Alocked');
});

// 다시 잠김: 잠금 화면(23-lock.js)과 함께 불러 실제 길로 — renderLock 이 창 닫기를 알리고 26-rules.js 가 비우고 비밀번호를 묻는다
function relockBed() {
  const dom = {}, wait = [], heard = {};
  const q = (sel) => (dom[sel] ??= { sel, hidden: false, open: false, innerHTML: '', textContent: '', value: '', dataset: {}, style: {}, on: {}, focus() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, setAttribute() {}, querySelectorAll: () => [], close() { this.open = false; queueMicrotask(() => (this.on.close ?? []).forEach((fn) => fn())); } }); // 닫힘 소식은 브라우저처럼 늦게
  const bed = loadFront(['00-md.js', '01-core.js', '02-map-cards.js', '23-lock.js', '26-rules.js'], browserStub({
    window: { addEventListener: (n, fn) => { heard[n] = fn; }, dispatchEvent: (e) => heard[e.type]?.(e) }, CustomEvent: function (type, o) { this.type = type; this.detail = o?.detail; },
    document: { querySelector: q, querySelectorAll: () => [], addEventListener() {}, createElementNS: () => svgEl(), hidden: true }, innerWidth: 1600, setTimeout: () => 0, clearTimeout() {}, fetch: () => new Promise(() => {}),
  }));
  bed.ctx.ask = (u) => new Promise((ok, no) => wait.push({ u, ok, no })); // 답은 시험이 늦게 준다
  bed.run(`render = () => {}; tipHide = () => {}; openModal = (d) => { d.open = true; }; api = (u) => ask(u); envData = null;
    const full = (key) => ({ key, title: key, tool: 'claude', status: 'idle', locked: true, unlockedView: true });
    state = { home: '/Users/me', sessions: [full('claude:a'), full('claude:b')] };
    globalThis.free = (key) => { lockOpen.until.set(key, Date.now() + 60000); lockOpen.full.set(key, full(key)); lockOverlay(state); }; free('claude:a'); free('claude:b');`);
  const answer = async (part, how) => { const at = wait.findIndex((x) => x.u.startsWith(part)); assert.ok(at >= 0, part); how(wait.splice(at, 1)[0]); await flush(); };
  const press = (i) => { for (const f of q('#rules-body').on.click) f({ target: { closest: (x) => (x === '[data-rule-peek]' ? { dataset: { rulePeek: String(i) } } : null) } }); };
  const seen = () => [q('#rules-dlg').open, q('#unlock-dlg').open, q('#rules-sub').textContent + q('#rules-body').innerHTML];
  return { run: bed.run, q, answer, press, seen, wait };
}
const LIST = JSON.stringify({ source: 'record', items: ITEMS }), SHUT = [false, true, ''];

test('「기억」 창을 연 세션이 다시 잠기면: 닫고 · 내용을 비우고 · 비밀번호 창 → 풀면 다시 「기억」 창 / 다른 세션이 잠기면 그대로 / 그냥 닫은 뒤 잠기면 묻지 않음', async () => {
  const { run: r, q, answer, press, seen } = relockBed();
  r("openRules('claude:a')"); await answer('/api/rules?', (x) => x.ok(LIST));
  press(1); await answer('/api/rules/peek', (x) => x.ok(JSON.stringify({ lines: ['비밀 아닌 글'], more: false })));
  assert.match(q('#rules-body').innerHTML, /비밀 아닌 글/);
  r("lockGone('claude:b'); renderLock()");
  assert.deepEqual([seen()[0], seen()[1], /비밀 아닌 글/.test(seen()[2])], [true, false, true], '다른 세션이 잠김');
  r("lockGone('claude:a'); renderLock()");
  assert.deepEqual(seen(), SHUT);
  await flush(); assert.equal(r('pwKey'), 'claude:a'); assert.equal(r('rulesData === null && rulePeeks.size === 0'), true);
  r("free('claude:a'); renderLock()");
  assert.deepEqual([seen()[0], seen()[1]], [true, false], '풀림 → 「기억」 창');
  q('#rules-dlg').close(); await flush();
  assert.equal(seen()[2], '', '그냥 닫아도 비움');
  r("lockGone('claude:a'); renderLock()");
  assert.deepEqual(seen(), [false, false, '']);
});

test('늦은 응답은 무시: 목록 · 앞 40줄(성공 · 실패)을 받는 사이 잠기면 다시 그리지 않음 — 잠김을 알기 전 1초 안에 와도', async () => {
  for (const how of [(x) => x.ok(LIST), (x) => x.no(new Error('늦은 실패'))]) for (const tick of [true, false]) {
    const { run: r, answer, seen } = relockBed();
    r("openRules('claude:a')"); r(`lockGone('claude:a'); ${tick ? 'renderLock()' : ''}`);
    await answer('/api/rules?', how);
    assert.doesNotMatch(seen()[2], /CLAUDE\.md|늦은 실패/); r('renderLock()'); assert.deepEqual(seen(), SHUT);
  }
  for (const how of [(x) => x.ok(JSON.stringify({ lines: ['늦은 글'], more: false })), (x) => x.no(new Error('늦은 글'))]) for (const tick of [true, false]) {
    const { run: r, answer, press, seen } = relockBed();
    r("openRules('claude:a')"); await answer('/api/rules?', (x) => x.ok(LIST));
    press(1); r(`lockGone('claude:a'); ${tick ? 'renderLock()' : ''}`);
    await answer('/api/rules/peek', how);
    assert.doesNotMatch(seen()[2], /늦은 글/); r('renderLock()'); assert.deepEqual(seen(), SHUT);
  }
});

test('다른 탭에서 잠금: 「기억」 창만 열려 있어도 그 세션의 상태를 물어, 서버가 거절하면 닫고 비밀번호 창', async () => {
  const { run: r, answer, seen, wait } = relockBed();
  r("openRules('claude:a')"); await answer('/api/rules?', (x) => x.ok(LIST));
  r('pullUnlocked()');
  assert.equal(wait.at(-1).u, '/api/lock/session?key=claude%3Aa');
  await answer('/api/lock/session', (x) => x.no(new Error('locked')));
  assert.deepEqual(seen(), SHUT);
});
