// lib/share/redact.mjs · snapshot.mjs: 공유 링크로 나가는 글자의 자동 가림 — 흔한 키 · 토큰 꼴, 홈 경로 → ~, 스냅샷은 고른 세션 것만
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact, MASK, RULES } from '../lib/share/redact.mjs';
import { buildSnapshot, SNAPSHOT_TURNS } from '../lib/share/snapshot.mjs';

// 시험용 가짜 값은 조각을 이어 만든다(저장소에 키 꼴 글자가 통째로 남아 비밀 검사기에 걸리지 않게)
const A = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';
const CASES = [
  ['anthropic', `key ${'sk-'}ant-api03-${A}`, 'sk-ant'],
  ['openai', `${'sk-'}proj-${A}`, 'proj-'],
  ['github ghp', `${'ghp_'}${A}${A}`.slice(0, 40), 'ghp_'],
  ['github gho', `${'gho_'}${A}`, 'gho_'],
  ['github pat', `${'github_'}pat_11ABC_${A}`, 'github_pat'],
  ['slack', `${'xox'}b-1234567890-${A}`, 'xoxb'],
  ['aws', `${'AKIA'}IOSFODNN7EXAMPLE`, 'AKIA'],
  ['google', `${'AIza'}SyA-${A}${A}`.slice(0, 39), 'AIza'],
  ['npm', `${'npm_'}${A}12345678`, 'npm_'],
  ['jwt', `${'eyJ'}hbGciOiJIUzI1NiJ9.${'eyJ'}zdWIiOiIxMjM0NTY3ODkwIn0.${A}`, 'eyJ'],
  ['bearer', `Authorization: Bearer ${A}`, A],
  ['password=', `DB password=hunter2-secret`, 'hunter2'],
  ['token:', `"token": "${A}"`, A],
  ['API_KEY=', `export OPENAI_API_KEY=${A}`, A],
  ['secret=', `client_secret='${A}'`, A],
  ['login link', `http://localhost:4545/login?t=${A}`, A],
  ['private key', `-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAA\n-----END OPENSSH PRIVATE KEY-----`, 'b3BlbnNz'],
];

test('가림: 흔한 키 · 토큰 꼴은 값이 사라지고 •••• 가 남는다(앞 이름 · Bearer 는 남겨 무엇이 가려졌는지 보이게)', () => {
  for (const [name, text, leak] of CASES) {
    const out = redact(text);
    assert.ok(out.includes(MASK), `${name}: ${out}`);
    assert.ok(!out.includes(leak) || leak === 'Bearer', `${name} 이 새어 나감: ${out}`);
  }
  assert.equal(redact(`Bearer ${A}`), `Bearer ${MASK}`);
  assert.equal(redact('password="abc def"'), `password="${MASK}"`);
  assert.equal(redact(`API_KEY=${A} 다음`), `API_KEY=${MASK} 다음`);
});

test('가림: 홈 경로는 ~ 로(다른 사용자 이름도), 평범한 글 · 코드는 그대로', () => {
  assert.equal(redact('/Users/someone/project/a.js 와 /home/dev/x'), '~/project/a.js 와 ~/x');
  for (const plain of ['npm test -- filter', 'git commit -m "필터 정리"', 'const token = getToken();', 'sk-short', 'Bearer', '토큰 사용량 12k', 'https://example.com/a?page=2']) {
    assert.equal(redact(plain), plain, plain);
  }
  assert.ok(RULES.length >= 10);
});

test('스냅샷: 최근 요청만 · 상태 · 이름 · 이번 턴 명령(출력 없음)만, 모든 글자 가림 · 모르는 상태는 ended', () => {
  const items = Array.from({ length: SNAPSHOT_TURNS + 5 }, (_, i) => ({ at: `2026-12-02T00:00:${String(i % 60).padStart(2, '0')}Z`, prompt: `요청 ${i} /Users/me/x`, reply: `답 password=${A}`, tools: i, from: null }));
  const session = { key: 'claude:a', title: '세션 /Users/me', status: 'working', tool: 'claude', cwd: '/Users/me/secret-proj', cpu: 50, tokens: 9,
    changes: { edits: [{ file: '/Users/me/a' }], commands: [{ command: `curl -H "Authorization: Bearer ${A}" x`, description: '확인', done: true, error: false, output: 'SECRET OUTPUT' }] } };
  const snap = buildSnapshot({ session, items });
  assert.deepEqual(Object.keys(snap).sort(), ['commands', 'status', 'title', 'tool', 'turns']);
  assert.equal(snap.turns.length, SNAPSHOT_TURNS);
  assert.equal(snap.turns.at(-1).prompt, `요청 ${SNAPSHOT_TURNS + 4} ~/x`);
  assert.equal(snap.title, '세션 ~');
  const json = JSON.stringify(snap);
  for (const leak of [A, 'SECRET OUTPUT', 'secret-proj', '/Users/me']) assert.ok(!json.includes(leak), leak);
  assert.deepEqual(Object.keys(snap.commands[0]).sort(), ['command', 'description', 'done', 'error']);
  assert.equal(buildSnapshot({ session: null, items: [] }).status, 'ended'); // 목록에서 사라진 세션
  assert.equal(buildSnapshot({ session: { status: 'evil' }, items: [] }).status, 'ended');
});
