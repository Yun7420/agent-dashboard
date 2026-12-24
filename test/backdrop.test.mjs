// 조직도 바탕: 배경색 하나 — 점무늬 · 마우스 둘레 효과는 뺐다(사용자 지시 2026-12-24)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('조직도 바탕은 배경색 하나: 점무늬 · 마우스 둘레 효과 없음', () => {
  const pub = new URL('../public/', import.meta.url);
  const css = fs.readFileSync(new URL('css/03-graph.css', pub), 'utf8');
  assert.match(css, /^main \{[^}]*background: var\(--bg\); \}/m);
  assert.doesNotMatch(css, /gradient/);
  const files = ['index.html', ...['css', 'js'].flatMap((d) => fs.readdirSync(new URL(`${d}/`, pub)).map((f) => `${d}/${f}`))];
  for (const f of files) assert.doesNotMatch(fs.readFileSync(new URL(f, pub), 'utf8'), /--grid-dot|--m[xy]\b|["'.#]spot\b/, f);
});

// 조직도 카드(2026-12-24 새 모양): 면 + 테두리 하나, 그림자는 고른 세션의 빛뿐 — 2초마다 다시 그려도 가볍게. 테두리 색은 승인 필요만
test('조직도 카드: 그림자는 고른 세션 하나 · 상태 색 테두리는 승인 필요만 · 점선 상자 · 단계별 선 굵기 없음', () => {
  const css = fs.readFileSync(new URL('../public/css/03-graph.css', import.meta.url), 'utf8');
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, s, b]) => [s.trim(), b]).filter(([s]) => /\.node\b/.test(s));
  assert.deepEqual(rules.filter(([, b]) => /filter: drop-shadow/.test(b)).map(([s]) => s), ['.node.sel > .box']);
  assert.deepEqual(rules.filter(([s, b]) => /> \.box$/.test(s) && /stroke: var\(--(waiting|working)\)/.test(b)).map(([s]) => s), ['.node.waiting:not(.group) > .box']);
  assert.ok(!rules.some(([, b]) => b.includes('stroke-dasharray')));
  assert.doesNotMatch(css, /\.lv\d|water/);
  const base = fs.readFileSync(new URL('../public/css/00-base.css', import.meta.url), 'utf8');
  for (const k of ['--node-bg', '--float-blur']) assert.match(base, new RegExp(`${k}: `));
  assert.doesNotMatch(base, /--node-shadow|--group-bg/);
  assert.match(fs.readFileSync(new URL('../public/css/11-center.css', import.meta.url), 'utf8'), /backdrop-filter: var\(--float-blur\)/);
});
