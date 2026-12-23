// 패널 닫기(점검 2026-12-04): 닫힌 패널은 화면 밖으로 밀어 둘 뿐이라 초점이 남으면 글자 · Tab 에 main 이 옆으로 밀렸다(scrollLeft 644).
// 막는 층 둘 — 닫힌 패널 inert(처음 · 닫을 때, 열 때만 푼다) · main 은 스크롤 상자가 아닌 overflow:clip. 브라우저 실측은 데모 그림(보고)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('옆 패널은 이제 열리지 않는다: 처음부터 inert 이고 푸는 곳이 없다', () => {
  assert.match(read('public/index.html'), /<section id="drawer" inert>/);
  for (const f of fs.readdirSync(new URL('../public/js/', import.meta.url))) assert.doesNotMatch(read(`public/js/${f}`), /'#drawer'\)\.(inert = false|classList\.add\('open'\))/, f);
});

test('main 은 overflow: clip(스크롤 상자가 아니라 초점 · scrollIntoView 가 옆으로 밀 수 없음)', () => {
  const rule = read('public/css/03-graph.css').match(/^main \{[^}]*\}/m)[0];
  assert.match(rule, /overflow: clip;/);
  assert.doesNotMatch(rule, /overflow: hidden/);
});
