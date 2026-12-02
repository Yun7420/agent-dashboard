// 대시보드 보기 공유(lib/share/dash.mjs · share-api.mjs kind 'dash'): 보기 전용 — 목록은 불투명 id · 이름 · 상태 · 프로젝트 이름 · CPU 만(진짜 key · cwd 없음),
// 잠긴 세션은 줄 없이 상태별 개수만(id · 이름 · 도구 없음)이고 대화는 404, 공유 중에 잠기면 다음 요청부터 바로(캐시 버림) · 풀리면 새 id · 순서는 상태순 + 최근순 ·
// 폴더는 마지막 이름 하나(기록 폴더 이름 · 전체 경로로 사용자 이름이 새지 않게) ·
// 쓰기 경로 없음(POST 는 /enter 하나) · 세션 공유와 동시에 하나
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { buildDashSnapshot } from '../lib/share/dash.mjs';
import { redact } from '../lib/share/redact.mjs';
import { createShareApi } from '../lib/share-api.mjs';

const SK = `${'sk-'}ant-api03-A1b2C3d4E5f6G7h8I9j0K1l2`;
const SESS = [
  { key: 'claude:a', title: `Front ${SK}`, status: 'idle', tool: 'claude', project: 'project1', cwd: '/Users/me/work/project1', lastAt: '2026-12-02T01:00:00Z', load: { cpu: 3.4, mem: 104857600 }, lastPrompt: '비밀 질문', waitingFor: 'Bash' },
  { key: 'claude:b', title: 'Secret Corp Task', status: 'working', tool: 'claude', project: 'corp-project', cwd: '/Users/me/corp', lastAt: '2026-12-02T02:00:00Z', load: { cpu: 90, mem: 2147483648 } },
  { key: 'claude:c', title: 'Approver', status: 'waiting', tool: 'codex', project: '~ (홈)', cwd: '/Users/me', lastAt: '2026-12-02T00:30:00Z', waitingFor: 'rm -rf x' },
  { key: 'claude:d', title: 'Done', status: 'ended', tool: 'claude', project: 'p', cwd: '/x' },
  { key: 'claude:e', title: 'NoCwd', status: 'idle', tool: 'claude', project: '-Users-alice-Documents-acme-secret', cwd: '', lastAt: '2026-12-02T00:10:00Z' },
  { key: 'codex:f', title: 'CodexPath', status: 'idle', tool: 'codex', project: '/Users/alice/work/proj-x', lastAt: '2026-12-02T00:05:00Z' },
  { key: 'claude:g', title: 'OtherHome', status: 'idle', tool: 'claude', project: 'alice', cwd: '/Users/alice', lastAt: '2026-12-02T00:01:00Z' },
];
const locked = new Set(['claude:b']);
const idOf = (k) => `id-${k.split(':')[1]}`.padEnd(16, '0');

test('목록 판: 필드는 정해진 것만 · 진짜 key · cwd · 미리보기 없음 · 끝난 세션 빠짐 · 가림 적용 · 잠긴 세션은 상태별 개수만 · 순서 · 폴더는 마지막 이름', () => {
  const dropped = [];
  const snap = buildDashSnapshot({ sessions: SESS, usage: { fiveHour: { percent: 32.4, resetsAt: 1 }, sevenDay: null, enabled: true }, idOf, dropId: (k) => dropped.push(k), isLocked: (s) => locked.has(s.key), names: [] });
  assert.deepEqual(Object.keys(snap).sort(), ['kind', 'links', 'locked', 'sessions', 'sys', 'usage']);
  assert.deepEqual(snap.usage, { fiveHour: { percent: 32, resetsAt: 1 }, sevenDay: null });
  assert.deepEqual(snap.sessions.map((s) => s.id), ['claude:c', 'claude:a', 'claude:e', 'codex:f', 'claude:g'].map(idOf)); // 승인 필요 → 대기(최근순)
  assert.deepEqual(snap.locked, { working: 1 }); // 잠긴 세션은 줄이 아니라 개수만
  assert.deepEqual(dropped, ['claude:b']); // 잠긴 세션의 id 짝을 지운다(풀리면 새 id)
  assert.ok(!JSON.stringify(snap).includes(idOf('claude:b')));
  assert.deepEqual(snap.sessions.slice(2).map((s) => s.folder), ['secret', 'proj-x', '—']); // cwd 없음 · Codex 전체 경로 · 다른 홈 바로 아래
  assert.ok(!/alice|Users|acme/.test(JSON.stringify(snap)), JSON.stringify(snap));
  const [c, a] = snap.sessions;
  assert.deepEqual(Object.keys(a).sort(), ['cpu', 'folder', 'id', 'lastAt', 'mem', 'status', 'title', 'tool', 'waiting']);
  assert.ok(!a.title.includes('A1b2C3'), a.title); // 이름 속 키도 가림
  assert.equal(c.waiting, true);
  assert.deepEqual([a.cpu, a.mem], [3, 104857600]); // 숫자만(글자는 보기 페이지)
  const json = JSON.stringify(snap);
  for (const leak of ['claude:a', '/Users/me', 'Secret Corp', 'corp-project', '비밀 질문', 'rm -rf', 'Bash', '2147483648', 'Done']) assert.ok(!json.includes(leak), leak);
});

test('가림: 기록 폴더 이름 꼴의 홈(-Users-<이름>- · -home-<이름>-)도 ~ 로 — 세션 공유 글에도', () => {
  assert.equal(redact('cd -Users-alice-Documents-acme 하고 -home-bob-x', []), 'cd ~-Documents-acme 하고 ~-x');
  assert.equal(redact('my-Users-x', []), 'my-Users-x'); // 낱말 속은 그대로
});

// ---------- share-api 로 끝까지(가짜 터널 · 진짜 http 공유 서버) ----------
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const servers = [];
const listen = (handler) => new Promise((resolve) => { const srv = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ port: srv.address().port, close: () => new Promise((r) => { srv.close(r); srv.closeAllConnections(); }) })); servers.push(srv); });
after(() => servers.forEach((x) => x.close()));
function setup() {
  const hooks = new EventEmitter();
  hooks.exit = () => {};
  const lockedNow = new Set(['claude:b']);
  let port, hold = null, tunHold = null;
  const finds = [];
  const later = () => { let release; const p = new Promise((r) => (release = r)); return { p, release }; };
  const api = createShareApi({
    findSession: (k) => { finds.push(k); return SESS.find((s) => s.key === k) ?? null; }, sessions: () => SESS, usage: () => null,
    promptHistory: async (k) => { if (hold) await hold.p; return [{ at: 't', prompt: `${k} 의 질문 ${SK}`, reply: '답', tools: 0 }]; },
    isLocked: (s) => lockedNow.has(s.key), listen, cloudflared: () => '/x', publicDir: PUBLIC, names: [], log: () => {}, hooks, graceMs: 0,
    tunnel: async (o) => { port = o.port; if (tunHold) await tunHold.p; return { host: 't.trycloudflare.com', url: 'https://t.trycloudflare.com', stop: async () => {}, done: new Promise(() => {}) }; },
  });
  let jar = '';
  const get = (link, p, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve) => {
    const u = new URL(link + p);
    const r = http.request({ host: '127.0.0.1', port, method, path: u.pathname + u.search, headers: { host: u.host, ...(jar ? { cookie: jar } : {}), ...headers } }, (res) => { let b = ''; res.on('data', (x) => (b += x)).on('end', () => { if (res.headers['set-cookie']) jar = res.headers['set-cookie'][0].split(';')[0]; resolve({ status: res.statusCode, body: b }); }); });
    r.end(body);
  });
  return { api, get, lockedNow, finds, slow: () => (hold = later()), slowTunnel: () => (tunHold = later()) };
}
function call(api, method, path, body) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    Object.assign(req, { method, url: path, headers: { 'content-type': 'application/json', 'accept-language': 'ko' } });
    const res = { req, headersSent: false, writeHead(code) { this.code = code; return this; }, end(b) { resolve({ status: this.code, body: JSON.parse(b || 'null') }); } };
    api.route(req, res, new URL(path, 'http://localhost'));
    setImmediate(() => { if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body))); req.emit('end'); });
  });
}

test('대시보드 공유: PIN 입장 뒤 목록(불투명 id) → ?s=id 로 대화(가림) · 잠긴 세션 · 모르는 id · 끝난 세션은 404 · 공유 중에 잠기면 다음 목록부터 잠긴 판', async () => {
  const { api, get, lockedNow } = setup();
  const r = await call(api, 'POST', '/api/share/start', { kind: 'dash', mode: 'pin', minutes: 15 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.kind, r.body.key, r.body.title], ['dash', null, '']);
  const link = r.body.link;
  assert.equal((await get(link, 'feed?v=0123456789abcdef')).status, 401); // 입장 전
  await get(link, 'enter', { method: 'POST', body: JSON.stringify({ pin: r.body.pin }), headers: { origin: `https://${new URL(link).host}`, 'content-type': 'application/json' } });
  const list = JSON.parse((await get(link, 'feed?v=0123456789abcdef')).body).snap;
  assert.equal(list.kind, 'dash');
  assert.ok(!JSON.stringify(list).includes('claude:') && !JSON.stringify(list).includes('/Users'));
  const ids = list.sessions.map((s) => s.id);
  assert.ok(ids.every((id) => /^[A-Za-z0-9_-]{16}$/.test(id)));
  const front = list.sessions.find((s) => s.title?.startsWith('Front'));
  assert.deepEqual(list.locked, { working: 1 });
  const convo = JSON.parse((await get(link, `feed?v=0123456789abcdef&s=${front.id}`)).body).snap;
  assert.match(convo.turns[0].prompt, /^claude:a 의 질문 /);
  assert.ok(!JSON.stringify(convo).includes('A1b2C3')); // 대화도 가림
  for (const bad of ['AAAAAAAAAAAAAAAA', 'short', '../../etc/passwd']) assert.equal((await get(link, `feed?v=0123456789abcdef&s=${encodeURIComponent(bad)}`)).status, 404, bad);
  lockedNow.add('claude:a'); // 공유 중에 잠금 — 캐시(1.5초)를 기다리지 않고 바로(lockChanged → invalidate)
  api.lockChanged('claude:a');
  const after1 = JSON.parse((await get(link, 'feed?v=0123456789abcdef')).body).snap;
  assert.ok(!JSON.stringify(after1).includes(front.id)); // 옛 id 가 어디에도 없음
  assert.ok(!JSON.stringify(after1).includes('Front'));
  assert.deepEqual(after1.locked, { idle: 1, working: 1 });
  assert.equal((await get(link, `feed?v=0123456789abcdef&s=${front.id}`)).status, 404);
  lockedNow.delete('claude:a'); // 풀면 새 id
  api.lockChanged(null);
  const after2 = JSON.parse((await get(link, 'feed?v=0123456789abcdef')).body).snap;
  const again = after2.sessions.find((s) => s.title?.startsWith('Front'));
  assert.notEqual(again.id, front.id);
  assert.equal((await get(link, `feed?v=0123456789abcdef&s=${front.id}`)).status, 404); // 옛 id 는 짝 표에서 지워짐
  assert.equal((await get(link, `feed?v=0123456789abcdef&s=${again.id}`)).status, 200);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await get(link, `feed?v=0123456789abcdef&s=${front.id}`, { method, body: '{}' })).status, 404, method); // 쓰기 경로 없음
  const busy = await call(api, 'POST', '/api/share/start', { key: 'claude:c', mode: 'pin', minutes: 15 });
  assert.deepEqual([busy.status, busy.body.code], [409, 'busy']); // 동시에 하나(세션 공유 ↔ 대시보드 공유)
  await api.stop();
  assert.equal((await call(api, 'POST', '/api/share/start', { kind: 'nope', mode: 'pin', minutes: 15 })).status, 400);
});

test('대시보드 대화: 기록을 읽는 사이 잠기면 내보내지 않는다(404) · 그 판은 캐시에도 남지 않음', async () => {
  const { api, get, lockedNow, slow } = setup();
  const r = await call(api, 'POST', '/api/share/start', { kind: 'dash', mode: 'pin', minutes: 15 });
  const link = r.body.link;
  await get(link, 'enter', { method: 'POST', body: JSON.stringify({ pin: r.body.pin }), headers: { origin: `https://${new URL(link).host}`, 'content-type': 'application/json' } });
  const front = JSON.parse((await get(link, 'feed?v=0123456789abcdef')).body).snap.sessions.find((s) => s.title?.startsWith('Front'));
  const gate = slow();
  const pending = get(link, `feed?v=0123456789abcdef&s=${front.id}`);
  await new Promise((res) => setTimeout(res, 50));
  lockedNow.add('claude:a'); // 캐시 비우기(lockChanged) 없이도 — 기록을 읽은 뒤 다시 보는 검사만으로 막히는지
  gate.release();
  assert.equal((await pending).status, 404);
  await api.stop();
});

test('세션 공유 시작: 열쇠 꼴 검사가 찾기보다 먼저 · 대시보드 보기를 켜는 중에 어떤 세션을 잠가도 취소되지 않음(startingKey 없음)', async () => {
  const { api, finds, slowTunnel } = setup();
  assert.equal((await call(api, 'POST', '/api/share/start', { key: '../x', mode: 'pin', minutes: 15 })).status, 400);
  assert.deepEqual(finds, []);
  const t = slowTunnel();
  const p = call(api, 'POST', '/api/share/start', { kind: 'dash', key: 'claude:a', mode: 'pin', minutes: 15 });
  await new Promise((res) => setTimeout(res, 50));
  api.lockChanged('claude:a');
  t.release();
  assert.equal((await p).status, 200);
  await api.stop();
});

test('3단 배치 데이터: 화살표는 양쪽 다 판에 있는 세션만(잠김 · 끝남 · 목록 밖이면 통째로 뺌) · 개수만(99 까지) · 서브에이전트는 개수만 · 머리 칩은 숫자 + 압력 한 단어', () => {
  const sessions = [
    { key: 'claude:a', title: 'A', status: 'idle', tool: 'claude', project: 'p', subagents: [{ type: 'Explore', description: '비밀 설명', done: false }, { type: 'Plan', description: 'x', done: true }, { done: true }] },
    { key: 'claude:b', title: 'B', status: 'working', tool: 'claude', project: 'p', subagents: [] },
    { key: 'claude:c', title: 'Locked', status: 'idle', tool: 'claude', project: 'q', subagents: [{ type: 'Secret', done: false }] },
    { key: 'claude:d', title: 'Done', status: 'ended', tool: 'claude', project: 'p' },
  ];
  const links = [
    { from: 'claude:a', to: 'claude:b', count: 150, lastAt: '2026-12-02T01:00:00Z', lastText: '비밀 메시지' },
    { from: 'claude:b', to: 'claude:a', count: 3, lastAt: 't', lastText: 'y' },
    { from: 'claude:a', to: 'claude:c', count: 5, lastText: '잠긴 쪽' }, { from: 'claude:c', to: 'claude:b', count: 2 },
    { from: 'claude:a', to: 'claude:d', count: 1 }, { from: 'claude:a', to: 'claude:zz', count: 1 }, { from: 'claude:a', to: 'claude:a', count: 1 },
  ];
  const snap = buildDashSnapshot({ sessions, usage: null, links, sys: { cpu: 18.4, cores: 10, memUsed: 12e9, memTotal: 17179869184, pressure: 'warn' }, idOf, isLocked: (s) => s.key === 'claude:c' });
  assert.deepEqual(snap.links, [{ from: idOf('claude:a'), to: idOf('claude:b'), n: 99 }, { from: idOf('claude:b'), to: idOf('claude:a'), n: 3 }]);
  const a = snap.sessions.find((s) => s.title === 'A'), b = snap.sessions.find((s) => s.title === 'B');
  assert.deepEqual(a.subs, { running: 1, done: 2 });
  assert.equal(b.subs, undefined); // 0 이면 필드 없음
  assert.deepEqual(snap.sys, { cpu: 18, mem: { used: 12e9, total: 17179869184 }, pressure: 'warn' });
  assert.equal(buildDashSnapshot({ sessions: [], idOf, sys: { cpu: null, memUsed: null, memTotal: null, pressure: 'normal' } }).sys.pressure, null);
  const json = JSON.stringify(snap);
  for (const leak of ['비밀', 'Explore', 'Plan', 'Secret', '2026-12-02T01:00:00Z', 'lastText', 'claude:', 'cores', 'Locked']) assert.ok(!json.includes(leak), leak);
});

test('화살표: 이름으로 정해진 보낸 이가 보이는 세션이어도, PID 로 본 실제 보낸 세션이 잠겼으면 그만큼 빼고(0 이면 화살표 없음)', () => {
  const sessions = [{ key: 'claude:a', title: 'A', status: 'idle', tool: 'claude', project: 'p' }, { key: 'claude:b', title: 'B', status: 'idle', tool: 'claude', project: 'p' }, { key: 'claude:x', title: 'X', status: 'idle', tool: 'claude', project: 'q' }];
  const mk = (from, to, count, senders) => { const l = { from, to, count, lastAt: 't', lastText: '' }; Object.defineProperty(l, 'senders', { value: new Map(senders), enumerable: false }); return l; };
  const links = [mk('claude:a', 'claude:b', 5, [['claude:x', 3], ['claude:a', 2]]), mk('claude:b', 'claude:a', 2, [['claude:x', 2]]), mk('claude:a', 'claude:x', 1, [])];
  const snap = buildDashSnapshot({ sessions, links, idOf, isLocked: (s) => s.key === 'claude:x' || s.title === 'gone' });
  assert.deepEqual(snap.links, [{ from: idOf('claude:a'), to: idOf('claude:b'), n: 2 }]); // 3 은 잠긴 x 가 보낸 것 · b→a 는 모두 x · a→x 는 잠긴 쪽
});
