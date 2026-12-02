// 대시보드 보기 공유(lib/share/dash.mjs · share-api.mjs kind 'dash'): 보기 전용 — 목록은 불투명 id · 이름 · 상태 · 프로젝트 이름 · CPU 만(진짜 key · cwd 없음),
// 잠긴 세션은 { id, locked, status, tool } 만이고 대화는 404, 공유 중에 잠기면 다음 목록부터 바로 잠긴 판 · 순서는 상태순 + 최근순(잠긴 것은 맨 뒤) ·
// 쓰기 경로 없음(POST 는 /enter 하나) · 세션 공유와 동시에 하나
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { buildDashSnapshot } from '../lib/share/dash.mjs';
import { createShareApi } from '../lib/share-api.mjs';

const SK = `${'sk-'}ant-api03-A1b2C3d4E5f6G7h8I9j0K1l2`;
const SESS = [
  { key: 'claude:a', title: `Front ${SK}`, status: 'idle', tool: 'claude', project: 'project1', cwd: '/Users/me/work/project1', lastAt: '2026-12-02T01:00:00Z', load: { cpu: 3.4, mem: 104857600 }, lastPrompt: '비밀 질문', waitingFor: 'Bash' },
  { key: 'claude:b', title: 'Secret Corp Task', status: 'working', tool: 'claude', project: 'corp-project', cwd: '/Users/me/corp', lastAt: '2026-12-02T02:00:00Z', load: { cpu: 90, mem: 2147483648 } },
  { key: 'claude:c', title: 'Approver', status: 'waiting', tool: 'codex', project: '~ (홈)', cwd: '/Users/me', lastAt: '2026-12-02T00:30:00Z', waitingFor: 'rm -rf x' },
  { key: 'claude:d', title: 'Done', status: 'ended', tool: 'claude', project: 'p', cwd: '/x' },
];
const locked = new Set(['claude:b']);
const idOf = (k) => `id-${k.split(':')[1]}`.padEnd(16, '0');

test('목록 판: 필드는 정해진 것만 · 진짜 key · cwd · 미리보기 · 도구 이름 없음 · 끝난 세션 빠짐 · 가림 적용 · 잠긴 세션은 최소 필드 · 순서', () => {
  const snap = buildDashSnapshot({ sessions: SESS, usage: { fiveHour: { percent: 32.4, resetsAt: 1 }, sevenDay: null, enabled: true }, idOf, isLocked: (s) => locked.has(s.key), names: [] });
  assert.deepEqual(Object.keys(snap).sort(), ['kind', 'sessions', 'usage']);
  assert.deepEqual(snap.usage, { fiveHour: { percent: 32, resetsAt: 1 }, sevenDay: null });
  assert.deepEqual(snap.sessions.map((s) => s.id), [idOf('claude:c'), idOf('claude:a'), idOf('claude:b')]); // 승인 필요 → 대기 → (잠긴 것은 맨 뒤)
  const [c, a, b] = snap.sessions;
  assert.deepEqual(Object.keys(a).sort(), ['cpu', 'folder', 'id', 'lastAt', 'mem', 'status', 'title', 'tool', 'waiting']);
  assert.ok(!a.title.includes('A1b2C3'), a.title); // 이름 속 키도 가림
  assert.equal(c.waiting, true);
  assert.deepEqual([a.cpu, a.mem], [3, 104857600]); // 숫자만(글자는 보기 페이지)
  assert.deepEqual(b, { id: idOf('claude:b'), status: 'working', tool: 'claude', locked: true }); // 이름 · 폴더 · CPU 없음
  const json = JSON.stringify(snap);
  for (const leak of ['claude:a', '/Users/me', 'Secret Corp', 'corp-project', '비밀 질문', 'rm -rf', 'Bash', '2147483648', 'Done']) assert.ok(!json.includes(leak), leak);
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
  let port;
  const api = createShareApi({
    findSession: (k) => SESS.find((s) => s.key === k) ?? null, sessions: () => SESS, usage: () => null,
    promptHistory: async (k) => [{ at: 't', prompt: `${k} 의 질문 ${SK}`, reply: '답', tools: 0 }],
    isLocked: (s) => lockedNow.has(s.key), listen, cloudflared: () => '/x', publicDir: PUBLIC, names: [], log: () => {}, hooks, graceMs: 0,
    tunnel: async (o) => { port = o.port; return { host: 't.trycloudflare.com', url: 'https://t.trycloudflare.com', stop: async () => {}, done: new Promise(() => {}) }; },
  });
  let jar = '';
  const get = (link, p, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve) => {
    const u = new URL(link + p);
    const r = http.request({ host: '127.0.0.1', port, method, path: u.pathname + u.search, headers: { host: u.host, ...(jar ? { cookie: jar } : {}), ...headers } }, (res) => { let b = ''; res.on('data', (x) => (b += x)).on('end', () => { if (res.headers['set-cookie']) jar = res.headers['set-cookie'][0].split(';')[0]; resolve({ status: res.statusCode, body: b }); }); });
    r.end(body);
  });
  return { api, get, lockedNow };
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
  const lockedRow = list.sessions.find((s) => s.locked);
  const convo = JSON.parse((await get(link, `feed?v=0123456789abcdef&s=${front.id}`)).body).snap;
  assert.match(convo.turns[0].prompt, /^claude:a 의 질문 /);
  assert.ok(!JSON.stringify(convo).includes('A1b2C3')); // 대화도 가림
  for (const bad of [lockedRow.id, 'AAAAAAAAAAAAAAAA', 'short', '../../etc/passwd']) assert.equal((await get(link, `feed?v=0123456789abcdef&s=${encodeURIComponent(bad)}`)).status, 404, bad);
  lockedNow.add('claude:a'); // 공유 중에 잠금
  await new Promise((res) => setTimeout(res, 1600)); // 스냅샷 캐시(1.5초) 뒤
  const after1 = JSON.parse((await get(link, 'feed?v=0123456789abcdef')).body).snap;
  assert.deepEqual(after1.sessions.find((s) => s.id === front.id), { id: front.id, status: 'idle', tool: 'claude', locked: true });
  assert.equal((await get(link, `feed?v=0123456789abcdef&s=${front.id}`)).status, 404);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await get(link, `feed?v=0123456789abcdef&s=${front.id}`, { method, body: '{}' })).status, 404, method); // 쓰기 경로 없음
  const busy = await call(api, 'POST', '/api/share/start', { key: 'claude:c', mode: 'pin', minutes: 15 });
  assert.deepEqual([busy.status, busy.body.code], [409, 'busy']); // 동시에 하나(세션 공유 ↔ 대시보드 공유)
  await api.stop();
  assert.equal((await call(api, 'POST', '/api/share/start', { kind: 'nope', mode: 'pin', minutes: 15 })).status, 400);
});
