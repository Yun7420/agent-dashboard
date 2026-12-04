// 전체 검색 칸 · 결과 목록 자리(점검 2026-12-04): 900 에서 가운데 기준 560px 목록이 화면 밖으로 16px, 좁은 화면에선 펼친 칸이
// 머리 폭이 아니라 자기 칸(오른쪽 맞춤)만 덮어 목록이 191px · 보낸 세션 이름이 줄 밖으로. 브라우저 실측은 보고(넘침 0)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = (f) => fs.readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8');
const block = (src, q) => { const i = src.indexOf(q); assert.ok(i >= 0, q); return src.slice(i, src.indexOf('\n}', i)); };

test('1180 이하: 결과 목록은 칸 오른쪽 끝에 맞춤(가운데 기준이면 화면 밖으로 넘침)', () => {
  assert.match(block(css('12-narrow.css'), '@media (max-width: 1180px)'), /\.gs-drop \{ left: auto; right: 0; translate: none; \}/);
});

test('860 이하: 펼친 칸은 머리 격자 전체(grid-column 1 / -1) · stretch(오른쪽 맞춤이면 내용 폭으로 줄어듦)', () => {
  const r = block(css('12-narrow.css'), '@media (max-width: 860px)').match(/\.gs\.open \{[^}]*\}/)[0];
  assert.match(r, /grid-column: 1 \/ -1;/);
  assert.match(r, /justify-self: stretch;/);
});

test('결과 머리줄: 보낸 세션 이름도 줄어들며 말줄임', () => {
  const r = css('09-search.css').match(/\.gs-head \.ask-who \{[^}]*\}/)[0];
  for (const d of ['flex: 0 1 auto', 'min-width: 0', 'text-overflow: ellipsis', 'white-space: nowrap']) assert.ok(r.includes(d), d);
});
