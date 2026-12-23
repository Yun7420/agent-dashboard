// 터미널 창 화면 쪽(public/js/28-term.js)의 순수한 부분: 어떤 카드를 터미널로 여나 · 입력 차례 · 글자 크기 · 저절로 답하기 막기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'dataset' ? {} : any()), set: () => true, apply: () => any() });
const { run } = loadFront(['28-term.js'], browserStub({ $: any, window: { addEventListener() {} }, setTimeout, clearTimeout }));
const plain = (v) => JSON.parse(JSON.stringify(v));

test('기본은 꺼짐. 켜면 tmux 세션만 — tmux 밖 · 끝남 · 잠김은 대화 패널', () => {
  const live = { tmux: { target: '%1' }, status: 'idle' };
  const ok = (s) => run(`termable(${JSON.stringify(s)})`);
  assert.equal(ok(live), false);
  run('pref.termCards = true');
  assert.equal(ok(live), true);
  assert.deepEqual([{ status: 'idle' }, { ...live, status: 'ended' }, { ...live, locked: true }].map(ok), [false, false, false]);
  assert.equal(ok({ ...live, locked: true, unlockedView: true }), true);
});

test('입력 줄: 기다리는 동안 친 키는 합치고, 붙여넣기는 제자리에 따로', () => {
  run("var q = []; termQueue(q, 'a'); termQueue(q, '한'); termQueue(q, 'x\\ny', true); termQueue(q, 'b'); termQueue(q, 'c')");
  assert.deepEqual(plain(run('q')), [{ d: 'a한' }, { d: 'x\ny', paste: true }, { d: 'bc' }]);
});

test('크기: 칸 · 줄은 서버가 받는 범위 안 · 글자는 13 에서 10 까지만 줄인다', () => {
  assert.deepEqual(plain(run('termSize({ w: 8, h: 16 }, { w: 807, h: 330 })')), { cols: 100, rows: 20 });
  assert.deepEqual(plain(run('termSize({ w: 8, h: 16 }, { w: 10, h: 10 })')), { cols: 20, rows: 5 });
  const font = (cols, rows) => run(`termFont({ w: 8, h: 16 }, { w: 800, h: 320 }, ${cols}, ${rows})`);
  assert.deepEqual([font(80, 20), font(100, 20), font(115, 20), font(400, 100)], [13, 13, 11, 10]);
});

test('막는 것: 저절로 답하기 · 클립보드(52) · 링크(8)', () => {
  const got = [];
  const parser = { registerCsiHandler: (id, f) => got.push(['csi', (id.prefix ?? '') + (id.intermediates ?? '') + id.final, f()]), registerDcsHandler: (id, f) => got.push(['dcs', id.intermediates + id.final, f()]), registerOscHandler: (n, f) => got.push(['osc', n, f()]) };
  run('termGuard')({ parser });
  assert.ok(got.every((g) => g[2] === true));
  assert.deepEqual(got.map((g) => g[1]), ['c', '>c', '=c', 'n', '?n', '>q', '$p', '?$p', 't', '$q', 4, 8, 10, 11, 12, 52]);
});
