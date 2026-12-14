// 비밀 꼴 가리기(lib/secret-mask.mjs — 「읽는 규칙」 앞부분 보기): 알려진 토큰 꼴 · 이름이 비밀인 값 · 주소 값 · 개인 키 블록 / 보통 글은 그대로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskSecrets, maskLines, MASK } from '../lib/secret-mask.mjs';

test('토큰 꼴 · 이름이 비밀인 값 · 주소 값은 가리고 이름은 남긴다', () => {
  const cases = [
    ['ghp_abcdefghijklmnopqrstuvwx123', MASK],
    ['xoxb-1234567890-abcdef', MASK],
    ['AKIAABCDEFGHIJKLMNOP', MASK],
    ['GITHUB_TOKEN=ghp_x1y2z3abc', `GITHUB_TOKEN=${MASK}`],
    ['client_secret: "s3cr3tValue"', `client_secret: "${MASK}"`],
    ['DB_PASSWORD = hunter22', `DB_PASSWORD = ${MASK}`],
    ['https://x.dev/login?t=12345678abcdef', `https://x.dev/login?t=${MASK}`],
  ];
  for (const [raw, want] of cases) assert.equal(maskSecrets(raw), want, raw);
});

test('보통 글 · 경로 · 짧은 값은 그대로', () => {
  for (const t of ['- 파일은 300줄을 넘기지 않는다', '~/work/project2/CLAUDE.md', 'src/components/FilterBar.tsx 고쳐 줘', 'token 을 화면 파일에 두지 않는다', 'auth: on']) assert.equal(maskSecrets(t), t);
});

test('개인 키 블록 안쪽은 줄째로', () => {
  assert.deepEqual(maskLines(['a', '-----BEGIN RSA PRIVATE KEY-----', 'MIIEowIBAAKCAQEA', 'xyz', '-----END RSA PRIVATE KEY-----', 'b']), ['a', `-----BEGIN RSA PRIVATE KEY----- ${MASK}`, MASK, MASK, '-----END RSA PRIVATE KEY-----', 'b']);
});
