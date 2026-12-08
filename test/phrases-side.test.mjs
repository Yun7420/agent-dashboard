// 「내 문장」 옆 칸(public/js/27-phrases-side.js, 브라우저 없이 node:vm): 기본 닫힘 · 열면 기억 · 조직도 자리가 되면 패널 오른쪽 여백에 자리 잡고, 모자라면 겹쳐 띄움 ·
// 좁은 화면은 칸 없음(탭) · 열면 입력 칸 위 「자주」 줄 숨김 · 폭 220~420 · 프로젝트 칩 차례 · 누르면 넣기만(보내지 않음) · Esc 는 입력 칸으로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const els = {};
let drawerW = 620, mainW = 1368 - 0;
const el = (sel) => (els[sel] ??= {
  sel, hidden: sel === '#phr-side', value: '', innerHTML: '', dataset: {}, style: { setProperty() {}, getPropertyValue: () => '' }, on: {}, attrs: {}, focused: 0, offsetHeight: 40,
  classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
  addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, dispatchEvent(e) { (this.on[e.type] ?? []).forEach((f) => f(e)); }, setAttribute(k, v) { this.attrs[k] = v; },
  getBoundingClientRect: () => ({ width: sel === '#drawer' ? drawerW : 0 }), get clientWidth() { return sel === 'main' ? mainW : 0; }, querySelector: () => null, querySelectorAll: () => [], focus() { this.focused++; }, setSelectionRange() {},
});
const calls = [];
const g = browserStub({ document: { querySelector: el, addEventListener() {}, hidden: true }, Event: class { constructor(type) { this.type = type; } }, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1368, window: { addEventListener() {} } });
const { run, ctx } = loadFront(['00-md.js', '01-core.js', '25-phrases.js', '27-phrases-side.js'], g);
ctx.__calls = calls;
run('apiFetch = async (p) => { __calls.push(p); return { ok: true, text: async () => "{}", headers: { get: () => "" } }; }; toast = () => {}; setTab = (t) => { drawerTab = t; }; asideW = () => 296;');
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

test('기본 닫힘(저장값 없음) — 「자주」 줄은 보임', () => {
  run('sideLayout(); phrRender();');
  assert.deepEqual([side.hidden, run('phr.side'), strip.hidden], [true, false, false]);
});

test('열면 기억 · 1368 이면 패널 오른쪽 여백에 자리(조직도가 비킴) · 「자주」 줄 숨김 · 프로젝트 칩은 이 세션 프로젝트 먼저 · 줄 차례', () => {
  el('#phr-side-btn').on.click.forEach((f) => f());
  assert.equal(run('pref.phrSide'), true);
  assert.deepEqual([side.hidden, el('#drawer').classList.contains('side-dock'), side.classList.contains('over'), strip.hidden], [false, true, false, true]);
  assert.deepEqual([...side.innerHTML.matchAll(/data-side-proj="([^"]+)"/g)].map((m) => m[1]), ['~/w/a', '~/w/b', 'cmd'], '프로젝트 칩: 이 세션 프로젝트 → 다른 프로젝트 → 명령');
  assert.match(side.innerHTML, /aria-selected="true"[^>]*data-side-proj="~\/w\/a" title="~\/w\/a · 이 세션">a</);
  assert.deepEqual([...side.innerHTML.matchAll(/class="ps-t" data-side="(\d)" title="([^"]+)"/g)].map((m) => m[2]), ['{파일} 고치고 테스트 돌려 줘', '자주 쓴 요청 정리해 줘']);
});

test('조직도가 160 보다 좁아지면 자리를 잡지 않고 겹쳐 띄움 · 다시 넓어지면 자리 · 좁은 화면(860 이하)은 칸 없음 · 폭은 220~420', () => {
  mainW = 1280; run('sideLayout()'); // 1280 - 296 - 620 - 280 = 84
  assert.deepEqual([side.hidden, el('#drawer').classList.contains('side-dock'), side.classList.contains('over')], [false, false, true]);
  mainW = 1368; run('sideLayout()'); // 172
  assert.deepEqual([el('#drawer').classList.contains('side-dock'), side.classList.contains('over')], [true, false]);
  ctx.innerWidth = 800; run('sideLayout()');
  assert.deepEqual([side.hidden, strip.hidden], [true, false]);
  ctx.innerWidth = 1368; run('sideLayout()');
  run('sideSetW(100)'); assert.equal(run('pref.phrSideW'), 220);
  run('sideSetW(900)'); assert.equal(run('pref.phrSideW'), 420);
  run('delete pref.phrSideW; sideLayout()');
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
