// 환경 점검 「실시간 공유」 줄(lib/env.mjs shareEnvItem) · 공유 문구 영어 사전(lib/i18n-en-share.mjs) — 있음 + 버전 / 없음 + 설치 명령, 영어 판에 한글 없음
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareEnvItem } from '../lib/env.mjs';
import { EN_SHARE } from '../lib/i18n-en-share.mjs';
import { EN } from '../lib/i18n-en.mjs';
import { tr } from '../lib/i18n.mjs';
import { DEMO_ENV } from '../lib/demo.mjs';

test('「실시간 공유」 줄: 있음 + 버전(ok) · 없음 + brew 설치 명령(참고) · 깨진 설치(참고) — 영어 판에 한글 없음', () => {
  const on = shareEnvItem({ ok: true, out: 'cloudflared version 2026.11.2 (built 2026-11-23T11:41:20Z)' });
  assert.deepEqual([on.name, on.level, on.code], ['실시간 공유', 'ok', 'on']);
  assert.match(on.detail, /^cloudflared 2026\.11\.2 — /);
  const off = shareEnvItem({ ok: false, out: '', missing: true });
  assert.deepEqual([off.level, off.code], ['info', 'missing']);
  assert.match(off.detail, /brew install cloudflared/);
  assert.equal(shareEnvItem({ ok: false, out: '', missing: false }).code, 'broken');
  for (const x of [on, off, shareEnvItem({ ok: false })]) {
    assert.doesNotMatch(tr(x.name, 'en'), /[가-힣]/);
    assert.doesNotMatch(tr(x.detail, 'en'), /[가-힣]/, x.detail);
  }
  assert.ok(DEMO_ENV.items.some((x) => x.name === '실시간 공유'));
});

test('공유 문구 사전: EN 에 모두 합쳐지고, 로그 · 응답 꼴이 영어로(값도 다시 번역)', () => {
  for (const k of Object.keys(EN_SHARE)) assert.equal(EN[k], EN_SHARE[k], k);
  assert.equal(tr('[공유] 켰어요 — 초대 2명 · 60분', 'en'), '[Share] On — invite 2 · 60 min');
  assert.equal(tr('[공유] 껐어요 — 만료', 'en'), '[Share] Off — expired');
  assert.equal(tr('이메일은 20개까지예요', 'en'), 'Up to 20 emails');
  assert.equal(tr('지난번 공유 터널이 남아 있어 껐어요 [123]', 'en'), 'Stopped a share tunnel left over from last time [123]');
  for (const v of Object.values(EN_SHARE)) assert.doesNotMatch(v, /[가-힣]/, v);
});
