// 목록 순서(public/js/01-core.js 의 ordered): 카드를 끌어서 정한 순서 하나뿐(정렬 고르기는 뺌)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

test('예전에 상태별 · 이름순을 골라 둔 브라우저도 저장된 순서로 — 새 세션은 맨 아래, sort 만 지운다', () => {
  for (const sort of ['status', 'name', 'manual', undefined]) {
    const saved = [];
    const { run } = loadFront(['01-core.js'], browserStub({ localStorage: { getItem: () => JSON.stringify({ sort, order: ['a', 'gone', 'b'] }), setItem: (k, v) => saved.push([k, JSON.parse(v)]) } }));
    const list = ['new', 'b', 'a'].map((key) => ({ key }));
    assert.deepEqual([...run(`ordered(${JSON.stringify(list)})`)].map((s) => s.key), ['a', 'b', 'new'], sort);
    assert.deepEqual(saved.at(-1), ['agent-deck', { ...saved.at(-1)[1], order: ['a', 'gone', 'b', 'new'] }]);
    assert.equal('sort' in saved.at(-1)[1], false);
  }
});
