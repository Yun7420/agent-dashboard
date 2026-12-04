// 환경 점검(/api/env)은 토큰 파일이 그 사이 지워져도 500 이 아니라 200(점검 2026-12-04 — statSync ENOENT 로 죽었다).
// 시험 서버(실제 모드 · 임시 홈 · 임시 토큰 파일)에서 켠 뒤 토큰 파일을 지우고 묻는다. 로그인 쿠키는 메모리의 토큰으로 서명돼 그대로 통한다
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './_helpers/server.mjs';
import { createLiveHome } from './_helpers/live-home.mjs';

const PORT = 4685;
const home = createLiveHome({ port: PORT, prefix: 'ad-envtok-', sessions: [] });
let srv;
before(async () => {
  srv = await startServer({ env: home.env(), name: '토큰 시험 서버', ready: async () => (await home.req('/api/perf', { headers: home.AUTH })).status === 200 });
});
after(() => srv?.stop());

test('토큰 파일이 없어도 /api/env 200 · token.createdAt 은 null(날짜 줄 없이), 경로 · 안내는 그대로', async () => {
  fs.rmSync(home.TOKEN_FILE);
  const r = await home.req('/api/env', { headers: home.AUTH });
  assert.equal(r.status, 200, r.text);
  const { token } = JSON.parse(r.text);
  assert.equal(token.createdAt, null);
  assert.ok(token.path);
});
