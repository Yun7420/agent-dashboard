// 「읽는 규칙」 화면(public/js/26-rules.js, 브라우저 없이 node:vm): 파일마다 한 줄(이름 · 줄인 폴더 · 종류 · 토큰 · 고친 날 — 경고색은 고친 날에만) ·
// 같이 읽는 세션 · 줄마다 앱 단추 없음 · 에디터 고르기는 위 한 곳(기억) · 줄 누르기 = 앞부분 펼치기(번호만 보냄) · ↗ = 고른 에디터 ·
// 조직도: Claude 세션 칸마다 「기억」 꼬리표(잠긴 · 끝난 세션 · 다른 도구 빼고), 켜기 단추 · ⋯ 「읽는 규칙」 없음
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const els = {};
const el = (sel) => (els[sel] ??= { sel, hidden: false, innerHTML: '', textContent: '', dataset: {}, style: {}, on: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, setAttribute() {}, querySelectorAll: () => [] });
const sent = [];
let nodes = [];
const svgEl = () => { const kids = {}; return { attrs: {}, dataset: {}, setAttribute(k, v) { this.attrs[k] = v; }, set innerHTML(h) { this.html = h; kids.text = { getComputedTextLength: () => 30 }; kids.rect = svgEl(); }, get innerHTML() { return this.html; }, querySelector: (q) => kids[q] }; };
const g = browserStub({
  document: { querySelector: el, querySelectorAll: (q) => (q === '#viewport g.node' ? nodes : []), addEventListener() {}, createElementNS: () => svgEl(), hidden: true },
  setTimeout: () => 0, clearTimeout() {},
  fetch: async (url, o) => { sent.push([url, o?.body ? JSON.parse(o.body) : null]); const body = url.startsWith('/api/rules/peek') ? { lines: ['# 규칙', '<b>꺾쇠</b>', 'API_TOKEN=••••'], more: true } : url.startsWith('/api/rules/map') ? { user: [], sessions: [{ key: 'claude:a', own: [], up: [], memory: { tokens: 9, changed: true } }] } : { ok: true }; return { status: 200, ok: true, text: async () => JSON.stringify(body), json: async () => body }; },
});
const { run } = loadFront(['00-md.js', '01-core.js', '26-rules.js'], { ...g, fit: (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s), openModal() {} });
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

test('조직도: Claude 세션 칸마다 「기억」 꼬리표(바뀜이면 경고) · 잠긴 · 끝난 세션 · 다른 도구는 없음 · 켜기 단추 · ⋯ 「읽는 규칙」 없음', async () => {
  const node = (key) => { const kids = []; return { dataset: { key, path: '0.1' }, querySelector: () => ({ getAttribute: (k) => (k === 'width' ? 170 : 54) }), querySelectorAll: () => [], append(x) { kids.push(x); }, kids }; };
  nodes = ['claude:a', 'claude:b', 'claude:locked', 'claude:ended', 'codex:c'].map(node);
  run(`state.sessions = [{ key: 'claude:a', tool: 'claude', status: 'idle' }, { key: 'claude:b', tool: 'claude', status: 'working' }, { key: 'claude:locked', tool: 'claude', status: 'idle', locked: true }, { key: 'claude:ended', tool: 'claude', status: 'ended' }, { key: 'codex:c', tool: 'codex', status: 'idle' }]`);
  run('rmap.data = null; rmapDecorate()'); await flush(); await flush();
  const tags = nodes.map((n) => n.kids.map((k) => k.html.match(/<title>([^<]*)/)[1]));
  assert.deepEqual(tags, [['기억 · 바뀜'], ['기억'], [], [], []]);
  assert.equal(nodes[0].kids[0].dataset.rulesOpen, 'claude:a');
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="rules-toggle"|id="rules-btn"/);
});
