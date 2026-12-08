// 「내 문장」 화면(public/js/25-phrases.js, 브라우저 없이 node:vm): 틀 → 고칠 글 · 줄 차례(저장한 틀 먼저) · 「넣기」는 입력 칸에만(보내지 않음) ·
// 첫 {빈칸} 골라 두기 · Esc 는 판만 닫고 승인 거절 · 패널 닫기로 가지 않음 · 줄에서 Enter 는 넣기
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

const DATA = {
  saved: [{ id: 's1', kind: 'dev', text: '{파일} 고치고 테스트 돌려 줘', keys: [] }],
  groups: [
    { id: 'g1', kind: 'dev', count: 14, reask: 1, text: 'a.js 테스트 돌리고 원인만 알려 줘', template: [{ blank: 'file' }, { text: '테스트 돌리고 원인만 알려 줘' }], keys: ['claude:a'] },
    { id: 'g2', kind: 'cmd', count: 11, reask: 0, text: '/compact', template: null, keys: [] },
  ],
  examples: [],
};
ctx.__data = DATA;

test('틀 → 고칠 글(빈칸은 {이름}, 사전의 한국어) · 줄 차례는 저장한 틀 먼저, 탭(종류)별', () => {
  run('phr.data = __data;');
  const rows = JSON.parse(run('JSON.stringify(phrRows("dev").map((r) => r.text))'));
  assert.deepEqual(rows, ['{파일} 고치고 테스트 돌려 줘', '{파일} 테스트 돌리고 원인만 알려 줘']);
  assert.deepEqual(JSON.parse(run('JSON.stringify(phrRows("cmd").map((r) => r.text))')), ['/compact']);
  assert.match(run('phrHtml("{파일} 고쳐")'), /<span class="blank">파일<\/span> 고쳐/);
  assert.equal(run('phrHtml("<b>{x}</b>")'), '&lt;b&gt;<span class="blank">x</span>&lt;/b&gt;', '글은 이스케이프한 뒤 빈칸만 칩으로');
});

test('넣기: 입력 칸에 넣고 첫 {빈칸}을 골라 둔다 — 보내지 않고(명령 경로 안 부름) 판은 닫힌다', () => {
  calls.length = 0;
  let inputs = 0;
  el('#msg').addEventListener('input', () => inputs++);
  el('#phr-pop').hidden = false;
  run('phrInsert("{파일} 테스트 돌리고 원인만 알려 줘")');
  assert.equal(el('#msg').value, '{파일} 테스트 돌리고 원인만 알려 줘');
  assert.deepEqual(el('#msg').sel0, [0, 4]);
  assert.ok(el('#msg').focused >= 1);
  assert.equal(inputs, 1, 'input 이벤트로 임시 저장 · 보내기 단추 상태만 따라온다');
  assert.equal(el('#phr-pop').hidden, true);
  assert.deepEqual(calls.filter((p) => p.startsWith('/api/cmd')), [], '보내기(/api/cmd/send) 를 부르지 않는다');
});

test('키: Esc 는 판만 닫고 퍼지지 않음(승인 거절 · 패널 닫기 아님) · 줄에서 Enter 는 넣기', () => {
  const pop = el('#phr-pop');
  run('phr.data = __data; phr.tab = "dev";');
  pop.hidden = false;
  let stopped = 0;
  const key = (k, target = pop) => pop.on.keydown.forEach((f) => f({ key: k, target, stopPropagation() { stopped++; }, preventDefault() {} }));
  key('Escape');
  assert.deepEqual([pop.hidden, stopped], [true, 1]);
  // 줄 둘이 있고 둘째 줄에 초점 → Enter 는 그 줄을 넣기
  const r0 = { dataset: { i: '0' }, focus() {} }, r1 = { dataset: { i: '1' }, focus() {} };
  pop.hidden = false;
  pop.querySelectorAll = () => [r0, r1];
  ctx.document.activeElement = r1;
  el('#msg').value = '';
  key('Enter', r1);
  assert.equal(el('#msg').value, '{파일} 테스트 돌리고 원인만 알려 줘');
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
