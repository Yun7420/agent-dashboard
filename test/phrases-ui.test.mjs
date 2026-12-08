// 「내 문장」 화면(public/js/25-phrases.js, 브라우저 없이 node:vm): 입력 칸 위 「자주」 줄(이 프로젝트 저장 틀 → 자주 쓴 요청) · 세션 key 로 묻기 ·
// 「넣기」는 입력 칸에만(보내지 않음) · 첫 {빈칸} 골라 두기 · 실시간 점검 칩
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub, readFront } from './_helpers/vm.mjs';

const els = {};
const el = (sel) => (els[sel] ??= {
  sel, hidden: true, value: '', innerHTML: '', dataset: {}, style: {}, on: {}, attrs: {}, focused: 0, sel0: null,
  classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
  addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, dispatchEvent(e) { (this.on[e.type] ?? []).forEach((f) => f(e)); }, setAttribute(k, v) { this.attrs[k] = v; },
  querySelector: () => null, querySelectorAll: () => [], contains: () => false, focus() { this.focused++; }, setSelectionRange(a, b) { this.sel0 = [a, b]; },
});
const calls = [];
const { run, ctx } = loadFront(['00-md.js', '01-core.js', '25-phrases.js'], browserStub({ document: { querySelector: el, addEventListener() {}, hidden: true }, Event: class { constructor(type) { this.type = type; } }, setTimeout: () => 0, clearTimeout() {} }));
ctx.__calls = calls;
run('apiFetch = async (p) => { __calls.push(p); return { ok: true, text: async () => JSON.stringify(__data), headers: { get: () => "" } }; }; toast = () => {};'); // api · apiJson 은 이 아래를 거친다

const g = (id, count, text, template = null) => ({ id, kind: 'dev', count, reask: 0, text, template, keys: ['claude:a'] });
// 서버가 고른 세션의 프로젝트 몫만 준다(lib/phrases-api.mjs) — 저장한 틀은 이 프로젝트 것만
const DATA = {
  root: '~/w/a',
  saved: [{ id: 's1', kind: 'dev', root: '~/w/a', text: '{파일} 고치고 테스트 돌려 줘', keys: [] }],
  groups: [g('g1', 14, 'a.js 테스트 돌리고 원인만 알려 줘', [{ blank: 'file' }, { text: '테스트 돌리고 원인만 알려 줘' }]), g('g2', 5, '둘째'), g('g3', 4, '셋째')],
};
ctx.__data = DATA;
run(`state = { home: '/Users/me', sessions: [{ key: 'claude:a', cwd: '/Users/me/w/a/src' }, { key: 'claude:b', cwd: '/Users/me/w/b' }] }; selected = 'claude:a';`);

test('「자주」 줄: 이 프로젝트에 저장한 틀 → 자주 쓴 요청(틀 → 넣을 글, 빈칸은 사전의 한국어) 셋까지 · 없으면 숨김 · 누르면 넣기만(보내지 않음) · 「모두 ›」 없음', () => {
  calls.length = 0;
  run('phr.data = __data; phrStripRender();');
  const strip = el('#phr-strip');
  assert.equal(strip.hidden, false);
  assert.deepEqual([...strip.innerHTML.matchAll(/data-strip="(\d)" title="([^"]+)"/g)].map((m) => m[2]), ['{파일} 고치고 테스트 돌려 줘', '{파일} 테스트 돌리고 원인만 알려 줘', '둘째']);
  assert.doesNotMatch(strip.innerHTML, /data-strip="all"/, '「모두 ›」 없음(목록 칸을 뺐다)');
  assert.match(run('phrHtml("{파일} 고쳐")'), /<span class="blank">파일<\/span> 고쳐/);
  assert.equal(run('phrHtml("<b>{x}</b>")'), '&lt;b&gt;<span class="blank">x</span>&lt;/b&gt;', '글은 이스케이프한 뒤 빈칸만 칩으로');
  el('#msg').value = '';
  strip.on.click.forEach((f) => f({ target: { closest: () => ({ dataset: { strip: '1' } }) } }));
  assert.equal(el('#msg').value, '{파일} 테스트 돌리고 원인만 알려 줘');
  assert.deepEqual(el('#msg').sel0, [0, 4], '첫 {빈칸}을 골라 둔다');
  assert.deepEqual(calls.filter((p) => p.startsWith('/api/cmd')), [], '보내기(/api/cmd/send) 를 부르지 않는다');
  run('phr.data = { root: "~/w/z", saved: [], groups: [] }; phrStripRender();');
  assert.deepEqual([strip.hidden, strip.innerHTML], [true, ''], '이 프로젝트 몫이 없으면 줄을 그리지 않는다');
  assert.doesNotMatch(readFront('25-phrases.js'), /phrView|phr-view|phrAll|wellFormed|data-proj/, '「내 문장」 목록 · 탭 코드가 남아 있지 않다');
});

test('묻기: 고른 세션 key 로 · 묻는 중에 세션이 바뀌면 끝난 뒤 그 세션으로 한 번 더 · 세션을 바꾸면(setTab now → tabchange) 다시 묻는다', async () => {
  calls.length = 0;
  run('phr.data = null; phr.key = null; selected = "claude:a";');
  const p = run('phrLoad()');
  run('selected = "claude:b"');
  await p; await new Promise((r) => setImmediate(r)); await run('phr.loading');
  assert.deepEqual(calls.filter((x) => x.startsWith('/api/phrases?')), ['/api/phrases?key=claude%3Aa', '/api/phrases?key=claude%3Ab']);
  assert.equal(run('phr.key'), 'claude:b');
  calls.length = 0;
  run('selected = "claude:a"; drawerTab = "now";');
  el('.tabs').on.tabchange.forEach((f) => f());
  await run('phr.loading');
  assert.deepEqual(calls, ['/api/phrases?key=claude%3Aa']);
});

test('실시간 점검: 같은 글이면 다시 묻지 않고 · 4자 미만이면 묻지 않고 ○ 다섯(숨기지 않음) · 묻는 중엔 하나만 · 글이 바뀌어도 답이 올 때까지 앞 결과 그대로(깜빡임)', async () => {
  run('apiFetch = async (p) => { __calls.push(p); return { ok: true, text: async () => JSON.stringify({ have: ["scope"], vague: ["좀"], similar: null }), headers: { get: () => "" } }; };');
  const checks = () => calls.filter((p) => p === '/api/phrases/check').length;
  calls.length = 0;
  el('#msg').value = '버튼 좀 고쳐 줘 — 화면만';
  await run('liveRun()');
  assert.equal(checks(), 1);
  assert.match(el('#phr-live').innerHTML, /class="lc sum ok"[^>]*>✓ 1\/5[\s\S]*class="lc ok"[^>]*>✓ 범위[\s\S]*흐린 말 1/);

  await run('liveRun()');
  assert.equal(checks(), 1, '같은 글이면 다시 묻지 않는다');
  // 깜빡임(실사용 12-08): 치는 사이 글이 바뀌어도(아직 안 물음) 앞 결과를 그대로 둔다 — 예전엔 「지금 글 = 물어본 글」 이 아니면 숨겼다
  el('#msg').value = '버튼 좀 고쳐 줘 — 화면만 그리고';
  run('liveRender()');
  assert.match(el('#phr-live').innerHTML, /✓ 범위/);
  el('#msg').value = '짧';
  await run('liveRun()');
  assert.equal(checks(), 1);
  assert.match(el('#phr-live').innerHTML, /○ 0\/5/);
  assert.doesNotMatch(el('#phr-live').innerHTML, /class="lc ok"|✓ 범위/, '짧으면 ○ 다섯 — 칩은 그대로 자리에');
  // 묻는 중에 또 부르면 기다렸다가 끝난 뒤 한 번만 더
  let release;
  run('apiFetch = async (p) => { __calls.push(p); await new Promise((r) => (globalThis.__rel = r)); return { ok: true, text: async () => JSON.stringify({ have: [], vague: [], similar: null }), headers: { get: () => "" } }; };');
  el('#msg').value = '첫 번째 긴 요청 글';
  const p1 = run('liveRun()');
  el('#msg').value = '두 번째 긴 요청 글';
  await run('liveRun()');
  assert.equal(checks(), 2, '묻는 중엔 새로 보내지 않음');
  release = ctx.__rel; release();
  await new Promise((r) => setImmediate(r));
  ctx.__rel?.();
  await p1;
  assert.equal(checks(), 3, '끝난 뒤 바뀐 글로 한 번 더');
});
