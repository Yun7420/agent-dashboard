// lib/session-lock.mjs: 잠금 비밀번호는 scrypt 로만(원문 없음 · 600) · 이름 + key 로 잠김 · 20분 해제 표식(브라우저마다) ·
// 5번 틀리면 5분 → 두 배씩 · 밖으로 보내는 판에 내용 없음 · 알림은 「잠긴 세션」 · 터미널 초기화는 전부 지움
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSessionLock, redactSession, resetLock, browserId, LOCK_LIMITS } from '../lib/session-lock.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const PW = 'correct horse 9';
const S = { key: 'claude:aaa', title: 'Secret Work', status: 'waiting', tool: 'claude', project: 'p', cwd: '/Users/me/p', lastPrompt: '비밀 계획', lastText: '답 내용', lastTool: 'Bash', waitingFor: 'Bash', pendingTool: { tool: 'Bash', summary: 'rm -rf x' }, changes: { edits: [1], commands: [1] }, subagents: [{ name: 'x', description: '작업 설명' }], tmux: { target: '%3', session: 'w' }, load: { cpu: 'CPU 3%', mem: '메모리 100MB' }, context: { used: 1 } };
const mk = (o = {}) => { const dir = tmpDir('ad-lock-'); let clock = 1_000_000; const L = createSessionLock({ file: path.join(dir, 'lock.json'), now: () => clock, mono: () => clock, ...o }); /* 파일 확인 간격(statMs)도 같은 시계로 */ return { L, file: path.join(dir, 'lock.json'), tick: (ms) => (clock += ms) }; };

test('처음 잠그기: 비밀번호는 두 번 · 8자 이상 — scrypt(salt · 매개변수)로만, 파일 600, 원문 없음', async () => {
  const { L, file } = mk();
  assert.equal(L.status('b').hasPassword, false);
  assert.deepEqual(await L.add(S, 'short', 'short'), { error: 'new-password' });
  assert.deepEqual(await L.add(S, PW, PW + 'x'), { error: 'new-password' });
  assert.deepEqual(await L.add(S, PW, PW), { ok: true });
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes(PW) && !raw.includes('horse'));
  const j = JSON.parse(raw);
  assert.deepEqual(Object.keys(j.pass).sort(), ['N', 'alg', 'hash', 'keylen', 'p', 'r', 'salt']);
  assert.equal(j.pass.alg, 'scrypt');
  assert.equal(Buffer.from(j.pass.salt, 'base64').length, 16);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(j.locked, [{ title: 'Secret Work', keys: ['claude:aaa'], learned: [] }]);
  assert.deepEqual(await L.add({ key: 'claude:b', title: 'Other' }, 'wrong-password', 'wrong-password'), { wrong: true, left: 4 }); // 두 번째부터는 확인
});

test('잠김 기준: 이름 또는 key — 이름을 바꿔도 같은 key 는 잠긴 채, 다시 켜 key 가 바뀌면 이름으로 잡고 새 key 를 기억', async () => {
  const { L, file } = mk();
  await L.add(S, PW, PW);
  assert.equal(L.isLocked({ key: 'claude:aaa', title: '새 이름' }), true);
  assert.equal(L.isLocked({ key: 'claude:new', title: 'Secret Work' }), true);
  const e = JSON.parse(fs.readFileSync(file, 'utf8')).locked[0];
  assert.deepEqual([e.keys, e.learned], [['claude:aaa'], ['claude:new']]); // 원래 key 는 keys 에 고정, 이름으로 붙은 것은 learned
  assert.equal(L.isLocked({ key: 'claude:zzz', title: 'Public' }), false);
  assert.equal(L.isLocked(null), false);
});

test('풀기: 맞으면 그 브라우저만 20분 · 다른 브라우저는 그대로 잠김 · 만료 · 지금 잠그기', async () => {
  const { L, tick } = mk();
  await L.add(S, PW, PW);
  assert.equal(L.denied('A', S), true);
  assert.deepEqual(await L.unlock('A', PW, S), { ok: true });
  assert.equal(L.denied('A', S), false);
  assert.equal(L.denied('B', S), true); // 다른 브라우저(쿠키)
  assert.equal(L.denied(null, S), true);
  assert.equal(L.untilFor('A', S), 1_000_000 + LOCK_LIMITS.unlockMs);
  tick(10 * 60_000);
  L.denied('A', S); L.untilFor('A', S); // 쓰는 동안 늘어나지 않는다 — 비밀번호를 넣은 때부터
  tick(10 * 60_000 - 1000);
  assert.equal(L.denied('A', S), false); // 19분 59초
  tick(1000);
  assert.equal(L.denied('A', S), true); // 20분
  await L.unlock('A', PW, S);
  L.relock('A', S);
  assert.equal(L.denied('A', S), true);
});

test('틀림 막기: 5번이면 5분 · 다음 막기는 10분(두 배, 최대 1시간) · 막힌 동안은 맞아도 거절 · 맞으면 처음으로 · 로그에 비밀번호 없음', async () => {
  const logs = [];
  const { L, tick } = mk({ log: (m) => logs.push(m) });
  await L.add(S, PW, PW);
  for (let i = 1; i < 5; i++) assert.deepEqual(await L.unlock('A', 'nope-nope', S), { wrong: true, left: 5 - i });
  assert.deepEqual(await L.unlock('A', 'nope-nope', S), { blocked: 300 });
  assert.deepEqual(await L.unlock('A', PW, S), { blocked: 300 });
  tick(300_001);
  for (let i = 0; i < 4; i++) await L.unlock('A', 'nope-nope', S);
  assert.deepEqual(await L.unlock('A', 'nope-nope', S), { blocked: 600 });
  tick(600_001);
  assert.deepEqual(await L.unlock('A', PW, S), { ok: true });
  assert.equal(L.status('A').left, 5);
  assert.ok(logs.length >= 10 && logs.every((m) => !m.includes('nope') && !m.includes(PW)));
});

test('빼기는 비밀번호 확인 뒤에만', async () => {
  const { L } = mk();
  await L.add(S, PW, PW);
  assert.deepEqual(await L.remove('Secret Work', 'nope-nope'), { wrong: true, left: 4 });
  assert.deepEqual(L.titles(), ['Secret Work']);
  assert.deepEqual(await L.remove('Secret Work', PW), { ok: true });
  assert.deepEqual(L.titles(), []);
});

test('밖으로 보내는 판: 잠긴 세션은 이름 · 상태 · CPU 만(대화 · 도구 · 승인 카드 · 변경 · 서브에이전트 · tmux 창 번호 없음), 메시지는 횟수만, 첫 프롬프트 글 없음', async () => {
  const { L } = mk();
  await L.add(S, PW, PW);
  const st = { sessions: [S, { key: 'claude:open', title: 'Open', lastPrompt: '보여도 됨' }], links: [{ from: 'claude:aaa', to: 'claude:open', count: 3, lastAt: 't', lastText: '비밀 메시지' }, { from: 'x', to: 'y', count: 1, lastText: 'ok' }], firstPrompts: [{ key: 'claude:aaa', title: 'Secret Work', text: '첫 비밀' }] };
  const v = L.view(st);
  const json = JSON.stringify(v.sessions[0]) + JSON.stringify(v.links[0]) + JSON.stringify(v.firstPrompts);
  for (const leak of ['비밀 계획', '답 내용', 'Bash', 'rm -rf', '작업 설명', '%3', '비밀 메시지', '첫 비밀']) assert.ok(!json.includes(leak), leak);
  assert.equal(v.sessions[0].locked, true);
  assert.equal(v.sessions[0].title, 'Secret Work');
  assert.equal(v.sessions[0].status, 'waiting');
  assert.deepEqual(v.sessions[0].load, S.load);
  assert.deepEqual(v.sessions[0].tmux, { locked: true });
  assert.equal(v.sessions[1].lastPrompt, '보여도 됨');
  assert.equal(v.links[0].count, 3);
  assert.equal(v.links[1].lastText, 'ok');
  assert.equal(redactSession(S).title, S.title); // 이름은 보이는 그대로(어느 세션이 잠겼는지 알아야 풀 수 있어서)
  assert.equal(st.sessions[0].lastPrompt, '비밀 계획'); // 원본(명령이 쓰는 latest)은 그대로
});

test('알림 · 초기화: 잠긴 세션 알림은 「잠긴 세션」(도구 이름 없음) · lock reset 은 파일째 지워 켜진 인스턴스도 0.5초 안에 풀림', async () => {
  const { L, file, tick } = mk();
  await L.add(S, PW, PW);
  await L.unlock('A', PW, S);
  const [n] = L.forNotify([S]);
  assert.equal(n.title, '잠긴 세션');
  assert.equal(n.waitingFor, null);
  assert.equal(resetLock(file), true);
  assert.equal(L.isLocked(S), true); // 파일 확인은 statMs(500ms) 에 한 번 — 그 안에서는 지난 판
  tick(500);
  assert.equal(L.isLocked(S), false); // 지나면 켜진 인스턴스도 풀림
  assert.equal(L.status('A').hasPassword, false);
  assert.equal(L.unlocked('A'), false);
  assert.equal(resetLock(file), false);
  assert.match(browserId('abc'), /^[a-f0-9]{64}$/);
  assert.equal(browserId(''), null);
});

test('터미널 초기화 `agent-dashboard lock reset`: 임시 홈의 lock.json 을 지우고 안내 · reset 없으면 안내 후 코드 1', async () => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const home = tmpDir('ad-lockcli-');
  const data = path.join(home, '.agent-dashboard');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(data, 'lock.json'), '{"v":1}', { mode: 0o600 });
  const env = { ...process.env, DASHBOARD_TEST: '1', DASHBOARD_HOME: home, LANG: 'ko_KR.UTF-8' };
  const bin = new URL('../bin/agent-dashboard.mjs', import.meta.url).pathname;
  assert.match(execFileSync(process.execPath, [bin, 'lock', 'reset'], { env, encoding: 'utf8' }), /세션 잠금을 초기화했어요/);
  assert.equal(fs.existsSync(path.join(data, 'lock.json')), false);
  assert.match(execFileSync(process.execPath, [bin, 'lock', 'reset'], { env, encoding: 'utf8' }), /지울 세션 잠금이 없어요/);
  const bad = spawnSync(process.execPath, [bin, 'lock'], { env, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /lock 다음에 reset/);
});

test('SSE 틱: 2초마다 보내는 조각도 밖으로 보내는 판(view)으로 — 잠긴 세션 내용은 새 탭 첫 상태 · 틱 어디에도 없다', async () => {
  const { createLiveFeed } = await import('../lib/live-feed.mjs');
  const { L } = mk();
  await L.add(S, PW, PW);
  let n = 0;
  const feed = createLiveFeed({ buildState: async () => ({ host: 'h', home: '/h', tools: [], models: [], sessions: [{ ...S, lastText: `답 내용 ${n++}` }], links: [], usage: null, restore: [], firstPrompts: [] }), view: L.view, scanMs: 60_000 });
  const writes = [];
  const res = { writeHead() {}, write: (w) => writes.push(w) };
  const req = { headers: {}, url: '/events', on() {} };
  await feed.openEvents(req, res);
  await feed.start();
  feed.invalidate();
  await new Promise((r) => setTimeout(r, 0));
  feed.stop();
  assert.ok(writes.length >= 2, String(writes.length));
  for (const w of writes) for (const leak of ['비밀 계획', '답 내용', 'rm -rf', '%3']) assert.ok(!w.includes(leak), `${leak} 가 SSE 에: ${w.slice(0, 200)}`);
  assert.equal(feed.latest().sessions[0].lastPrompt, '비밀 계획'); // 명령이 쓰는 latest 는 그대로
});

test('동시 요청(보안 검토 2): 틀린 비밀번호 200개를 한꺼번에 — 한 줄로 서서 5번만 견주고 나머지는 막힘 · 막힌 뒤 줄 선 맞는 비밀번호도 거절', async () => {
  const { L } = mk();
  await L.add(S, PW, PW);
  const all = await Promise.all([...Array.from({ length: 200 }, () => L.unlock('A', 'nope-nope', S)), L.unlock('A', PW, S)]);
  const wrong = all.filter((r) => r.wrong).length, blocked = all.filter((r) => r.blocked).length;
  assert.equal(wrong, 4);
  assert.equal(blocked, 197);
  assert.deepEqual(all.at(-1), { blocked: 300 }); // 맞는 것도 막힘 뒤라 거절
  assert.equal(L.unlocked('A'), false);
});

test('동시 요청: 한 줄로 서서 비밀번호 비교(scrypt)는 막히기 전 5번뿐 — 병렬 추측이 저마다 비교되지 않는다', async () => {
  const crypto = await import('node:crypto');
  let n = 0;
  const kdf = (pw, salt, p) => { n++; return new Promise((r, j) => crypto.scrypt(String(pw), salt, p.keylen, { N: p.N, r: p.r, p: p.p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? j(e) : r(k)))); };
  const { L } = mk({ kdf });
  await L.add(S, PW, PW);
  n = 0;
  await Promise.all(Array.from({ length: 200 }, () => L.unlock('A', 'nope-nope', S)));
  assert.equal(n, 5);
});

test('겹친 잠그기(보안 검토 6): 처음 잠그기 둘이 겹쳐도 둘 다 남고 비밀번호는 하나 · 이름 비교는 NFC + 앞뒤 공백 · 원래 key 는 밀려나지 않음(7) · 비밀번호 200자 상한은 잠그기 · 빼기에도(8)', async () => {
  const { L, file } = mk();
  const [a, b] = await Promise.all([L.add(S, PW, PW), L.add({ key: 'claude:bbb', title: 'Other' }, PW, PW)]);
  assert.deepEqual([a, b], [{ ok: true }, { ok: true }]);
  assert.deepEqual(L.titles().sort(), ['Other', 'Secret Work']);
  assert.equal(L.isLocked({ key: 'claude:zz', title: '  Secret Work ' }), true);
  assert.equal(L.isLocked({ key: 'claude:zz2', title: 'secret work' }), false); // 대소문자는 그대로
  const cafe1 = 'Cafe\u0301', cafe2 = 'Caf\u00e9';
  await L.add({ key: 'claude:c', title: cafe1 }, PW);
  assert.equal(L.isLocked({ key: 'claude:c2', title: cafe2 }), true);
  for (let i = 0; i < 70; i++) L.isLocked({ key: `claude:learn${i}`, title: 'Secret Work' });
  const e = JSON.parse(fs.readFileSync(file, 'utf8')).locked.find((x) => x.title === 'Secret Work');
  assert.deepEqual(e.keys, ['claude:aaa']);
  assert.equal(e.learned.length, 50);
  assert.equal(L.isLocked({ key: 'claude:aaa', title: '이름 바뀜' }), true);
  const long = 'x'.repeat(201);
  assert.deepEqual(await L.add({ key: 'claude:d', title: 'D' }, long), { error: 'bad' });
  assert.deepEqual(await L.remove('Other', long), { error: 'bad' });
  assert.equal(L.status('A').left, 5); // 길이 초과는 틀림으로 세지 않음
});

test('세션마다 따로 풀기: A 를 풀어도 B 는 잠긴 채 · 같은 항목의 다른 key(다시 켠 같은 세션)는 같이 풀림 · relock A 는 A 만 · 모두 잠그기 · 잠긴 세션이 아니면 풀기 거절 · 다른 브라우저는 모두 잠김', async () => {
  const { L } = mk();
  const B2 = { key: 'claude:bbb', title: 'Other Work' };
  await L.add(S, PW, PW);
  await L.add(B2, PW);
  assert.deepEqual(await L.unlock('A', PW, S), { ok: true });
  assert.equal(L.denied('A', S), false);
  assert.equal(L.denied('A', B2), true); // 다른 잠긴 세션은 그대로
  assert.equal(L.denied('A', { key: 'claude:aaa-again', title: 'Secret Work' }), false); // 같은 항목(이름으로 잡힌 새 key)
  assert.equal(L.denied('Z', S), true); // 다른 브라우저
  await L.unlock('A', PW, B2);
  L.relock('A', S);
  assert.deepEqual([L.denied('A', S), L.denied('A', B2)], [true, false]); // A 만 다시 잠김
  L.relockAll('A');
  assert.equal(L.denied('A', B2), true);
  assert.deepEqual(await L.unlock('A', PW, { key: 'claude:public', title: 'Public' }), { error: 'session' }); // 잠긴 세션이 아니면 — 비밀번호를 견주지도 않음
  assert.equal(L.status('A').left, 5);
});

test('항목 찾기(보안 검토 M1): B 를 잠깐 A 이름으로 바꿨다 되돌려도 B 를 풀면 A 는 잠긴 채 · 다른 항목에 있는 key 는 배우지 않음 · 이름이 더는 안 맞는 learned key 는 지움', async () => {
  const { L, file } = mk();
  const A = { key: 'claude:ka', title: 'A' }, B = { key: 'claude:kb', title: 'B' };
  await L.add(A, PW, PW);
  await L.add(B, PW);
  assert.equal(L.isLocked({ key: 'claude:kb', title: 'A' }), true); // B 가 잠깐 A 이름
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(j.locked.map((e) => e.learned), [[], []]); // kb 는 B 항목 keys 에 있으니 A 에 배우지 않음
  assert.deepEqual(await L.unlock('X', PW, B), { ok: true });
  assert.deepEqual([L.denied('X', A), L.denied('X', B)], [true, false]); // B 만 풀림
  // 이름으로 배운 key 가 다른 이름으로 바뀌면 지운다
  assert.equal(L.isLocked({ key: 'claude:kx', title: 'A' }), true); // A 이름으로 새 key 배움
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).locked[0].learned, ['claude:kx']);
  assert.equal(L.isLocked({ key: 'claude:kx', title: 'Unrelated' }), false); // 이름이 바뀜 → 지우고 잠김 아님
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).locked[0].learned, []);
  assert.equal(L.isLocked({ key: 'claude:kx' }), false); // 이름을 모르는 옛 기록도 이제 안 잡힘
});

test('비밀번호 확인을 기다리는 사이 다시 잠그면(보안 검토 L5) 그 풀기는 적용하지 않는다 — 하나 · 전부 모두', async () => {
  let release;
  const gate = () => new Promise((r) => (release = r));
  let slow = false;
  const real = (await import('node:crypto')).default;
  const { L } = mk({ kdf: async (pw, salt, p) => { if (slow) await gate(); return new Promise((res, rej) => real.scrypt(String(pw), salt, p.keylen, { N: p.N, r: p.r, p: p.p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k)))); } });
  await L.add(S, PW, PW);
  for (const relock of [() => L.relock('A', S), () => L.relockAll('A')]) {
    slow = true;
    const p = L.unlock('A', PW, S);
    await new Promise((r) => setTimeout(r, 20));
    relock();
    release();
    assert.deepEqual(await p, { ok: true }); // 비밀번호는 맞았지만
    assert.equal(L.denied('A', S), true); // 다시 잠근 게 이김
    slow = false;
  }
});

test('이름 바꾸기(renamed): 이름으로 잡힌 세션(learned)도 새 이름을 따라 잠긴 채 · 풀림은 이어지고 만료되면 다시 잠김 · 다시 켜면 새 이름으로', async () => {
  const { L, file, tick } = mk();
  await L.add(S, PW, PW);
  const s2 = { key: 'claude:new', title: 'Secret Work' }; // 다시 켜 key 가 바뀐 같은 세션(이름으로 잡혀 learned)
  assert.equal(L.isLocked(s2), true);
  assert.deepEqual(await L.unlock('b', PW, s2), { ok: true });
  assert.equal(L.renamed(s2, '  새 이름 '), true);
  const after = { key: 'claude:new', title: '새 이름' };
  assert.equal(L.isLocked(after), true); // 이름이 달라져도 learned 에서 지워지지 않음
  assert.equal(L.denied('b', after), false); // 풀림 표식도 새 이름으로 옮겨 이어짐
  assert.equal(L.denied('other', after), true);
  tick(LOCK_LIMITS.unlockMs + 1);
  assert.equal(L.denied('b', after), true); // 만료 → 다시 잠김
  assert.equal(L.isLocked({ key: 'claude:third', title: '새 이름' }), true); // 또 다시 켜도 새 이름으로 잡힘
  assert.equal(L.isLocked({ key: 'claude:zzz', title: 'Secret Work' }), false); // 옛 이름은 더는 잠금 기준이 아님
  const e = JSON.parse(fs.readFileSync(file, 'utf8')).locked[0];
  assert.equal(e.title, '새 이름');
  assert.ok(e.keys.includes('claude:aaa') && e.keys.includes('claude:new'));
  assert.equal(L.renamed({ key: 'claude:free', title: 'Public' }, 'x'), false); // 잠기지 않은 세션은 그대로
});

test('이름 바꾸기(renamed): 새 이름을 다른 잠금 항목이 쓰면 항목 이름은 그대로 두고 key 만 고정', async () => {
  const { L, file } = mk();
  await L.add(S, PW, PW);
  await L.add({ key: 'claude:b', title: 'B' }, PW);
  assert.equal(L.renamed(S, 'B'), true);
  const titles = JSON.parse(fs.readFileSync(file, 'utf8')).locked.map((e) => e.title);
  assert.deepEqual(titles, ['Secret Work', 'B']);
  assert.equal(L.isLocked({ key: 'claude:aaa', title: 'B' }), true);
});

test('오래 켜 두어도: 만료된 풀림 표식은 다음 풀기 때 지우고, 다시 잠그기 횟수는 브라우저 200개까지', async () => {
  const { L, tick } = mk();
  await L.add(S, PW, PW);
  for (let i = 0; i < 5; i++) assert.deepEqual(await L.unlock(`b${i}`, PW, S), { ok: true });
  assert.equal(L.sizes().unlocks, 5);
  tick(LOCK_LIMITS.unlockMs + 1);
  await L.unlock('new', PW, S);
  assert.equal(L.sizes().unlocks, 1); // 만료된 5개는 빠지고 새 것만
  for (let i = 0; i < 250; i++) L.relock(`r${i}`, S);
  assert.equal(L.sizes().relockGen, 200);
});

// ── 잠금 파일이 있는데 읽지 못할 때(2026-12-29): 「잠금 없음」으로 보지 않는다
const goodFile = async () => { const m = mk(); await m.L.add(S, PW, PW); return fs.readFileSync(m.file, 'utf8'); };
const bad = (text, change) => { const d = JSON.parse(text); change(d); return JSON.stringify(d); };
const BROKEN = {
  '깨진 JSON': (t) => t.slice(0, 40), '빈 파일': () => '', '다른 판(v)': (t) => bad(t, (d) => (d.v = 2)), 'null': () => 'null',
  'locked 가 배열이 아님': (t) => bad(t, (d) => (d.locked = {})), 'keys 가 없음': (t) => bad(t, (d) => delete d.locked[0].keys), 'locked 가 없음': (t) => bad(t, (d) => delete d.locked),
  'fails 가 없음': (t) => bad(t, (d) => delete d.fails), 'fails 숫자 아님': (t) => bad(t, (d) => (d.fails.until = 'x')), '비밀번호가 없는데 잠긴 것이 있음': (t) => bad(t, (d) => (d.pass = null)),
};
const OTHER = { ...S, key: 'claude:other', title: '아무 세션' };

test('켤 때부터 잠금 파일을 못 읽으면: 모든 세션이 잠긴 것으로 · 어떤 동작도 파일을 덮지 않음 · 로그는 한 번, 내용 없이', async () => {
  const text = await goodFile();
  for (const [name, make] of [...Object.entries(BROKEN), ['권한 없음', null]]) {
    const logs = [], { L, file, tick } = mk({ log: (m) => logs.push(m) });
    const raw = make ? make(text) : text;
    fs.writeFileSync(file, raw, { mode: 0o600 });
    if (!make) fs.chmodSync(file, 0);
    assert.deepEqual([L.isLocked(OTHER), L.denied('b', OTHER), L.untilFor('b', OTHER)], [true, true, 0], name);
    const v = JSON.stringify(L.view({ sessions: [S, OTHER], links: [] }));
    for (const leak of ['비밀 계획', '답 내용', 'rm -rf']) assert.ok(!v.includes(leak), `${name}: ${leak}`);
    assert.equal(L.forNotify([OTHER])[0].title, '잠긴 세션', name);
    for (const r of [await L.unlock('b', PW, S), await L.add(OTHER, PW, PW), await L.remove('Secret Work', PW)]) assert.deepEqual(r, { error: 'broken' }, name);
    tick(5000);
    L.isLocked(S); L.renamed(S, '새 이름');
    if (!make) fs.chmodSync(file, 0o600);
    assert.equal(fs.readFileSync(file, 'utf8'), raw, name);
    assert.equal(logs.length, 1, name);
    assert.match(logs[0], /^잠금 파일을 읽지 못했어요/);
    // 고치면 다시 켜지 않아도 돌아온다
    fs.writeFileSync(file, text);
    tick(1000);
    assert.deepEqual([L.isLocked(S), L.isLocked(OTHER)], [true, false], name);
    assert.deepEqual(await L.unlock('b', PW, S), { ok: true }, name);
  }
});

test('켜져 있던 중에 망가지면: 읽어 둔 내용을 그대로 — 풀어 둔 것과 만료도 그대로, 파일은 덮지 않음, 고치거나 초기화하면 돌아온다', async () => {
  const { L, file, tick } = mk();
  await L.add(S, PW, PW);
  const text = fs.readFileSync(file, 'utf8');
  await L.unlock('b', PW, S);
  fs.writeFileSync(file, '{깨짐');
  // statMs 안이라 아직 모를 때의 저장(이름으로 새 key 를 배움 · 틀린 횟수)도 덮지 않는다
  assert.equal(L.isLocked({ key: 'claude:new', title: 'Secret Work' }), true);
  assert.equal((await L.unlock('c', 'wrong-password', S)).wrong, true);
  tick(1000);
  assert.deepEqual([L.isLocked(S), L.isLocked(OTHER), L.denied('b', S), L.denied('c', S)], [true, false, false, true]);
  assert.deepEqual(await L.add(OTHER, PW, PW), { error: 'broken' });
  assert.deepEqual(await L.remove('Secret Work', PW), { error: 'broken' });
  assert.equal(L.renamed(S, '새 이름'), 'broken'); // 부른 쪽(commands.mjs)이 이름을 바꾸지 않는다
  assert.equal(L.renamed(OTHER, '새 이름'), false); // 잠기지 않은 세션은 그대로 바꿀 수 있다
  assert.deepEqual(await L.unlock('c', PW, S), { ok: true }); // 비밀번호를 아니 풀기는 된다(파일에 적지 않을 뿐)
  assert.equal(fs.readFileSync(file, 'utf8'), '{깨짐');
  tick(LOCK_LIMITS.unlockMs);
  assert.equal(L.denied('b', S), true); // 만료도 그대로
  fs.writeFileSync(file, text);
  tick(1000);
  assert.deepEqual(await L.add(OTHER, PW), { ok: true });
  fs.writeFileSync(file, '');
  tick(1000);
  assert.equal(L.isLocked(S), true);
  resetLock(file);
  tick(1000);
  assert.deepEqual([L.isLocked(S), L.status('b').hasPassword], [false, false]);
});

test('초기화 직후(파일 확인 간격 안)의 저장이 지운 목록을 되살리지 않는다', async () => {
  const { L, file } = mk();
  await L.add(S, PW, PW);
  resetLock(file);
  L.isLocked({ key: 'claude:new', title: 'Secret Work' }); // 새 key 를 배우며 저장하려 한다
  assert.equal(fs.existsSync(file), false);
  assert.equal(L.isLocked(S), false);
});

test('예전 판이 쓴 파일(learned 없음)은 망가진 것이 아니다', async () => {
  const { L, file } = mk();
  fs.writeFileSync(file, bad(await goodFile(), (d) => delete d.locked[0].learned));
  assert.deepEqual([L.isLocked(S), L.isLocked(OTHER)], [true, false]);
});
