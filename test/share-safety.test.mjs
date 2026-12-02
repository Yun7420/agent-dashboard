// 「안전한가요?」 안내(README 두 언어 · 공유 창 「어떻게 보호되나요?」)의 숫자가 코드 상수와 같은지 — 문장만 바뀌거나 상수만 바뀌면 실패.
// 43글자(토큰 32바이트 base64url · 서버가 그보다 짧으면 거절) · IP 당 5번 → 10분 잠금 · 전체 30번 → 끔 · 최대 4시간
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { PIN_LIMITS } from '../lib/share/pin.mjs';
import { SHARE_MINUTES } from '../lib/share-api.mjs';
import { loadFront } from './_helpers/vm.mjs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const N = {
  chars: crypto.randomBytes(32).toString('base64url').length,
  fails: PIN_LIMITS.failsPerIp,
  lockMin: PIN_LIMITS.lockMs / 60_000,
  total: PIN_LIMITS.failsTotal,
  hours: Math.max(...SHARE_MINUTES) / 60,
};

test('상수 자체: 토큰은 32바이트(43글자)로 만들고 서버는 43글자 미만을 받지 않는다 · 숫자 다섯', () => {
  assert.match(read('lib/share-api.mjs'), /crypto\.randomBytes\(32\)\.toString\('base64url'\)/);
  assert.match(read('lib/share/server.mjs'), /\{43,\}/);
  assert.deepEqual(N, { chars: 43, fails: 5, lockMin: 10, total: 30, hours: 4 });
});

test('README 한 · 영 「안전한가요?」 의 숫자가 상수와 같다', () => {
  const ko = read('README.md'), en = read('README.en.md');
  for (const want of [`${N.chars}글자 난수`, `한 곳에서 ${N.fails}번 틀리면 ${N.lockMin}분 잠기고`, `전체로 ${N.total}번이면 새 입장을 막고 알려요`, `최대 ${N.hours}시간`]) assert.ok(ko.includes(want), want);
  for (const want of [`${N.chars} characters`, `${N.fails} wrong tries from one place lock it for ${N.lockMin} minutes`, `${N.total} wrong tries in total block new entries and alert you`, `At most ${N.hours} hours`]) assert.ok(en.includes(want), want);
});

test('공유 창 「어떻게 보호되나요?」(영어 원문 · 한국어 사전)의 숫자가 상수와 같다', () => {
  const html = read('public/index.html');
  for (const want of [`${N.chars} characters`, `${N.fails} wrong tries from one place lock it for ${N.lockMin} minutes, and ${N.total} wrong tries`, `At most ${N.hours} hours`]) assert.ok(html.includes(want), want);
  const ko = loadFront([]).run('JSON.stringify(Object.values(KO_PAGE))');
  for (const want of [`${N.chars}글자 난수`, `한 곳에서 ${N.fails}번 틀리면 ${N.lockMin}분 잠기고, 전체로 ${N.total}번이면 새 입장을 막고`, `최대 ${N.hours}시간`]) assert.ok(ko.includes(want), want);
});

test('「안전한가요?」 · 「어떻게 보호되나요?」 에 개발자 도구 · 법적 주의(회사 규정 · 개인정보 · Cloudflare 미국)', () => {
  const ko = read('README.md'), en = read('README.en.md'), html = read('public/index.html');
  for (const want of ['개발자 도구(콘솔)', '공유하기 전에(법적 주의)', '보안 서약', '다른 사람의 개인정보', 'Cloudflare(미국 회사)']) assert.ok(ko.includes(want), want);
  for (const want of ['developer tools (console)', 'Before you share (legal)', 'confidentiality agreement', "other people's personal information", 'Cloudflare (a US company)']) assert.ok(en.includes(want), want);
  assert.match(html, /Before sharing: check company rules and confidentiality agreements/);
});
