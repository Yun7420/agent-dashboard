// 「닫은 세션」 창(public/js/16-restore.js): 줄 모양 · 숨긴 것 빼기 · 잠긴 것 가리기 · 다시 뜨면 숨김 풀기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

function load() {
  const els = {};
  const el = (q) => (els[q] ??= { innerHTML: '', open: true, addEventListener() {}, setAttribute() {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, dataset: {}, style: {}, querySelectorAll: () => [] });
  const { run } = loadFront(['00-md.js', '01-core.js', '02-kinds.js', '02-load.js', '16-restore.js'], {
    window: {}, matchMedia: () => ({ matches: false, addEventListener() {} }), setInterval() {}, setTimeout() {},
    localStorage: { getItem: () => null, setItem() {} },
    document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } } },
  });
  return { run, list: () => els['#closed-list'].innerHTML };
}

test('줄: 이름 · 다시 열기 · ✕, 최근 것(상태에 있음)만 이름을 눌러 기록 보기, 숨긴 것은 빼고, 비면 한 줄', () => {
  const { run, list } = load();
  run(`state = { sessions: [{ key: 'claude:a', status: 'ended' }] };
    closed.items = [{ id: 'a', title: '<b>A', cwd: '/w/a', lastSeen: 1 }, { id: 'b', title: 'B', cwd: '/w/b', lastSeen: 1 }, { id: 'c', title: 'C', cwd: '/w/c', lastSeen: 1 }];
    pref.hidden = ['claude:c']; renderClosed()`);
  assert.equal(list().match(/class="closed-row"/g).length, 2);
  assert.match(list(), /data-closed-open="claude:a">&lt;b&gt;A</);
  assert.doesNotMatch(list(), /data-closed-open="claude:b"/);
  assert.match(list(), /data-reopen="b"/);
  run("pref.hidden = ['claude:a', 'claude:b', 'claude:c']; renderClosed()");
  assert.match(list(), /닫은 세션이 없어요/);
});

test('잠긴 세션 줄은 「잠긴 세션」 — 이름 · 폴더 없음', () => {
  const { run, list } = load();
  run("state = { sessions: [] }; closed.items = [{ id: 'z', lastSeen: 1, locked: true }]; renderClosed()");
  assert.match(list(), /잠긴 세션/);
  assert.doesNotMatch(list(), /undefined|null/);
});

test('숨긴 세션이 다시 뜨면 숨김을 풀어, 또 닫으면 목록에 보인다(종료 상태인 것은 그대로)', () => {
  const { run } = load();
  run("p = { hidden: ['a', 'b', 'c'] }");
  assert.equal(run("unhideLive(p, [{ key: 'a', status: 'idle' }, { key: 'b', status: 'ended' }])"), true);
  assert.equal(run('p.hidden.join()'), 'b,c');
  assert.equal(run("unhideLive(p, [{ key: 'b', status: 'ended' }])"), false);
});
