// 뺀 기능이 되살아나지 않게(사용자 12-11 「쓸데없는 기능은 피하고 연산을 줄인다」): 「내 문장」(자주 줄 · ☆ 저장 · 점검 칩 · /api/phrases) · 조직도 + − ⌖ 단추 · 「이 세션 요청」 칸(12-23).
// ~/.agent-dashboard/phrases.json 은 지우지 않고 읽지도 쓰지도 않는다(사용자 결정) — 그 이름을 쓰는 코드가 없어야 한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadFront } from './_helpers/vm.mjs';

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

test('「이 세션 요청」 칸 · 탭 없음 · 그 칸만 쓰던 턴 통계도 세지 않음 · 저장된 접힘 · 폭은 읽을 때 지움', () => {
  assert.equal(fs.existsSync('public/js/27-requests.js'), false);
  for (const f of tracked.filter((x) => x !== 'public/js/00-prefs.js')) assert.doesNotMatch(read(f), /req-(side|fold|view)|tab-req|rq-card|side-(dock|over)|req(Folded|SideW)/, f);
  assert.doesNotMatch(read('lib/history-core.mjs'), /\bedits\b/);
  const { run } = loadFront(['00-prefs.js'], { localStorage: { getItem: () => JSON.stringify({ reqFolded: true, reqSideW: 'x', drawerW: 500, listTab: 'live' }), setItem() {} } });
  assert.equal(run('JSON.stringify(pref)'), '{"listTab":"live"}');
});

test('옆 패널(채팅 입력 · 승인 카드 · 「지금」 탭 · 모델 고르기 · 「/」)은 없다 — 세션은 터미널 창과 읽기 창에서만', () => {
  for (const f of ['05-approval-read.js', '05-approval.js', '08-now.js', '21-slash.js']) assert.equal(fs.existsSync(`public/js/${f}`), false, f);
  for (const f of tracked.filter((x) => x.startsWith('public/'))) assert.doesNotMatch(read(f), /#drawer|id="drawer"|--dw\b|#msg\b|#composer|api\/cmd\/(send|approve|stop|model)\b|api\/(pane|changes|commands)\b/, f);
});
