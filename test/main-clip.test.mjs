// 가운데 바탕은 스크롤 상자가 아니다(점검 2026-12-04): 화면 밖 요소에 초점이 가면 main 이 옆으로 밀렸다(scrollLeft 644) — overflow: clip 으로 막는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('main 은 overflow: clip(스크롤 상자가 아니라 초점 · scrollIntoView 가 옆으로 밀 수 없음)', () => {
  const rule = read('public/css/03-graph.css').match(/^main \{[^}]*\}/m)[0];
  assert.match(rule, /overflow: clip;/);
  assert.doesNotMatch(rule, /overflow: hidden/);
});
