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

test('꼴: { c: [id, fx, fy] } 또는 { c: null } 만 — 그 밖은 버림 · 노드 상자의 0.75배 둘레보다 멀면 숨김({ c: null })', () => {
  assert.deepEqual(parseCursor(JSON.stringify({ c: [A, 0.5, 1.75] })), { c: { id: A, fx: 0.5, fy: 1.75 } });
  for (const far of [[0.5, 9], [-0.8, 0.5], [0.5, 1.76], [2, 2]]) assert.deepEqual(parseCursor(JSON.stringify({ c: [A, ...far] })), { c: null }, String(far));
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
async function setup({ mode = 'pin', clock = null } = {}) {
  const locked = new Set();
  let port;
  const api = createShareApi({ ...(clock ? { now: () => clock.t } : {}),
    findSession: (k) => SESS.find((s) => s.key === k) ?? null, sessions: () => SESS, usage: () => null, promptHistory: async () => [],
    isLocked: (s) => locked.has(s.key), listen, cloudflared: () => '/x', publicDir: PUBLIC, names: [], log: () => {}, hooks: Object.assign(new EventEmitter(), { exit() {} }), graceMs: 0,
    tunnel: async (o) => { port = o.port; return { host: 't.trycloudflare.com', url: 'https://t.trycloudflare.com', stop: async () => {}, done: new Promise(() => {}) }; },
  });
  const r = await call(api, '/api/share/start', { kind: 'dash', mode, minutes: 15, ...(mode === 'invite' ? { emails: ['me@example.com'] } : {}) });
  const link = r.body.link, host = new URL(link).host, origin = `https://${host}`;
  const viewer = (ip = null, email = null) => {
    let jar = '';
    const extra = { ...(ip ? { 'cf-connecting-ip': ip } : {}), ...(email ? { 'cf-access-authenticated-user-email': email } : {}) };
    const v = Array.from({ length: 16 }, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]).join('');
    const req = (p, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve) => {
      const u = new URL(link + p);
      const q = http.request({ host: '127.0.0.1', port, method, path: u.pathname + u.search, headers: { host, ...(jar ? { cookie: jar } : {}), ...extra, ...headers } }, (res) => { let b = ''; res.on('data', (x) => (b += x)).on('end', () => { if (res.headers['set-cookie']) jar = res.headers['set-cookie'][0].split(';')[0]; resolve({ status: res.statusCode, body: b }); }); });
      q.end(body);
    });
    const post = (body, headers = {}) => req(`presence?v=${v}`, { method: 'POST', body, headers: { origin, 'content-type': 'application/json', ...headers } });
    // 본문을 일부만 보내고 멈춘 presence(느린 본문) — finish(나머지) 로 끝낸다
    const slow = (part) => { let q; const done = new Promise((resolve) => { const u = new URL(`${link}presence?v=${v}`); q = http.request({ host: '127.0.0.1', port, method: 'POST', path: u.pathname + u.search, headers: { host, origin, 'content-type': 'application/json', ...(jar ? { cookie: jar } : {}), ...extra } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); q.on('error', () => resolve('error')); q.flushHeaders(); q.write(part); }); return { done, finish: (rest) => q.end(rest) }; };
    return { v, req, post, slow, enter: (name) => req('enter', { method: 'POST', body: JSON.stringify({ pin: api.status().pin, ...(name ? { name } : {}) }), headers: { origin, 'content-type': 'application/json' } }), feed: () => req(`feed?v=${v}`) };
  };
  return { api, viewer, locked, pin: () => api.status().pin };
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

test('내보내기: 입장 세션을 없애고 그 IP 는 10분 막음(모든 경로 404) · 손잡이는 난수 · 새 PIN 도 고르면 발급 · 미리보기(local) 묶음은 IP 를 막지 않음 · 커서 모드는 보는 사람 10명', async () => {
  const { api, viewer, pin } = await setup();
  const v1 = viewer('203.0.113.7');
  await v1.enter('민지');
  await v1.feed();
  const st = (await call(api, '/api/share/cursors', { on: true })).body;
  const h = st.viewerList[0].h;
  assert.match(h, /^[a-f0-9]{16}$/);
  assert.equal((await call(api, '/api/share/kick', { h: 'nope' })).status, 404);
  const pin0 = pin();
  assert.equal((await call(api, '/api/share/kick', { h, newPin: true })).status, 200);
  assert.notEqual(pin(), pin0); // 새 PIN
  assert.equal((await v1.feed()).status, 404);
  assert.equal((await viewer('203.0.113.7').enter('다시')).status, 404); // 같은 IP 새 입장도
  // 미리보기(터널 IP 머리글 없음 → 'unknown' 묶음): IP 는 막지 않고 입장 세션만 없앰 — 주인 · 여러 사람이 한 묶음이라
  const local = viewer();
  await local.enter('로컬');
  await local.feed();
  const lh = api.status().viewerList.find((x) => x.name === '로컬').h;
  assert.equal((await call(api, '/api/share/kick', { h: lh })).status, 200);
  assert.equal((await local.feed()).status, 401); // 입장 세션 없음 → 입장 화면
  assert.equal((await viewer().enter('다시')).status, 200); // 같은 묶음에서 다시 입장 가능(IP 를 막지 않음)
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

test('내보내기: 잠깐(8초) 쉬어 seen 에서 빠진 보는 사람도 같은 손잡이로 내보냄(입장 세션 삭제)', async () => {
  const clock = { t: Date.now() };
  const { api, viewer } = await setup({ clock });
  const v1 = viewer('203.0.113.8');
  await v1.enter('쉼');
  await v1.feed();
  const h = api.status().viewerList[0].h;
  clock.t += 9_000; // 쉼
  assert.equal(api.status().viewers, 0);
  assert.equal((await call(api, '/api/share/kick', { h })).status, 200);
  assert.equal((await v1.feed()).status, 404); // IP 막힘
  await api.stop();
});

test('느린 본문: presence 는 공용 자리를 쓰지 않고 보는 사람마다 동시 1 — 기다리는 사이 내보내면 그 요청은 줄을 만들지 않음(404)', async () => {
  const { api, viewer } = await setup();
  const v1 = viewer('203.0.113.9');
  await v1.enter('느림');
  await v1.feed();
  await call(api, '/api/share/cursors', { on: true });
  const a = v1.slow('{"c":');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await v1.post('{"c":null}')).status, 429); // 같은 사람 동시 둘째
  assert.equal((await v1.feed()).status, 200); // 피드 자리는 그대로
  await call(api, '/api/share/kick', { h: api.status().viewerList[0].h });
  a.finish('null}');
  assert.equal(await a.done, 404); // 기다리는 사이 내보냄 → 받지 않음
  await api.stop();
});

test('커서 켜기: 보는 사람이 10명 넘으면 409 「10명 이하일 때」', async () => {
  const { api, viewer } = await setup();
  for (let i = 0; i < 11; i++) { const v = viewer(`198.51.100.${i + 1}`); await v.enter(`n${i}`); await v.feed(); }
  const r = await call(api, '/api/share/cursors', { on: true });
  assert.deepEqual([r.status, r.body.code], [409, 'viewers-over']);
  assert.match(r.body.error, /10명 이하/);
  await api.stop();
});

test('이메일 초대: presence 는 그 v 를 처음 본 곳(IP)에서만 — 남의 v 로 덮어쓰기 막기', async () => {
  const { api, viewer } = await setup({ mode: 'invite' });
  const me = viewer('192.0.2.10', 'me@example.com');
  await me.feed();
  await call(api, '/api/share/cursors', { on: true });
  assert.equal((await me.post('{"c":null}')).status, 200);
  const other = viewer('192.0.2.99', 'me@example.com');
  assert.equal((await other.req(`presence?v=${me.v}`, { method: 'POST', body: '{"c":null}', headers: { origin: `https://t.trycloudflare.com`, 'content-type': 'application/json' } })).status, 404);
  await api.stop();
});

test('표 줄이기: 8초 조용한 줄은 지우고 50줄까지', () => {
  let t = 0;
  const p = createPresence({ known: () => true, now: () => t });
  p.set(true);
  for (let i = 0; i < 60; i++) p.viewer(`v${i}`, null, { id: A, fx: 0, fy: 0 });
  assert.equal(p.size(), 100); // 줄 · 익명 번호 각각 50까지
  t += 20_000;
  p.viewer('new', null, null);
  assert.equal(p.size(), 2); // 옛 줄 · 번호 모두 지워짐 — 새 줄 하나 + 그 익명 번호
});

test('이메일 초대 내보내기: 그 이메일은 이 공유가 끝날 때까지 — 다른 IP 로 와도 404(다른 이메일은 그대로) · 손잡이 표의 firstIp 는 8초 쉬어도 그대로', async () => {
  const clock = { t: Date.now() };
  const { api, viewer } = await setup({ mode: 'invite', clock });
  const me = viewer('192.0.2.10', 'me@example.com');
  await me.feed();
  await call(api, '/api/share/cursors', { on: true });
  clock.t += 9_000; // 쉼 — seen 에서 빠짐
  await me.feed();
  const intruder = viewer('192.0.2.99', 'me@example.com');
  await intruder.feed();
  assert.equal((await intruder.req(`presence?v=${intruder.v}`, { method: 'POST', body: '{"c":null}', headers: { origin: 'https://t.trycloudflare.com', 'content-type': 'application/json' } })).status, 404); // 같은 이메일 다른 IP — 처음 본 곳이 아님(쉬어도 그대로)
  const h = api.status().viewerList.find((x) => x.kind === 'email').h;
  assert.equal((await call(api, '/api/share/kick', { h })).status, 200);
  assert.equal((await viewer('203.0.113.50', 'me@example.com').feed()).status, 404); // 휴대폰 데이터 · VPN 으로 와도
  assert.equal((await viewer('203.0.113.51', 'other@example.com').feed()).status, 200); // 다른 이메일은 그대로
  const st = JSON.stringify(api.status());
  assert.ok(!st.includes('banned'), '응답에 막은 목록 없음');
  await api.stop();
});

test('손잡이 표 상한: 지울 키는 지금 만든 것 · 살아 있는 것을 건너뛴 가장 오래된 것(다 살아 있으면 맨 앞)', async () => {
  const { evictKey } = await import('../lib/share/server.mjs');
  const live = new Set(['a', 'c']);
  assert.equal(evictKey(['a', 'b', 'c', 'd'], (k) => live.has(k), 'd'), 'b');
  assert.equal(evictKey(['a', 'c', 'd'], (k) => live.has(k), 'd'), 'a'); // 남은 게 모두 살아 있으면 가장 오래된 것
  assert.equal(evictKey(['d', 'x'], () => false, 'd'), 'x'); // 방금 만든 것은 지우지 않음
});

test('주인 커서가 노드에서 멀면(0.75배 둘레 밖) 원격에 숨김 · 가까우면 보임', async () => {
  const { api, viewer } = await setup();
  const v1 = viewer('203.0.113.70');
  await v1.enter('가');
  await v1.feed();
  await call(api, '/api/share/cursors', { on: true });
  await call(api, '/api/share/presence', { c: ['claude:a', 3, 0.5] }); // 멀리
  assert.deepEqual(JSON.parse((await v1.post('{"c":null}')).body).cursors, []);
  await call(api, '/api/share/presence', { c: ['claude:a', 1.2, -0.5] }); // 둘레 안
  await new Promise((r) => setTimeout(r, 550));
  assert.equal(JSON.parse((await v1.post('{"c":null}')).body).cursors.length, 1);
  await api.stop();
});
