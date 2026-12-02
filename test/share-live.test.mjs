// 실제 어댑터(임시 홈의 Claude 기록 파일) → 기록 API → 공유 스냅샷 → 피드: 공유 중에 새 요청 · 답변 줄이 붙으면 다음 폴링에 보인다
// (2026-12-02 실사용 「새 질문이 보기 화면에 안 나타남」 — 서버 쪽 길은 이 시험이 고정, 보기 페이지 쪽은 test/share-page.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './_helpers/tmp.mjs';

test('공유 중 기록에 줄이 붙으면: 질문은 다음 폴링에(답 없음), 답이 붙으면 그다음 폴링에 보인다', () => {
  const home = tmpDir('ad-share-live-');
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('./_helpers/share-repro.mjs', import.meta.url))], { env: { ...process.env, DASHBOARD_TEST: '1', DASHBOARD_HOME: home }, encoding: 'utf8', timeout: 30_000 });
  assert.deepEqual(JSON.parse(out.trim().split('\n').at(-1)), {
    first: '첫 질문→첫 답',
    afterPrompt: '첫 질문→첫 답 | 두 번째 질문→(답 없음)',
    afterReply: '첫 질문→첫 답 | 두 번째 질문→두 번째 답',
  });
});
