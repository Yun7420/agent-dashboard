// 「내 문장」 패널 안 오른쪽 목록(public/js/27-phrases-side.js, 브라우저 없이 node:vm): 기본 접힘 · 펴면 기억 · 패널이 좁으면 저절로 접히고 넓히면 기억대로 ·
// 좁은 화면은 목록 없음(탭) · 펴면 입력 칸 위 「자주」 줄 숨김 · 프로젝트 고르기 차례 · 누르면 넣기만(보내지 않음) · Esc 는 입력 칸으로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const els = {};
let drawerW = 620;
const el = (sel) => (els[sel] ??= {
  sel, hidden: sel === '#phr-side', value: '', innerHTML: '', dataset: {}, style: {}, on: {}, attrs: {}, focused: 0, offsetHeight: 40,
  classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
  addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, dispatchEvent(e) { (this.on[e.type] ?? []).forEach((f) => f(e)); }, setAttribute(k, v) { this.attrs[k] = v; },
  getBoundingClientRect: () => ({ width: sel === '#drawer' ? drawerW : 0 }), querySelector: () => null, querySelectorAll: () => [], focus() { this.focused++; }, setSelectionRange() {},
});
const calls = [];
const g = browserStub({ document: { querySelector: el, addEventListener() {}, hidden: true }, Event: class { constructor(type) { this.type = type; } }, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1368, window: { addEventListener() {} } });
const { run, ctx } = loadFront(['00-md.js', '01-core.js', '25-phrases.js', '27-phrases-side.js'], g);
ctx.__calls = calls;
run('apiFetch = async (p) => { __calls.push(p); return { ok: true, text: async () => "{}", headers: { get: () => "" } }; }; toast = () => {}; setTab = (t) => { drawerTab = t; };');
ctx.__data = {
  saved: [{ id: 's1', kind: 'dev', root: '~/w/a', text: '{파일} 고치고 테스트 돌려 줘', keys: [] }],
  projects: [
    { root: '~/w/b', groups: [{ id: 'gb', kind: 'dev', count: 3, reask: 0, text: '다른 요청', keys: [] }], wellFormed: [] },
    { root: '~/w/a', groups: [{ id: 'g1', kind: 'dev', count: 4, reask: 0, text: '자주 쓴 요청 정리해 줘', keys: ['claude:a'] }], wellFormed: [] },
  ],
  commands: [], examples: [],
};
run(`state = { home: '/Users/me', sessions: [{ key: 'claude:a', cwd: '/Users/me/w/a' }] }; selected = 'claude:a'; phr.data = __data;`);
const side = el('#phr-side'), strip = el('#phr-strip');

test('기본 접힘(저장값 없음) — 「자주」 줄은 보임', () => {
  run('sideLayout(); phrRender();');
  assert.deepEqual([side.hidden, run('phr.side'), strip.hidden], [true, false, false]);
});

test('펴면 기억 · 「자주」 줄 숨김 · 프로젝트 고르기는 이 세션 프로젝트 먼저 · 줄 차례(저장한 틀 → 자주)', () => {
  el('#phr-side-btn').on.click.forEach((f) => f());
  assert.equal(run('pref.phrSide'), true);
  assert.deepEqual([side.hidden, el('#drawer').classList.contains('side'), strip.hidden], [false, true, true]);
  assert.deepEqual([...side.innerHTML.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ['~/w/a', '~/w/b', 'cmd']);
  assert.match(side.innerHTML, /<option value="~\/w\/a" selected>a · 이 세션/);
  assert.deepEqual([...side.innerHTML.matchAll(/class="ps-t" data-side="(\d)" title="([^"]+)"/g)].map((m) => m[2]), ['{파일} 고치고 테스트 돌려 줘', '자주 쓴 요청 정리해 줘']);
});

test('패널이 550 아래면 저절로 접히고(기억은 그대로) 넓히면 다시 · 좁은 화면(860 이하)은 목록 없음', () => {
  drawerW = 540; run('sideLayout()');
  assert.deepEqual([side.hidden, run('pref.phrSide'), strip.hidden], [true, true, false], '좁게 끌면 접힘 · 「자주」 줄 돌아옴');
  drawerW = 560; run('sideLayout()');
  assert.equal(side.hidden, false, '넓히면 기억대로 폄');
  ctx.innerWidth = 800; run('sideLayout()');
  assert.equal(side.hidden, true);
  ctx.innerWidth = 1368; run('sideLayout()');
});

test('줄을 누르면 입력 칸에 넣기만(보내지 않음) · Esc 는 퍼지지 않고 입력 칸으로 · 접기 단추는 기억을 끔', () => {
  calls.length = 0;
  el('#msg').value = '';
  side.on.click.forEach((f) => f({ target: { closest: (q) => (q.includes('data-side]') || q.startsWith('[data-side],') ? { dataset: { side: '1' } } : null) } }));
  assert.equal(el('#msg').value, '자주 쓴 요청 정리해 줘');
  assert.deepEqual(calls.filter((p) => p.startsWith('/api/cmd')), []);
  let stopped = 0; const before = el('#msg').focused;
  side.on.keydown.forEach((f) => f({ key: 'Escape', target: side, stopPropagation() { stopped++; }, preventDefault() {} }));
  assert.deepEqual([stopped, el('#msg').focused], [1, before + 1]);
  side.on.click.forEach((f) => f({ target: { closest: (q) => (q === '[data-side-fold]' ? {} : null) } }));
  assert.deepEqual([run('pref.phrSide'), side.hidden], [false, true]);
});
