// 서로의 커서(lib/share/presence.mjs · share/server.mjs /presence · share-api /api/share/{cursors,presence,kick}): 표시 전용 —
// 꼴 엄격(틀리면 버림) · 0.5초에 1번 · 잠긴 · 짝 없는 세션 기준은 버림 · 주인 ↔ 보는 사람만 · 이름표는 서버가(이메일 안 씀) · 기본 꺼짐 · 끄면 바로 404 ·
// 같은 출처 · json · 256바이트 · 입장 쿠키 · 내보내기(입장 세션 무효 + IP 10분) · 커서 모드는 보는 사람 10명 · 명령 · tmux · 어댑터와 이어지지 않음
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { parseCursor, createPresence } from '../lib/share/presence.mjs';
import { createShareApi } from '../lib/share-api.mjs';

const A = 'AAAAAAAAAAAAAAAA', B = 'BBBBBBBBBBBBBBBB';

test('꼴: { c: [id, fx, fy] } 또는 { c: null } 만 — 그 밖은 버림 · 좌표는 상자 둘레까지 자름', () => {
  assert.deepEqual(parseCursor(JSON.stringify({ c: [A, 0.5, 9] })), { c: { id: A, fx: 0.5, fy: 2.5 } });
  assert.deepEqual(parseCursor('{"c":null}'), { c: null });
  for (const bad of ['', 'x', '[]', '{}', '{"c":1}', `{"c":["${A}",1]}`, `{"c":["${A}",1,2,3]}`, '{"c":["short",1,2]}', `{"c":["${A}","1",2]}`, `{"c":["${A}",1,2],"name":"x"}`, `{"c":["../../etc/pas",1,2]}`, `{"c":["${A}",1e999,2]}`]) assert.equal(parseCursor(bad), null, bad);
});

test('표: 꺼져 있으면 아무것도 안 줌 · 0.5초에 1번(넘으면 버림, 계속이면 busy) · 짝 없는 세션 기준 · 8초 지난 것 · 잠긴 쪽 주인 커서는 숨김 · 이름표 없으면 익명 번호', () => {
  let t = 1000;
  const known = new Set([A]);
  const p = createPresence({ known: (id) => known.has(id), now: () => t });
  p.owner({ id: A, fx: 0.1, fy: 0.2 });
  assert.deepEqual(p.forViewer(), []); // 기본 꺼짐
  p.set(true);
  p.owner({ id: A, fx: 0.1, fy: 0.2 });
  assert.deepEqual(p.forViewer(), [{ who: 'owner', id: A, fx: 0.1, fy: 0.2 }]);
  assert.equal(p.viewer('v1', null, { id: A, fx: 1, fy: 1 }), 'ok');
  assert.deepEqual(p.forOwner(), [{ anon: 1, id: A, fx: 1, fy: 1 }]); // 이메일 초대처럼 이름표가 없으면 익명 번호
  assert.equal(p.viewer('v1', null, { id: A, fx: 0, fy: 0 }), 'fast');
  for (let i = 0; i < 25; i++) p.viewer('v1', null, { id: A, fx: 0, fy: 0 });
  assert.equal(p.viewer('v1', null, null), 'busy');
  t += 600;
  assert.equal(p.viewer('v2', { name: '민지' }, { id: B, fx: 0, fy: 0 }), 'ok');
  assert.deepEqual(p.forOwner().map((r) => r.name ?? r.anon), [1]); // B 는 짝 없음 → 버림
  known.add(B);
  assert.deepEqual(p.forOwner().map((r) => r.name ?? r.anon), [1]); // 받을 때 버렸으니 나중에 짝이 생겨도 안 나옴
  known.delete(B);
  p.owner({ id: B, fx: 0, fy: 0 }); // 잠긴(짝 없는) 쪽 주인 커서
  known.add(B);
  assert.deepEqual(p.forViewer(), []); // 받을 때 숨김 — 나중에 짝이 생겨도
  known.delete(B);
  known.delete(A); // 잠김
  assert.deepEqual(p.forViewer(), []);
  assert.deepEqual(p.forOwner(), []);
  known.add(A);
  t += 9000;
  assert.deepEqual(p.forViewer(), []); // 8초 지남
  p.set(false);
  p.set(true);
  assert.deepEqual(p.forOwner(), []); // 끄면 표를 비움
});

test('경계: presence 모듈은 아무것도 import 하지 않는다(명령 · tmux · 어댑터 · fs 와 이어지지 않음)', () => {
  const src = fs.readFileSync(new URL('../lib/share/presence.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bimport\b|\brequire\(/);
});

// ---------- 끝까지(share-api + 진짜 http 공유 서버, 가짜 터널) ----------
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const SESS = [
  { key: 'claude:a', title: 'Front', status: 'idle', tool: 'claude', project: 'p1', lastAt: '2026-12-02T01:00:00Z' },
  { key: 'claude:b', title: 'Back', status: 'working', tool: 'claude', project: 'p2', lastAt: '2026-12-02T02:00:00Z' },
];
const servers = [];
const listen = (handler) => new Promise((resolve) => { const srv = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ port: srv.address().port, close: () => new Promise((r) => { srv.close(r); srv.closeAllConnections(); }) })); servers.push(srv); });
after(() => servers.forEach((x) => x.close()));
function call(api, path, body) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    Object.assign(req, { method: 'POST', url: path, headers: { 'content-type': 'application/json', 'accept-language': 'ko' } });
    const res = { req, headersSent: false, writeHead(code) { this.code = code; return this; }, end(b) { resolve({ status: this.code, body: JSON.parse(b || 'null') }); } };
    api.route(req, res, new URL(path, 'http://localhost'));
    setImmediate(() => { req.emit('data', Buffer.from(JSON.stringify(body ?? {}))); req.emit('end'); });
  });
}
async function setup() {
  const locked = new Set();
  let port;
  const api = createShareApi({
    findSession: (k) => SESS.find((s) => s.key === k) ?? null, sessions: () => SESS, usage: () => null, promptHistory: async () => [],
    isLocked: (s) => locked.has(s.key), listen, cloudflared: () => '/x', publicDir: PUBLIC, names: [], log: () => {}, hooks: Object.assign(new EventEmitter(), { exit() {} }), graceMs: 0,
    tunnel: async (o) => { port = o.port; return { host: 't.trycloudflare.com', url: 'https://t.trycloudflare.com', stop: async () => {}, done: new Promise(() => {}) }; },
  });
  const r = await call(api, '/api/share/start', { kind: 'dash', mode: 'pin', minutes: 15 });
  const link = r.body.link, host = new URL(link).host, origin = `https://${host}`;
  const viewer = () => {
    let jar = '';
    const v = Array.from({ length: 16 }, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]).join('');
    const req = (p, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve) => {
      const u = new URL(link + p);
      const q = http.request({ host: '127.0.0.1', port, method, path: u.pathname + u.search, headers: { host, ...(jar ? { cookie: jar } : {}), ...headers } }, (res) => { let b = ''; res.on('data', (x) => (b += x)).on('end', () => { if (res.headers['set-cookie']) jar = res.headers['set-cookie'][0].split(';')[0]; resolve({ status: res.statusCode, body: b }); }); });
      q.end(body);
    });
    const post = (body, headers = {}) => req(`presence?v=${v}`, { method: 'POST', body, headers: { origin, 'content-type': 'application/json', ...headers } });
    return { v, req, post, enter: (name) => req('enter', { method: 'POST', body: JSON.stringify({ pin: r.body.pin, ...(name ? { name } : {}) }), headers: { origin, 'content-type': 'application/json' } }), feed: () => req(`feed?v=${v}`) };
  };
  return { api, viewer, locked };
}

test('끝까지: 기본 꺼짐(404) → 켜면 피드에 cursors · 입구 검사(출처 · json · 256바이트 · 입장 · 피드 먼저) · 꼴 틀림 204 · 주인 ↔ 보는 사람(id ↔ key 는 본체만) · 잠긴 쪽 숨김 · 끄면 바로 404', async () => {
  const { api, viewer, locked } = await setup();
  const v1 = viewer();
  await v1.enter('민지');
  const list = JSON.parse((await v1.feed()).body);
  assert.equal(list.cursors, undefined);
  const front = list.snap.sessions.find((s) => s.title === 'Front').id;
  assert.equal((await v1.post(JSON.stringify({ c: null }))).status, 404); // 기본 꺼짐
  assert.equal((await call(api, '/api/share/presence', { c: ['claude:a', 0.5, 0.5] })).status, 409);
  assert.equal((await call(api, '/api/share/cursors', { on: true })).body.cursors, true);
  assert.equal(JSON.parse((await v1.feed()).body).cursors, true);
  // 입구 검사
  assert.equal((await v1.post('{"c":null}', { origin: 'https://evil.example' })).status, 404);
  assert.equal((await v1.post('{"c":null}', { 'sec-fetch-site': 'cross-site' })).status, 404);
  assert.equal((await v1.post('{"c":null}', { 'content-type': 'text/plain' })).status, 404);
  assert.equal((await v1.post(JSON.stringify({ c: null, pad: 'x'.repeat(300) }))).status, 413);
  const stranger = viewer(); // 입장 없이
  assert.equal((await stranger.post('{"c":null}')).status, 404);
  const quiet = viewer(); // 입장은 했지만 피드를 아직 안 물음
  await quiet.enter();
  assert.equal((await quiet.post('{"c":null}')).status, 404);
  assert.equal((await v1.req('presence?v=0123456789abcdef', { method: 'GET' })).status, 404); // GET 없음
  assert.equal((await v1.post('{"c":"x"}')).status, 204); // 꼴 틀림 — 조용히 버림
  await new Promise((r) => setTimeout(r, 550));
  // 주인 커서 → 보는 사람은 불투명 id 로 받음(세션 key 없음)
  await call(api, '/api/share/presence', { c: ['claude:a', 0.25, 0.75] });
  const got = await v1.post(JSON.stringify({ c: [front, 1, 0.5] }));
  assert.equal(got.status, 200);
  assert.deepEqual(JSON.parse(got.body), { cursors: [{ who: 'owner', id: front, fx: 0.25, fy: 0.75 }] });
  assert.doesNotMatch(got.body, /claude:/);
  // 보는 사람 커서 → 주인은 key 로 받음 · 이름표는 서버가 붙인 닉네임
  const own = await call(api, '/api/share/presence', { c: null });
  assert.deepEqual(own.body.cursors, [{ name: '민지', key: 'claude:a', fx: 1, fy: 0.5 }]);
  // 잠그면: 주인 커서가 잠긴 쪽이면 원격에 숨김 · 보는 사람 커서도 그 세션 기준이면 버림
  locked.add('claude:a');
  await call(api, '/api/share/presence', { c: ['claude:a', 0.5, 0.5] });
  await new Promise((r) => setTimeout(r, 550));
  assert.deepEqual(JSON.parse((await v1.post(JSON.stringify({ c: [front, 1, 1] }))).body).cursors, []);
  assert.deepEqual((await call(api, '/api/share/presence', { c: null })).body.cursors, []);
  locked.delete('claude:a');
  // 끄면 바로 404 — 본문을 읽기 전에(큰 본문도 413 이 아니라 404)
  await call(api, '/api/share/cursors', { on: false });
  assert.equal((await v1.post('{"c":null}')).status, 404);
  assert.equal((await v1.post(JSON.stringify({ c: null, pad: 'x'.repeat(300) }))).status, 404);
  assert.equal(JSON.parse((await v1.feed()).body).cursors, undefined);
  await api.stop();
});

test('내보내기: 그 보는 사람의 입장 세션을 없애고 그 IP 는 10분 막음(모든 경로 404) · 손잡이는 난수(세션 키 · IP 아님) · 커서 모드는 보는 사람 10명', async () => {
  const { api, viewer } = await setup();
  const v1 = viewer();
  await v1.enter('민지');
  await v1.feed();
  const st = (await call(api, '/api/share/cursors', { on: true })).body;
  const h = st.viewerList[0].h;
  assert.match(h, /^[a-f0-9]{16}$/);
  assert.equal((await call(api, '/api/share/kick', { h: 'nope' })).status, 404);
  assert.equal((await call(api, '/api/share/kick', { h })).status, 200);
  assert.equal((await v1.feed()).status, 404);
  assert.equal((await viewer().enter('다시')).status, 404); // 같은 IP 새 입장도
  await api.stop();
  // 커서 모드 상한: 11번째 보는 사람은 429(같은 IP 상한은 시험용으로 넉넉히 볼 수 없어서 공유 서버 단위로 따로 본다)
  const { createShareHandler } = await import('../lib/share/server.mjs');
  const token = 'x'.repeat(43);
  const hd = createShareHandler({ token, expiresAt: Date.now() + 60_000, snapshot: async () => ({ kind: 'dash', sessions: [] }), assets: {}, limits: { viewers: 20, viewerIdleMs: 8000, windowMs: 10_000, requests: 999, inflight: 40, viewersPerIp: 99, requestsPerIp: 999 } });
  hd.allowHost('h.local');
  hd.presence.set(true);
  const codes = [];
  for (let i = 0; i < 11; i++) {
    const res = await new Promise((resolve) => { const r = { headersSent: false, writeHead(c) { this.code = c; return this; }, setHeader() {}, end() { resolve(this.code); } }; hd.handle({ method: 'GET', url: `/s/${token}/feed?v=${String(i).padStart(16, 'a')}`, headers: { host: 'h.local' }, socket: {} }, r); });
    codes.push(res);
  }
  assert.deepEqual([codes.slice(0, 10).every((c) => c === 200), codes[10]], [true, 429]);
  hd.close();
});
