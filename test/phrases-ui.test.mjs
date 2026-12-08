// 「내 문장」 화면(public/js/25-phrases.js, 브라우저 없이 node:vm): 프로젝트 탭 차례 · 줄 차례(저장한 틀 먼저) · 입력 칸 위 「자주」 줄 · 「넣기」는 입력 칸에만(보내지 않음) ·
// 첫 {빈칸} 골라 두기 · Esc 는 퍼지지 않음 · 줄에서 Enter 는 넣기 · 실시간 점검 칩
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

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
const DATA = {
  saved: [
    { id: 's1', kind: 'dev', root: '~/w/a', text: '{파일} 고치고 테스트 돌려 줘', keys: [] },
    { id: 's2', kind: 'dev', root: null, text: '프로젝트를 모르는 예전 틀', keys: [] },
    { id: 's3', kind: 'cmd', text: '/model opus', keys: [] },
  ],
  projects: [
    { root: '~/w/b', groups: [g('gb', 3, '다른 프로젝트 요청 정리해 줘')], wellFormed: [{ kind: 'dev', text: '잘 갖춘 요청', key: 'claude:b' }] },
    { root: '~/w/a', groups: [g('g1', 14, 'a.js 테스트 돌리고 원인만 알려 줘', [{ blank: 'file' }, { text: '테스트 돌리고 원인만 알려 줘' }]), g('g2', 5, '둘째'), g('g3', 4, '셋째')], wellFormed: [] },
    { root: '~', groups: [g('gh', 4, '내일 일정 정리해 줘')], wellFormed: [] },
    { root: '~/w/empty', groups: [], wellFormed: [] },
  ],
  commands: [{ id: 'c1', kind: 'cmd', count: 11, reask: 0, text: '/compact', template: null, keys: [] }],
  examples: [],
};
ctx.__data = DATA;
run(`state = { home: '/Users/me', sessions: [{ key: 'claude:a', cwd: '/Users/me/w/a/src' }] }; selected = 'claude:a'; setTab = (t) => { globalThis.__tab = t; drawerTab = t; };`);

test('프로젝트 탭: 이 세션 프로젝트(폴더를 품은 가장 깊은 것) → 다른 프로젝트 → 홈 → 명령 · 보일 게 없는 프로젝트는 빼고 · 많으면 다섯 + 나머지', () => {
  run('phr.data = __data;');
  assert.equal(run('phrCurrent()'), '~/w/a');
  assert.deepEqual(JSON.parse(run('JSON.stringify(phrTabs())')), { shown: ['~/w/a', '~/w/b', '~', 'cmd'], rest: [] });
  run("phr.data = { ...__data, projects: [...Array.from({ length: 7 }, (_, i) => ({ root: '~/p' + i, groups: [{ id: 'x' + i, kind: 'dev', count: 2, reask: 0, text: 't', keys: [] }], wellFormed: [] })), ...__data.projects] };");
  const t = JSON.parse(run('JSON.stringify(phrTabs())'));
  assert.deepEqual([t.shown.length, t.shown[0], t.shown.at(-1), t.rest.length], [6, '~/w/a', 'cmd', 5], '지금 프로젝트 + 넷 + 명령, 나머지 다섯은 고르기로');
  run('state.sessions[0].cwd = "/Users/me/elsewhere"; phr.data = __data;');
  assert.equal(run('phrCurrent()'), null, '어느 프로젝트에도 없는 폴더');
  run('state.sessions[0].cwd = "/Users/me"');
  assert.equal(run('phrCurrent()'), '~', '홈은 홈 폴더 자체일 때만');
  run('state.sessions[0].cwd = "/Users/me/w/a/src"');
});

test('줄: 저장한 틀(이 프로젝트 · 프로젝트 모름) → 잘 갖춘 → 자주(틀 → 고칠 글, 빈칸은 사전의 한국어) · 명령 탭은 저장한 명령 · 자주 쓴 명령', () => {
  run('phr.data = __data;');
  assert.deepEqual(JSON.parse(run('JSON.stringify(phrRows("~/w/a").map((r) => r.text))')), ['{파일} 고치고 테스트 돌려 줘', '프로젝트를 모르는 예전 틀', '{파일} 테스트 돌리고 원인만 알려 줘', '둘째', '셋째']);
  assert.deepEqual(JSON.parse(run('JSON.stringify(phrRows("~/w/b").map((r) => r.text))')), ['프로젝트를 모르는 예전 틀', '잘 갖춘 요청', '다른 프로젝트 요청 정리해 줘']);
  assert.deepEqual(JSON.parse(run('JSON.stringify(phrRows("cmd").map((r) => r.text))')), ['/model opus', '/compact']);
  assert.match(run('phrHtml("{파일} 고쳐")'), /<span class="blank">파일<\/span> 고쳐/);
  assert.equal(run('phrHtml("<b>{x}</b>")'), '&lt;b&gt;<span class="blank">x</span>&lt;/b&gt;', '글은 이스케이프한 뒤 빈칸만 칩으로');
});

test('입력 칸 위 「자주」 줄: 이 프로젝트에 저장한 틀 → 자주 쓴 묶음 셋까지(프로젝트 모름 · 잘 갖춘 것은 빼고) · 없으면 숨김 · 누르면 넣기만(보내지 않음) · 「모두」 는 내 문장 탭', () => {
  calls.length = 0;
  run('phr.data = __data; phrStripRender();');
  const strip = el('#phr-strip');
  assert.equal(strip.hidden, false);
  assert.deepEqual([...strip.innerHTML.matchAll(/data-strip="(\d)" title="([^"]+)"/g)].map((m) => m[2]), ['{파일} 고치고 테스트 돌려 줘', '{파일} 테스트 돌리고 원인만 알려 줘', '둘째']);
  const click = (v) => strip.on.click.forEach((f) => f({ target: { closest: () => ({ dataset: { strip: v } }) } }));
  el('#msg').value = '';
  click('1');
  assert.equal(el('#msg').value, '{파일} 테스트 돌리고 원인만 알려 줘');
  assert.deepEqual(el('#msg').sel0, [0, 4], '첫 {빈칸}을 골라 둔다');
  assert.deepEqual(calls.filter((p) => p.startsWith('/api/cmd')), [], '보내기(/api/cmd/send) 를 부르지 않는다');
  click('all');
  assert.equal(ctx.__tab, 'phr');
  run('state.sessions[0].cwd = "/Users/me/elsewhere"; phrStripRender();');
  assert.deepEqual([strip.hidden, strip.innerHTML], [true, ''], '이 프로젝트 몫이 없으면 줄을 그리지 않는다');
  run('state.sessions[0].cwd = "/Users/me/w/a/src"');
});

test('탭 안 키: Esc 는 퍼지지 않고 입력 칸으로(고치는 중이면 취소) · 줄에서 Enter 는 넣기 · 프로젝트 탭 ← → ', () => {
  const view = el('#phr-view');
  run('phr.data = __data; phr.proj = "~/w/a"; phr.edit = null;');
  view.hidden = false;
  let stopped = 0;
  const key = (k, target = view) => view.on.keydown.forEach((f) => f({ key: k, target, stopPropagation() { stopped++; }, preventDefault() {} }));
  const focused = el('#msg').focused;
  key('Escape');
  assert.deepEqual([stopped, el('#msg').focused], [1, focused + 1]);
  run('phr.edit = { i: 0, text: "x" }');
  key('Escape');
  assert.equal(run('phr.edit'), null, '고치는 중이면 취소만');
  // 줄 둘이 있고 둘째 줄에 초점 → Enter 는 그 줄을 넣기
  const r0 = { dataset: { i: '0' }, focus() {} }, r1 = { dataset: { i: '1' }, focus() {} };
  view.querySelectorAll = (q) => (q === '.phr-row' ? [r0, r1] : q.includes('data-proj') ? ['~/w/a', '~/w/b', '~', 'cmd'].map((p) => ({ dataset: { proj: p } })) : []);
  ctx.document.activeElement = r1;
  el('#msg').value = '';
  key('Enter', r1);
  assert.equal(el('#msg').value, '프로젝트를 모르는 예전 틀');
  key('ArrowRight', { closest: () => true });
  assert.equal(run('phr.proj'), '~/w/b');
  key('ArrowLeft', { closest: () => true });
  key('ArrowLeft', { closest: () => true });
  assert.equal(run('phr.proj'), 'cmd', '처음에서 ← 는 끝으로');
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
