// 세션 잠금이 4545 서버에서 막는 길(lib/lock-api.mjs · server.mjs) — 데모 서버(임시 홈)로 처음부터 끝까지:
// 잠그기 → SSE 에 내용 없음 · key 경로 423 · 명령 423 · 폴더 열기 423 · 검색 · 오늘 한 일에서 빠짐
// → 이 브라우저만 풀면 정상(다른 브라우저는 그대로 423) → 지금 잠그기 → 다시 423
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { startServer, demoEnv } from './_helpers/server.mjs';
import { request, loginHeaders, firstEvent, openLink } from './_helpers/http.mjs';
import { tmpDir } from './_helpers/tmp.mjs';
import { KEYED_PATHS } from '../lib/lock-api.mjs';
import { EN_LOCK } from '../lib/i18n-en-lock.mjs';

const PORT = 4684;
const home = tmpDir('ad-lockgate-');
const KEY = 'claude:demo-fe', TITLE = 'Frontend Manager';
const PW = 'lock-pass-123';
let srv, A, B;
const links = new Map(); // 로그인 → 그 상태 연결의 번호(터미널 경로가 본문에 단다)
const json = (o) => JSON.stringify(o);
const post = (auth, p, body = {}) => request(PORT, p, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: json(body) });
const get = (auth, p) => request(PORT, p, { headers: auth });

before(async () => {
  srv = await startServer({ env: demoEnv({ home, port: PORT }), ready: async () => fs.existsSync(path.join(home, '.agent-dashboard', 'demo-token')) && (await request(PORT, '/hello?n=x').catch(() => null)) != null, name: '데모 서버' });
  const token = fs.readFileSync(path.join(home, '.agent-dashboard', 'demo-token'), 'utf8').trim();
  A = await loginHeaders(PORT, token);
  await new Promise((r) => setTimeout(r, 5));
  B = await loginHeaders(PORT, token); // 다른 브라우저(쿠키가 다름)
  assert.notEqual(A.cookie, B.cookie);
  for (const x of [A, B]) links.set(x, await openLink(PORT, x));
});
after(() => { for (const l of links.values()) l.close(); srv?.stop(); });

const KEYED = KEYED_PATHS.map((p) => `${p}?key=${KEY}`);
// 터미널 창의 입력 · 크기와 「읽는 규칙」 에디터로 열기 · 앞부분 보기만 POST(본문은 번호 · 앱) — 나머지는 GET
const hit = (auth, p) => (p.startsWith('/api/term/open') || p.startsWith('/api/term/close') ? post(auth, p, { id: links.get(auth).id })
  : p.startsWith('/api/term/input') ? post(auth, p, { id: links.get(auth).id, d: 'x' }) : p.startsWith('/api/term/size') ? post(auth, p, { id: links.get(auth).id, cols: 80, rows: 24 })
  : p.startsWith('/api/rules/open') ? post(auth, p, { i: 0, app: 'finder' }) : p.startsWith('/api/rules/peek') ? post(auth, p, { i: 0 }) : get(auth, p));
const CMDS = [['close', { key: KEY }], ['rename', { key: KEY, name: 'x' }], ['first-prompt-ack', { key: KEY }]];

test('잠그기: 비밀번호를 정해 잠그면 잠근 브라우저도 바로 잠긴 화면 · 파일은 600 · 비밀번호 원문 없음', async () => {
  const r = await post(A, '/api/lock/add', { key: KEY, password: PW, confirm: PW });
  assert.equal(r.status, 200, r.text);
  const st = JSON.parse((await get(A, '/api/lock')).text);
  assert.deepEqual([st.hasPassword, st.locked, st.open], [true, [TITLE], {}]); // 잠근 브라우저도 바로 잠긴 화면
  const file = path.join(home, '.agent-dashboard', 'lock.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(PW));
});

async function assertLocked(auth) {
  const ev = await firstEvent(PORT, auth);
  const s = ev.sessions.find((x) => x.key === KEY);
  assert.equal(s.locked, true);
  assert.equal(s.title, TITLE);
  for (const k of ['lastPrompt', 'lastTool', 'waitingFor', 'context', 'currentDir']) assert.ok(s[k] == null || s[k] === '', `${k}: ${json(s[k])}`);
  assert.deepEqual(s.subagents, []);
  for (const l of ev.links ?? []) if (l.from === KEY || l.to === KEY) assert.equal(l.lastText, '');
  for (const p of KEYED) assert.equal((await hit(auth, p)).status, 423, p);
  for (const [c, body] of CMDS) assert.equal((await post(auth, `/api/cmd/${c}`, body)).status, 423, c);
  assert.equal((await post(auth, '/api/cmd/open-dir', { dir: s.cwd, app: 'finder' })).status, 423); // 잠긴 세션이 있는 폴더
  assert.equal((await post(auth, '/api/share/start', { key: KEY, mode: 'pin', minutes: 15 })).status, 404); // 공유 경로는 없어졌다(2026-12-02)
  assert.equal((await get(auth, `/api/lock/session?key=${KEY}`)).status, 423);
  const search = JSON.parse((await get(auth, `/api/search?q=${encodeURIComponent('필터')}`)).text);
  assert.ok(!search.some((x) => x.key === KEY), json(search));
  const day = JSON.parse((await get(auth, `/api/day?date=${new Date().toISOString().slice(0, 10)}`)).text);
  assert.ok(!day.some((x) => x.key === KEY));
}

test('잠긴 동안(풀지 않음): SSE · key 경로 · 명령 · 폴더 · 풀린 내용 · 검색 · 오늘 한 일 — 모두 막히거나 내용 없음', async () => {
  await assertLocked(A);
  const other = (await get(A, '/api/history?key=claude:demo-lead')).status;
  assert.equal(other, 200); // 다른 세션은 그대로
});

test('이 브라우저만 풀기: 틀리면 남은 횟수 · 맞으면 그 세션 내용이 다시 — 다른 브라우저는 그대로 423 · 지금 잠그기 뒤 다시 423', async () => {
  const wrong = await post(A, '/api/lock/unlock', { key: KEY, password: 'nope-nope' });
  assert.equal(wrong.status, 401); // 403 은 화면이 「로그인 필요」로 읽는다
  assert.equal(JSON.parse(wrong.text).left, 4);
  assert.equal((await post(A, '/api/lock/unlock', { password: PW })).status, 400); // key 없이는 거절
  assert.equal((await post(A, '/api/lock/unlock', { key: KEY, password: PW })).status, 200);
  assert.ok(JSON.parse((await get(A, '/api/lock')).text).open[KEY] > Date.now()); // 이 브라우저가 푼 세션 · 만료
  for (const p of KEYED) assert.equal((await hit(A, p)).status, 200, p);
  assert.equal((await post(A, '/api/cmd/close', { key: KEY })).status, 200);
  const full = JSON.parse((await get(A, `/api/lock/session?key=${KEY}`)).text);
  assert.ok(full.lastPrompt && full.locked === true);
  const found = JSON.parse((await get(A, `/api/search?q=${encodeURIComponent('필터')}`)).text);
  assert.ok(found.some((x) => x.key === KEY), '푼 브라우저는 검색에 보임');
  const ev = await firstEvent(PORT, A);
  assert.equal(ev.sessions.find((x) => x.key === KEY).lastPrompt ?? null, null); // 푼 브라우저도 SSE 로는 내용을 받지 않는다
  await assertLocked(B); // 다른 브라우저
  assert.equal((await post(A, '/api/lock/relock', { key: KEY })).status, 200);
  await assertLocked(A);
});

test('빼기는 비밀번호 확인 뒤: 틀리면 그대로 · 맞으면 풀림(모두에게)', async () => {
  assert.equal((await post(A, '/api/lock/remove', { title: TITLE, password: 'nope-nope' })).status, 401);
  assert.equal((await get(B, `/api/history?key=${KEY}`)).status, 423);
  assert.equal((await post(A, '/api/lock/remove', { title: TITLE, password: PW })).status, 200);
  assert.equal((await get(B, `/api/history?key=${KEY}`)).status, 200);
  assert.ok((await firstEvent(PORT, B)).sessions.find((x) => x.key === KEY).lastPrompt);
  // 풀리면 검색 · 오늘 한 일에도 다시 — 위의 「빠짐」 검사가 원래 나오던 결과를 막은 것임을 확인
  assert.ok(JSON.parse((await get(B, `/api/search?q=${encodeURIComponent('필터')}`)).text).some((x) => x.key === KEY));
  assert.ok(JSON.parse((await get(B, `/api/day?date=${new Date().toISOString().slice(0, 10)}`)).text).some((x) => x.key === KEY));
});

test('터미널: 다른 로그인의 연결 번호는 없는 번호와 똑같이 거절(진짜 로그인 쿠키로)', async () => {
  const ask = async (auth, id) => { const { status, text } = await post(auth, '/api/term/open?key=claude:demo-lead', { id }); return { status, text }; };
  const other = await ask(B, links.get(A).id);
  assert.equal(other.status, 410);
  assert.deepEqual(await ask(B, 'f'.repeat(32)), other);
  assert.equal((await ask(B, links.get(B).id)).status, 200);
});

test('막는 key 경로 목록 · 영어 문구', () => {
  assert.deepEqual(KEYED_PATHS, ['/api/history', '/api/rules', '/api/rules/open', '/api/rules/peek', '/api/term/open', '/api/term/close', '/api/term/input', '/api/term/size']);
  assert.equal(EN_LOCK['잠긴 세션이에요 — 잠금을 풀어 주세요'], 'This session is locked — unlock it first');
});

test('목록에 없는 옛 id(보안 검토 4): 이름으로만 잠긴 끝난 세션 · 이어 하기 전 id 도 기록 파일의 이름으로 잡아 423', async () => {
  const { createLockApi } = await import('../lib/lock-api.mjs');
  const { createSessionLock } = await import('../lib/session-lock.mjs');
  const L = createSessionLock({ file: path.join(tmpDir('ad-lockold-'), 'lock.json') });
  await L.add({ key: 'claude:new-id', title: 'Old Secret' }, PW, PW);
  const api = createLockApi({ cookieName: 'ad_session_1', findSession: () => null, titleOf: async (k) => (k === 'claude:old-id' ? 'Old Secret' : null), lock: L });
  const res = () => ({ code: 0, writeHead(c) { this.code = c; return this; }, end() {} });
  const req = { headers: {} };
  const r1 = res();
  assert.equal(await api.blocked(req, r1, new URL('http://x/api/history?key=claude:old-id')), true);
  assert.equal(r1.code, 423);
  assert.equal(await api.blocked(req, res(), new URL('http://x/api/history?key=claude:other')), false);
  const noName = createLockApi({ cookieName: 'ad_session_1', findSession: () => null, lock: L });
  assert.equal(await noName.blocked(req, res(), new URL('http://x/api/history?key=claude:old-id')), true); // 한 번 잡힌 옛 id 는 key 로도 기억됨
});

test('세션마다 따로 풀기(데모 서버): 둘을 잠그고 하나만 풀면 다른 하나는 423 · SSE 판도 잠긴 판 · 폴더 열기는 그 폴더의 잠긴 세션이 모두 풀렸을 때만 · 다른 브라우저는 모두 잠김', async () => {
  const P2 = ['claude:demo-builder', 'claude:demo-planner']; // 같은 폴더(project2)
  for (const k of P2) assert.equal((await post(A, '/api/lock/add', { key: k, password: PW })).status, 200);
  assert.equal((await post(A, '/api/lock/unlock', { key: P2[0], password: PW })).status, 200);
  assert.equal((await get(A, `/api/history?key=${P2[0]}`)).status, 200);
  assert.equal((await get(A, `/api/history?key=${P2[1]}`)).status, 423); // 다른 잠긴 세션
  assert.equal((await get(A, `/api/lock/session?key=${P2[1]}`)).status, 423);
  const ev = await firstEvent(PORT, A);
  assert.equal(ev.sessions.find((x) => x.key === P2[1]).locked, true);
  assert.equal(ev.sessions.find((x) => x.key === P2[1]).lastPrompt ?? null, null);
  const dir = ev.sessions.find((x) => x.key === P2[0]).cwd;
  assert.equal((await post(A, '/api/cmd/open-dir', { dir, app: 'finder' })).status, 423); // 한쪽만 풀림
  assert.equal((await post(A, '/api/lock/unlock', { key: P2[1], password: PW })).status, 200);
  assert.notEqual((await post(A, '/api/cmd/open-dir', { dir, app: 'finder' })).status, 423); // 둘 다 풀림
  assert.equal((await get(B, `/api/history?key=${P2[0]}`)).status, 423); // 다른 브라우저는 그대로
  assert.equal((await post(A, '/api/lock/relock', { key: P2[0] })).status, 200);
  assert.deepEqual([(await get(A, `/api/history?key=${P2[0]}`)).status, (await get(A, `/api/history?key=${P2[1]}`)).status], [423, 200]); // 그것만 다시
  assert.equal((await post(A, '/api/lock/relock', { all: true })).status, 200);
  assert.equal((await get(A, `/api/history?key=${P2[1]}`)).status, 423);
  for (const t of ['Project2 Builder', 'Project2 Planner']) await post(A, '/api/lock/remove', { title: t, password: PW });
});

test('폴더 열기(보안 검토 L4): 잠긴 세션 폴더의 상위 폴더도 423 · 옆 폴더는 그대로 · 풀면 열림', async () => {
  assert.equal((await post(A, '/api/lock/add', { key: 'claude:demo-api', password: PW })).status, 200); // project3
  const ev = await firstEvent(PORT, A);
  const cwd = ev.sessions.find((x) => x.key === 'claude:demo-api').cwd; // /Users/me/work/project3
  const parent = cwd.split('/').slice(0, -1).join('/');
  assert.equal((await post(A, '/api/cmd/open-dir', { dir: parent, app: 'finder' })).status, 423);
  assert.equal((await post(A, '/api/cmd/open-dir', { dir: `${parent}/`, app: 'finder' })).status, 423);
  assert.notEqual((await post(A, '/api/cmd/open-dir', { dir: `${cwd}-other`, app: 'finder' })).status, 423); // 이름만 비슷한 옆 폴더
  assert.equal((await post(A, '/api/lock/unlock', { key: 'claude:demo-api', password: PW })).status, 200);
  assert.notEqual((await post(A, '/api/cmd/open-dir', { dir: parent, app: 'finder' })).status, 423);
  await post(A, '/api/lock/remove', { title: 'API Reviewer', password: PW });
});

test('어느 창인지 모르는 막 켠 세션: 잠긴 터미널이 있으면 423 · 비밀번호를 넣어도 틀림이 아니라 409(잠시 뒤) · 잠금 파일은 그대로, 창을 알면 평소대로', async () => {
  const { createLockApi } = await import('../lib/lock-api.mjs');
  const { createSessionLock } = await import('../lib/session-lock.mjs');
  const file = path.join(tmpDir('ad-lockun-'), 'lock.json');
  const L = createSessionLock({ file });
  await L.add({ key: 'term:aaaaaaaaaaaa', title: 'T', term: { id: 'aaaaaaaaaaaa' } }, PW, PW);
  let list = [], late = true;
  const api = createLockApi({ cookieName: 'ad_session_1', findSession: (k) => list.find((s) => s.key === k) ?? null, sessions: () => list, unsettled: async () => () => late, lock: L });
  const call = async (method, p, body) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, headers: { cookie: 'ad_session_1=x', 'accept-language': 'ko' } });
    const res = { code: 0, body: '', headersSent: false, writeHead(c) { this.code = c; return this; }, setHeader() {}, end(b) { this.body = String(b ?? ''); } };
    const url = new URL(`http://x${p}`);
    if (method === 'GET') return (await api.blocked(req, res, url)) ? res.code : 200;
    await api.route(req, res, url);
    return [res.code, JSON.parse(res.body)];
  };
  const before = fs.readFileSync(file, 'utf8');
  const H = '/api/history?key=claude:new';
  assert.equal(await call('GET', H), 423); // 기록만 보이고 목록에는 아직 없음
  list = [{ key: 'claude:new', title: 'n', status: 'working', unplaced: true }]; // 목록에는 있는데 창을 모름
  late = false;
  assert.equal(await call('GET', H), 423);
  for (let i = 0; i < 6; i += 1) { // 여섯 번이어도 「여러 번 틀림」 막힘이 되지 않는다
    const [code, r] = await call('POST', '/api/lock/unlock', { key: 'claude:new', password: PW });
    assert.deepEqual([code, r.code], [409, 'unplaced']);
    assert.match(r.error, /잠시 뒤에|in a moment/);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  list = [{ key: 'claude:new', title: 'n', status: 'working' }]; // 창을 알았고 잠긴 터미널이 아님
  assert.equal(await call('GET', H), 200);
  list = [{ key: 'claude:new', title: 'n', status: 'working', term: { id: 'aaaaaaaaaaaa' } }]; // 잠긴 터미널 안
  assert.equal(await call('GET', H), 423);
  assert.equal((await call('POST', '/api/lock/unlock', { key: 'claude:new', password: PW }))[0], 200);
  assert.equal(await call('GET', H), 200);
});

test('잠금 파일이 망가진 채 켜면: 잠근 적 없는 세션도 모든 길이 막히고, 안내는 한 · 영 · 파일은 그대로', async () => {
  const file = path.join(home, '.agent-dashboard', 'lock.json');
  await srv.stop();
  for (const l of links.values()) l.close();
  fs.writeFileSync(file, '{"v":1,', { mode: 0o600 });
  srv = await startServer({ env: demoEnv({ home, port: PORT }), ready: async () => (await request(PORT, '/hello?n=x').catch(() => null)) != null, name: '데모 서버' });
  const a = await loginHeaders(PORT, fs.readFileSync(path.join(home, '.agent-dashboard', 'demo-token'), 'utf8').trim());
  links.set(a, await openLink(PORT, a));
  await assertLocked(a);
  assert.ok((await firstEvent(PORT, a)).sessions.every((s) => s.locked));
  const ko = await post(a, '/api/lock/unlock', { key: KEY, password: PW }), en = await post({ ...a, 'x-dashboard-lang': 'en' }, '/api/lock/unlock', { key: KEY, password: PW });
  assert.deepEqual([ko.status, JSON.parse(ko.text).code], [409, 'broken']);
  assert.equal(JSON.parse(en.text).error, EN_LOCK[JSON.parse(ko.text).error]);
  assert.equal((await post(a, '/api/lock/add', { key: KEY, password: PW, confirm: PW })).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"v":1,');
});
