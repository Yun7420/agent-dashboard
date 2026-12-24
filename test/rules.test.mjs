// 「이 세션이 읽는 규칙」: 기록 읽기(adapters/claude/rules.mjs) · 문서 규칙 어림 · 항목(lib/rules.mjs) · 입구(lib/rules-api.mjs) — 모두 임시 폴더 · 지어낸 파일
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { readRules } from '../adapters/claude/rules.mjs';
import { formatIssues, clearFormatIssues } from '../adapters/claude/format.mjs';
import { estimateRules, ruleItems } from '../lib/rules.mjs';
import { createRulesApi } from '../lib/rules-api.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const line = (o) => `${JSON.stringify({ timestamp: '2026-12-08T01:00:00.000Z', ...o })}\n`;
const instr = (files) => line({ type: 'attachment', attachment: { type: 'instructions', files } });
const nested = (p, content) => line({ type: 'attachment', attachment: { type: 'nested_memory', path: p, content, displayPath: p } });
const user = (text) => line({ type: 'user', message: { role: 'user', content: text } });
const stat = (file) => ({ file, size: fs.statSync(file).size });

test('기록 읽기: 마지막 instructions(멀리 앞에 있어도 거꾸로 찾음) · 그 뒤 열면서 읽은 것 · 다시 읽으면 새로 · 새 줄만 · 모양이 다르면 환경 점검에', async () => {
  const dir = tmpDir('ad-rules-rec-');
  const file = path.join(dir, 's.jsonl');
  fs.writeFileSync(file, instr([{ path: '/old/CLAUDE.md', type: 'Project', content: '옛' }]) + user('a')
    + instr([{ path: '/h/.claude/CLAUDE.md', type: 'User', content: 'x'.repeat(30) }, { path: '/w/app/CLAUDE.md', type: 'Project', content: 'y'.repeat(900) }])
    + nested('/w/app/src/CLAUDE.md', 'z'.repeat(60)) + nested('/w/app/src/CLAUDE.md', 'z'.repeat(60))
    + user('b'.repeat(3 * 1024 * 1024))); // 3MB 뒤에 있어도(1MB 씩 거꾸로)
  const r = await readRules(stat(file));
  assert.deepEqual(r.files, [{ path: '/h/.claude/CLAUDE.md', type: 'User', chars: 30 }, { path: '/w/app/CLAUDE.md', type: 'Project', chars: 900 }]);
  assert.deepEqual(r.nested, [{ path: '/w/app/src/CLAUDE.md', type: 'Nested', chars: 60 }], '같은 파일은 한 번');
  assert.equal(r.at, Date.parse('2026-12-08T01:00:00.000Z'));
  assert.doesNotMatch(JSON.stringify(r), /xxxx|yyyy/, '내용은 들고 있지 않다');
  fs.appendFileSync(file, nested('/w/app/lib/CLAUDE.md', 'q'));
  assert.equal((await readRules(stat(file))).nested.length, 2, '새로 붙은 줄만 더 읽는다');
  fs.appendFileSync(file, instr([{ path: '/w/app/CLAUDE.md', type: 'Project', content: 'new' }]));
  const again = await readRules(stat(file));
  assert.deepEqual([again.files.length, again.nested.length], [1, 0], '자동 요약 뒤 다시 읽으면 열면서 읽은 것도 새로');
  clearFormatIssues();
  fs.appendFileSync(file, line({ type: 'attachment', attachment: { type: 'instructions', files: [{ name: 'x' }] } }));
  await readRules(stat(file));
  assert.deepEqual(formatIssues().records, ['instructions 기록의 files 모양이 다름']);
  const none = path.join(dir, 'none.jsonl');
  fs.writeFileSync(none, user('기록 없음'));
  assert.equal((await readRules(stat(none))).files, null, '기록이 없으면 null(화면은 어림)');
});

test('문서 규칙 어림: 나 · 나 규칙(paths 없는 것만) · 위 폴더 CLAUDE.md · CLAUDE.local.md · .claude/CLAUDE.md · @가져오기 4단계(코드 블록 빼고) · 홈 위는 안 감 · 기억', () => {
  const root = tmpDir('ad-rules-est-');
  const home = path.join(root, 'home'), claudeDir = path.join(home, '.claude'), app = path.join(home, 'work', 'app');
  const w = (p, text = '규칙') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
  w(path.join(root, 'CLAUDE.md')); // 홈 위 — 어림은 홈에서 멈춘다
  const u = w(path.join(claudeDir, 'CLAUDE.md'));
  const ur = w(path.join(claudeDir, 'rules', 'a.md'));
  w(path.join(claudeDir, 'rules', 'b.md'), '---\npaths: ["src/**"]\n---\n열 때만');
  const top = w(path.join(home, 'work', 'CLAUDE.md'));
  const p = w(path.join(app, 'CLAUDE.md'), '규칙 @docs/a.md\n```\n@docs/nope.md\n```\n`@docs/nope2.md`');
  const loc = w(path.join(app, 'CLAUDE.local.md'));
  const dot = w(path.join(app, '.claude', 'CLAUDE.md'));
  const i1 = w(path.join(app, 'docs', 'a.md'), '@b.md'), i2 = w(path.join(app, 'docs', 'b.md'), '@c.md'), i3 = w(path.join(app, 'docs', 'c.md'), '@d.md'), i4 = w(path.join(app, 'docs', 'd.md'), '@e.md');
  w(path.join(app, 'docs', 'e.md')); // 5단계 — 안 읽음
  w(path.join(app, 'docs', 'nope.md'));
  const mem = w(path.join(claudeDir, 'projects', app.replace(/[^a-zA-Z0-9]/g, '-'), 'memory', 'MEMORY.md'));
  const got = estimateRules(app, { home, claudeDir, platform: 'none' });
  assert.deepEqual(got.map((x) => [x.path, x.type]), [[u, 'User'], [ur, 'User'], [top, 'Project'], [p, 'Project'], [i1, 'Project'], [i2, 'Project'], [i3, 'Project'], [i4, 'Project'], [loc, 'Project'], [dot, 'Project'], [mem, 'AutoMem']]);
  // CLAUDE.md 가 하나도 없으면 AGENTS.md
  const solo = path.join(home, 'solo');
  const ag = w(path.join(solo, 'AGENTS.md'));
  fs.rmSync(path.join(home, 'work', 'CLAUDE.md'));
  assert.ok(estimateRules(solo, { home, claudeDir, platform: 'none' }).some((x) => x.path === ag));
});

test('항목: 종류 · 켤 때/열면서 · 토큰 어림(글자 ÷ 3) · 읽은 뒤 바뀜(고친 때 > 기록 시각) · 없어짐', () => {
  const dir = tmpDir('ad-rules-items-');
  const a = path.join(dir, 'CLAUDE.md'), b = path.join(dir, 'sub', 'CLAUDE.md');
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'y');
  const at = fs.statSync(a).mtimeMs - 1000;
  const items = ruleItems({ files: [{ path: a, type: 'Project', chars: 300 }, { path: path.join(dir, 'gone.md'), type: 'AutoMem', chars: 9 }], nested: [{ path: b, type: 'Nested', chars: 30 }], at });
  assert.deepEqual(items.map((x) => [x.i, x.kind, x.when, x.tokens, x.changed, x.missing]), [[0, 'project', 'start', 100, true, false], [1, 'memory', 'start', 3, false, true], [2, 'nested', 'opened', 10, true, false]]);
});

const fakeRes = () => { const r = { code: null, body: '' }; r.writeHead = (c) => { r.code = c; return r; }; r.end = (x) => { r.body = x ?? ''; return r; }; r.destroy = () => {}; return r; };
const post = (body) => { const req = new PassThrough(); req.method = 'POST'; req.end(JSON.stringify(body)); return req; };
async function call(api, url, req = { method: 'GET' }) {
  const res = fakeRes();
  await api.route(req, res, new URL(`http://localhost${url}`));
  let json = null; try { json = JSON.parse(res.body); } catch {}
  return { code: res.code, json, text: res.body };
}
test('입구: 기록 목록(내용 없이 · 같이 읽는 세션 계산 없음 — 12-11) · 기록 없는 세션은 어림 · 열기는 목록 번호 · 홈 안 보통 파일만 · 앱은 표에 있는 것만', async () => {
  const home = tmpDir('ad-rules-api-');
  const f = path.join(home, 'w', 'CLAUDE.md'), out = path.join(tmpDir('ad-rules-out-'), 'secret.md'), link = path.join(home, 'w', 'link.md');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '비밀 규칙 본문'); fs.writeFileSync(out, '홈 밖'); fs.symlinkSync(out, link);
  const rec = (files) => ({ files: files.map((p) => ({ path: p, type: 'Project', chars: 7 })), nested: [], at: 0 });
  const recs = { a: rec([f, link]), b: rec([f]), c: rec([f]), d: rec([f]) };
  const read = [];
  const adapter = { id: 'claude', scan: async () => Object.keys(recs).map((id) => ({ id })), rules: async (s) => (read.push(s.id), recs[s.id]) };
  const sessions = [{ key: 'claude:a', title: 'A', tool: 'claude', status: 'idle' }, { key: 'claude:b', title: 'B', tool: 'claude', status: 'idle' }, { key: 'claude:c', title: '잠긴 C', tool: 'claude', status: 'idle' }, { key: 'claude:d', title: '끝난 D', tool: 'claude', status: 'ended' }, { key: 'claude:e', title: 'E', tool: 'claude', status: 'idle', cwd: path.join(home, 'w') }];
  const opened = [];
  const api = createRulesApi({ demo: false, adapters: [adapter], sessions: () => sessions, isLocked: (s) => s.key === 'claude:c', openFile: async (file, app) => opened.push([file, app]), home, claudeDir: path.join(home, '.claude') });
  const r = await call(api, '/api/rules?key=claude:a');
  assert.equal(r.json.source, 'record');
  assert.equal('shared' in r.json.items[0], false);
  assert.deepEqual(read, ['a'], '다른 세션 목록은 읽지 않는다(같이 읽는 세션은 뺐다)');
  assert.doesNotMatch(r.text, /비밀 규칙 본문/);
  assert.equal((await call(api, '/api/rules?key=claude:e')).json.source, 'estimate');
  assert.equal((await call(api, '/api/rules?key=claude:zz')).code, 404);
  const codex = createRulesApi({ demo: false, adapters: [{ id: 'codex', scan: async () => [] }], sessions: () => [{ key: 'codex:x', tool: 'codex', title: 'X', cwd: path.join(home, 'w') }], openFile: async () => {}, home });
  assert.deepEqual((await call(codex, '/api/rules?key=codex:x')).json, { source: 'unsupported', at: null, items: [] }, 'Claude 규칙 어림을 다른 도구에 쓰지 않는다');
  assert.equal((await call(api, '/api/rules/open?key=claude:a', post({ i: 0, app: 'vscode' }))).code, 200);
  assert.deepEqual(opened, [[fs.realpathSync(f), 'vscode']]);
  assert.equal((await call(api, '/api/rules/open?key=claude:a', post({ i: 1, app: 'vscode' }))).code, 400, '홈 밖을 가리키는 링크는 거절');
  assert.equal((await call(api, '/api/rules/open?key=claude:a', post({ i: 9, app: 'vscode' }))).code, 400, '목록 밖 번호');
  for (const bad of [{ i: 0, app: 'Terminal' }, { i: '0', app: 'vscode' }, { path: f, app: 'vscode' }]) assert.equal((await call(api, '/api/rules/open?key=claude:a', post(bad))).code, 400, JSON.stringify(bad));
  assert.equal(opened.length, 1);
  assert.equal((await call(api, '/api/rules?key=claude:a', post({}))).code, 404, 'GET 경로에 POST 는 없는 주소');
});

test('앞부분 보기 /api/rules/peek: 번호만 받음 · 목록 밖 번호 · 링크로 홈 밖 거절 · 앞 64KB · 40줄 · 비밀 꼴 가림', async () => {
  const home = tmpDir('ad-rules-peek-');
  const f = path.join(home, 'w', 'CLAUDE.md'), big = path.join(home, 'w', 'big.md'), out = path.join(tmpDir('ad-rules-peek-out-'), 'secret.md'), link = path.join(home, 'w', 'link.md');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, ['# 규칙', 'API_TOKEN=abcd1234efgh', 'password: hunter22', 'key sk-proj-abcdefghijklmnopqrstuvwx', '-----BEGIN OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAA', '-----END OPENSSH PRIVATE KEY-----', '보통 줄'].join('\n'));
  fs.writeFileSync(big, Array.from({ length: 5000 }, (_, i) => `줄 ${i}`).join('\n'));
  fs.writeFileSync(out, '홈 밖 비밀'); fs.symlinkSync(out, link);
  const recs = { a: { files: [f, link, big].map((p) => ({ path: p, type: 'Project', chars: 7 })), nested: [], at: 0 } };
  const api = createRulesApi({ demo: false, adapters: [{ id: 'claude', scan: async () => [{ id: 'a' }], rules: async (x) => recs[x.id] }], sessions: () => [{ key: 'claude:a', title: 'A', tool: 'claude', status: 'idle' }], openFile: async () => {}, home, claudeDir: path.join(home, '.claude') });
  const r = await call(api, '/api/rules/peek?key=claude:a', post({ i: 0 }));
  assert.equal(r.code, 200);
  assert.deepEqual(r.json.lines, ['# 규칙', 'API_TOKEN=••••', 'password: ••••', 'key ••••', '-----BEGIN OPENSSH PRIVATE KEY----- ••••', '••••', '-----END OPENSSH PRIVATE KEY-----', '보통 줄']);
  assert.equal(r.json.more, false);
  assert.doesNotMatch(r.text, /abcd1234efgh|hunter22|sk-proj|b3BlbnNzaC1r/);
  const b = await call(api, '/api/rules/peek?key=claude:a', post({ i: 2 }));
  assert.deepEqual([b.json.lines.length, b.json.lines[39], b.json.more], [40, '줄 39', true], '40줄까지 · 뒤에 더 있음');
  assert.equal((await call(api, '/api/rules/peek?key=claude:a', post({ i: 1 }))).code, 400, '홈 밖을 가리키는 링크는 거절');
  assert.equal((await call(api, '/api/rules/peek?key=claude:a', post({ i: 9 }))).code, 400, '목록 밖 번호');
  for (const bad of [{ i: '0' }, { i: -1 }, { path: f }, { i: 0.5 }]) assert.equal((await call(api, '/api/rules/peek?key=claude:a', post(bad))).code, 400, JSON.stringify(bad));
  assert.equal((await call(api, '/api/rules/peek?key=claude:zz', post({ i: 0 }))).code, 404);
  assert.equal((await call(api, '/api/rules/peek?key=claude:a')).code, 404, 'GET 은 없는 주소');
});

test('묶음 /api/rules/map: 끝난 · 잠긴 세션은 빼고 계산(그 key · 그 세션만 읽는 파일이 한 글자도 없음 — 이름으로 잠근 것도) · 풀면 나옴 · 나 파일은 한 번 · 폴더 안 / 밖 · 기억 바뀜 · 내용 없음', async () => {
  const home = tmpDir('ad-rules-map-');
  const w = (p, text = '규칙 본문 비밀') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
  const user = w(path.join(home, '.claude', 'CLAUDE.md')), up = w(path.join(home, 'work', 'CLAUDE.md'));
  const appA = w(path.join(home, 'work', 'a', 'CLAUDE.md')), secretOnly = w(path.join(home, 'work', 'hidden-proj', 'CLAUDE.md'));
  const mem = w(path.join(home, '.claude', 'projects', 'x', 'memory', 'MEMORY.md'));
  const f = (p, type, chars = 30) => ({ path: p, type, chars });
  const recs = {
    a: { files: [f(user, 'User'), f(up, 'Project'), f(appA, 'Project', 300), f(mem, 'AutoMem')], nested: [], at: 0 },
    s: { files: [f(user, 'User'), f(up, 'Project'), f(secretOnly, 'Project')], nested: [], at: 0 },
    n: { files: [f(user, 'User'), f(secretOnly, 'Project')], nested: [], at: 0 },
    e: { files: [f(secretOnly, 'Project')], nested: [], at: 0 },
  };
  const adapter = { id: 'claude', scan: async () => Object.keys(recs).map((id) => ({ id })), rules: async (s) => recs[s.id] };
  const sessions = [
    { key: 'claude:a', title: 'A', tool: 'claude', status: 'idle', cwd: path.join(home, 'work', 'a') },
    { key: 'claude:s', title: 'S', tool: 'claude', status: 'idle', cwd: path.join(home, 'work', 'hidden-proj') },
    { key: 'claude:n', title: '이름으로 잠근 세션', tool: 'claude', status: 'idle', cwd: path.join(home, 'work', 'hidden-proj') },
    { key: 'claude:e', title: 'E', tool: 'claude', status: 'ended', cwd: path.join(home, 'work', 'hidden-proj') },
  ];
  let locked = new Set(['claude:s']);
  let clock = 0;
  const api = createRulesApi({ demo: false, adapters: [adapter], sessions: () => sessions, isLocked: (s) => locked.has(s.key) || s.title === '이름으로 잠근 세션', openFile: async () => {}, home, claudeDir: path.join(home, '.claude'), now: () => clock });
  const r = await call(api, '/api/rules/map');
  assert.equal(r.code, 200);
  assert.deepEqual(r.json.sessions.map((x) => x.key), ['claude:a'], '끝난 세션 · 잠긴 세션(key · 이름) 빠짐');
  assert.doesNotMatch(r.text, /claude:s|claude:n|claude:e|hidden-proj|이름으로|규칙 본문/, '잠긴 세션 몫 · 파일 내용은 한 글자도 없다');
  assert.equal(r.json.user.length, 1);
  const a = r.json.sessions[0];
  assert.deepEqual([a.own.map((x) => [path.basename(path.dirname(x.path)), x.tokens]), a.memory], [[['a', 100]], { tokens: 10, changed: false }], '폴더 안 파일만 own(토큰 어림) — 위 폴더 파일은 섞이지 않는다 · 기억');
  locked = new Set();
  clock += 20_000; // 앞 결과 간직 시간(10초)이 지나고, 세션 묶음도 달라졌다
  const open = await call(api, '/api/rules/map?');
  assert.deepEqual(open.json.sessions.map((x) => x.key), ['claude:a', 'claude:s'], '풀면 나옴(이름으로 잠근 것은 그대로 빠짐)');
  assert.match(open.text, /hidden-proj/);
  assert.equal((await call(api, '/api/rules/map', post({}))).code, 404, 'GET 만');
});
