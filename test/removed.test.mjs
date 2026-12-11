// 뺀 기능이 되살아나지 않게(사용자 12-11 「쓸데없는 기능은 피하고 연산을 줄인다」): 「내 문장」(자주 줄 · ☆ 저장 · 점검 칩 · /api/phrases) · 조직도 + − ⌖ 단추.
// ~/.agent-dashboard/phrases.json 은 지우지 않고 읽지도 쓰지도 않는다(사용자 결정) — 그 이름을 쓰는 코드가 없어야 한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const tracked = execFileSync('git', ['ls-files', 'server.mjs', 'lib', 'adapters', 'bin', 'public'], { encoding: 'utf8' }).trim().split('\n');
const read = (f) => fs.readFileSync(f, 'utf8');

test('「내 문장」: 파일 · 경로 · 화면 요소 · phrases.json 을 쓰는 코드 없음', () => {
  for (const f of ['lib/phrases.mjs', 'lib/phrases-api.mjs', 'lib/demo-phrases.mjs', 'lib/i18n-en-phrases.mjs', 'adapters/claude/mine.mjs', 'public/js/25-phrases.js']) assert.equal(fs.existsSync(f), false, f);
  for (const f of tracked) assert.doesNotMatch(read(f), /\/api\/phrases|phrases\.json|phr-strip|phr-live|data-phr-save|myPrompts/, f);
});

test('조직도 + − ⌖ 단추 없음(휠 · 핀치 · 키 + - 0 은 그대로)', () => {
  assert.doesNotMatch(read('public/index.html'), /zoom-btns|id="zoom-(in|out|home)"/);
  for (const f of tracked.filter((x) => /\.(css|js)$/.test(x))) assert.doesNotMatch(read(f), /zoom-btns|#zoom-(in|out|home)/, f);
  assert.match(read('public/js/20-keys.js'), /zoomBy\(/);
});
