// lib/share/redact.mjs · snapshot.mjs: 공유 링크로 나가는 글자의 자동 가림 — 흔한 키 · 토큰 꼴, 홈 경로 → ~, 스냅샷은 고른 세션 것만
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact, MASK, RULES } from '../lib/share/redact.mjs';
import { buildSnapshot, SNAPSHOT_TURNS, SNAPSHOT_MAX_BYTES } from '../lib/share/snapshot.mjs';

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

// 보안 검토(2026-12-02)에서 그대로 통과했던 꼴 — [글, 새면 안 되는 조각, 남아야 하는 조각]
const REVIEW = [
  [`STRIPE_SECRET_KEY=${A}`, A, 'STRIPE_SECRET_KEY='],
  [`DJANGO_SECRET_KEY='${A}'`, A, "DJANGO_SECRET_KEY='"],
  [`SECRET_KEY_BASE=${A}`, A, 'SECRET_KEY_BASE='],
  [`DB_PASSWORD_PROD=hunter2pass`, 'hunter2pass', 'DB_PASSWORD_PROD='],
  [`TOKEN_PROD=${A}`, A, 'TOKEN_PROD='],
  [`OPENAI_KEY=${A}`, A, 'OPENAI_KEY='],
  [`auth_key: ${A}`, A, 'auth_key:'],
  [`credentials=${A}`, A, 'credentials='],
  [`${'sk_'}live_${A}`, A, ''],
  [`${'rk_'}live_${A}`, A, ''],
  [`${'sk_'}test_${A}`, A, ''],
  ['postgres://admin:s3cretPw@db.internal:5432/app', 's3cretPw', 'postgres://admin:'],
  ['https://user:pa55word@example.com/x', 'pa55word', 'https://user:'],
  ['psql --password hunter2pass', 'hunter2pass', '--password '],
  [`gh auth login --token ${A}`, A, '--token '],
  [`tool --api-key=${A}`, A, '--api-key='],
  ["mysql -u root -p'hunter2pass' app", 'hunter2pass', 'mysql -u root -p'],
  ['mysqldump -uroot -phunter2pass db', 'hunter2pass', 'mysqldump'],
  ['curl -u admin:hunter2pass https://x', 'hunter2pass', '-u admin:'],
  [`curl -H "Authorization: token ${'0123456789abcdef'.repeat(2)}"`, '0123456789abcdef', 'Authorization: token '],
  [`https://${'hooks.slack.com'}/services/T000/B000/${A}`, A, 'hooks.slack.com/services/'],
  [`${'glpat'}-${A}`, A, ''],
  [`${'hf_'}${A}`, A, ''],
  [`${'SG'}.${A}.${A}`, A, ''],
  [`${'xapp'}-1-${A}`, A, ''],
  [`${'sk-'}ant-api03-${A}`, A, ''],
  [`Cookie: ad_session_4545=${A}; other=1`, A, 'Cookie: '],
  [`ad_session_4545=${A}`, A, 'ad_session_4545='],
  [`Cookie: sessionid=${A}`, A, 'Cookie: '],
];

test('가림(보안 검토 빈틈): 이름 앞뒤 글자 · 밑줄 키 · 주소 속 비밀번호 · 명령 줄 플래그 · 웹훅 · 쿠키 — 값만 가리고 이름은 남김', () => {
  for (const [text, leak, keep] of REVIEW) {
    const out = redact(text);
    assert.ok(!out.includes(leak), `새어 나감: ${text} → ${out}`);
    assert.ok(out.includes(MASK), `${text} → ${out}`);
    if (keep) assert.ok(out.includes(keep), `이름까지 지움: ${text} → ${out}`);
  }
  assert.equal(redact(`Authorization: Bearer ${A}`), `Authorization: Bearer ${MASK}`); // 방식 이름은 남김
});

test('가리면 안 되는 글: 설명 · 함수 부르기 · 흔한 낱말(monkey · author · key 없는 이름) · 포트 플래그는 그대로', () => {
  for (const plain of ['token 이 만료됐어요 — 다시 로그인해 주세요', 'password 필드는 8자 이상이어야 해요', 'password: 8자 이상', 'token: 만료됨', 'token: 만료되었어요 다시 받아 주세요', 'secret: 비밀 값은 따로 보관해요', 'const token = getToken();', 'auth = createAuth(opts)',
    'monkey=banana', 'author: Jane', 'mkdir -p src/app', 'ssh -p 2222 host', 'curl -u admin https://x', 'Authorization 머리글을 붙여요', 'git push --force-with-lease', 'API 키를 환경 변수로 옮겼어요', 'tokens: 12k 사용']) {
    assert.equal(redact(plain), plain, plain);
  }
});

test('가림: 이 Mac 의 사용자 · 호스트 이름(본체가 넘김) — 셸 프롬프트 user@Hostname, 3글자 미만 · 낱말 일부는 그대로', () => {
  const names = ['hansang', 'Hans-MacBook-Pro', 'me'];
  assert.equal(redact('hansang@Hans-MacBook-Pro project % npm test', names), `${MASK}@${MASK} project % npm test`);
  assert.equal(redact('HANSANG 님', names), `${MASK} 님`);
  assert.equal(redact('hansangyun · me · name', names), 'hansangyun · me · name');
  const snap = buildSnapshot({ session: { title: 'hansang 작업', status: 'idle' }, items: [{ at: 'x', prompt: 'ssh hansang@Hans-MacBook-Pro', reply: '', tools: 0 }], names });
  assert.ok(!JSON.stringify(snap).includes('hansang') && !JSON.stringify(snap).includes('Hans-MacBook'));
});

test('스냅샷 크기: 300KB 를 넘으면 오래된 요청부터 빼고, 가장 최근 하나는 남긴다', () => {
  const big = 'x'.repeat(19_000);
  const items = Array.from({ length: 30 }, (_, i) => ({ at: String(i), prompt: `요청 ${i}`, reply: big, tools: 0 }));
  const snap = buildSnapshot({ session: { status: 'idle' }, items });
  const size = new TextEncoder().encode(JSON.stringify(snap)).length;
  assert.ok(size <= SNAPSHOT_MAX_BYTES, String(size));
  assert.ok(snap.turns.length < 30 && snap.turns.length > 10, String(snap.turns.length));
  assert.equal(snap.turns.at(-1).prompt, '요청 29');
  const one = buildSnapshot({ session: {}, items: [{ at: 'x', prompt: 'p'.repeat(20_000), reply: 'r'.repeat(20_000), tools: 0 }] });
  assert.equal(one.turns.length, 1);
});
