// 패널 닫기(점검 2026-12-04): 닫힌 패널은 화면 밖으로 밀어 둘 뿐이라 초점이 남으면 글자 · Tab 에 main 이 옆으로 밀렸다(scrollLeft 644).
// 막는 층 둘 — 닫힌 패널 inert(처음 · 닫을 때, 열 때만 푼다) · main 은 스크롤 상자가 아닌 overflow:clip. 브라우저 실측은 데모 그림(보고)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('닫힌 패널은 inert: 처음(index.html) · 닫을 때(closeDrawer) inert, 열 때(select)만 푼다', () => {
  assert.match(read('public/index.html'), /<section id="drawer" inert>/);
  const close = read('public/js/12-panel.js').match(/function closeDrawer\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(close, /\$\('#drawer'\)\.inert = true/);
  assert.match(close, /if \(inside\) \{ focusNode\(key\); document\.querySelector\(`#list \.card\[data-key=/); // 패널 안 초점은 그 세션 카드로
  assert.match(read('public/js/06-history.js'), /classList\.add\('open'\); \$\('#drawer'\)\.inert = false;/);
});

test('main 은 overflow: clip(스크롤 상자가 아니라 초점 · scrollIntoView 가 옆으로 밀 수 없음)', () => {
  const rule = read('public/css/03-graph.css').match(/^main \{[^}]*\}/m)[0];
  assert.match(rule, /overflow: clip;/);
  assert.doesNotMatch(rule, /overflow: hidden/);
});
