// 함께 보기 — 보는 위치(lib/share/presence.mjs · share/together.mjs POST presence { s } · share-api /api/share/{together,presence,kick}): 표시 전용 —
// 꼴 엄격(틀리면 버림) · 잠긴 · 짝 없는 세션을 보는 사람은 빠짐 · 이름표는 서버가(이메일 안 씀) · 보는 사람끼리도 보임 · 기본 꺼짐 · 끄면 본문 전 404 ·
// 같은 출처 · json · 입장 쿠키 · 피드 먼저 · 내보내기(입장 세션 무효 + IP 10분) · 함께 보기는 보는 사람 10명 · 명령 · tmux · 어댑터와 이어지지 않음
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { parseView, createPresence } from '../lib/share/presence.mjs';
import { createShareApi } from '../lib/share-api.mjs';

const A = 'AAAAAAAAAAAAAAAA', B = 'BBBBBBBBBBBBBBBB';

test('꼴: { s: 불투명 id | null } 만 — 그 밖은 버림', () => {
  assert.deepEqual(parseView(JSON.stringify({ s: A })), { s: A });
  assert.deepEqual(parseView('{"s":null}'), { s: null });
  for (const bad of ['', 'x', '[]', '{}', '{"s":1}', '{"s":"short"}', `{"s":"${A}","x":1}`, '{"c":1}', '{"s":"../../etc/passw"}']) assert.equal(parseView(bad), null, bad);
});

test('표: 꺼져 있으면 아무것도 안 줌 · 주인 · 보는 사람 위치 · 나는 me · 잠긴 · 짝 없는 세션을 보는 사람은 빠짐(받을 때 · 내줄 때 모두) · 15초 지나면 빠짐 · 이름표 없으면 익명 번호', () => {
  let t = 1000;
  const known = new Set([A, B]);
  const p = createPresence({ known: (id) => known.has(id), now: () => t });
  p.owner(A);
  assert.deepEqual(p.views(), []); // 기본 꺼짐
  p.set(true);
  p.owner(A);
  p.viewer('v1', null, B);
  p.viewer('v2', { name: '민지' }, A);
  assert.deepEqual(p.views('v1'), [{ who: 'owner', s: A }, { who: { anon: 1 }, s: B, me: true }, { who: { name: '민지' }, s: A }]);
  known.delete(B); // B 가 잠김 — 그 세션을 보는 사람은 빠짐
  assert.deepEqual(p.views().map((v) => v.who.name ?? v.who.anon ?? v.who), ['owner', '민지']);
  p.viewer('v3', null, B); // 받을 때 짝 없음 → 보는 곳 없음
  known.add(B);
  assert.ok(!p.views().some((v) => v.who.anon === 2)); // 나중에 짝이 생겨도
  p.owner('ZZZZZZZZZZZZZZZZ'); // 주인도 짝 없는 세션이면 빠짐
  assert.ok(!p.views().some((v) => v.who === 'owner'));
  t += 16_000;
  assert.deepEqual(p.views(), []); // 15초 지남
  p.set(false); p.set(true);
  assert.equal(p.size(), 0); // 끄면 표를 비움
});

test('presence 만의 셈: 보는 사람마다 1초 3번 · 전체 10초 400번', () => {
  let t = 0;
  const p = createPresence({ now: () => t });
  assert.deepEqual([1, 2, 3, 4].map(() => p.allow('v1')), [true, true, true, false]);
  assert.equal(p.allow('v2'), true);
  t += 1000;
  assert.equal(p.allow('v1'), true);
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

test('끝까지: 기본 꺼짐(404) → 켜면 피드에 together · 입구 검사(출처 · json · 입장 · 피드 먼저) · 꼴 틀림 204 · 위치는 불투명 id(key 는 본체만) · 주인 위치 · 잠긴 세션은 빠짐 · 끄면 바로 404', async () => {
  const { api, viewer, locked } = await setup();
  const v1 = viewer();
  await v1.enter('민지');
  const list = JSON.parse((await v1.feed()).body);
  assert.equal(list.together, undefined);
  const front = list.snap.sessions.find((s) => s.title === 'Front').id;
  assert.equal((await v1.post(JSON.stringify({ s: front }))).status, 404); // 기본 꺼짐
  assert.equal((await call(api, '/api/share/presence', { s: 'claude:a' })).status, 409);
  assert.equal((await call(api, '/api/share/together', { on: true })).body.together, true);
  // 입구 검사
  assert.equal((await v1.post('{"s":null}', { origin: 'https://evil.example' })).status, 404);
  assert.equal((await v1.post('{"s":null}', { 'sec-fetch-site': 'cross-site' })).status, 404);
  assert.equal((await v1.post('{"s":null}', { 'content-type': 'text/plain' })).status, 404);
  assert.equal((await v1.post(JSON.stringify({ s: null, pad: 'x'.repeat(300) }))).status, 413);
  assert.equal((await viewer().post('{"s":null}')).status, 404); // 입장 없이
  const quiet = viewer(); await quiet.enter();
  assert.equal((await quiet.post('{"s":null}')).status, 404); // 피드 먼저
  assert.equal((await v1.post('{"s":"x"}')).status, 204); // 꼴 틀림 — 조용히 버림
  assert.equal((await v1.post(JSON.stringify({ s: front }))).status, 200);
  await call(api, '/api/share/presence', { s: 'claude:b' }); // 주인은 key 로
  const tg = JSON.parse((await v1.feed()).body).together;
  const back = list.snap.sessions.find((s) => s.title === 'Back').id;
  assert.deepEqual(tg.views, [{ who: 'owner', s: back }, { who: { name: '민지' }, s: front, me: true }]);
  assert.doesNotMatch(JSON.stringify(tg), /claude:/);
  assert.deepEqual([tg.chatOn, tg.canChat], [true, true]);
  // 주인은 key 로 받음
  const own = await call(api, '/api/share/presence', { s: 'claude:b', cs: 0 });
  assert.deepEqual(own.body.views, [{ who: 'owner', s: 'claude:b', me: true }, { who: { name: '민지' }, s: 'claude:a' }]);
  // 잠그면: 그 세션을 보는 사람(주인 포함)은 빠짐 — 주인이 4545 에서 풀고 보는 중이어도(공유는 전역 잠김 기준)
  locked.add('claude:a'); locked.add('claude:b');
  assert.deepEqual(JSON.parse((await v1.feed()).body).together.views, []);
  assert.deepEqual((await call(api, '/api/share/presence', { s: 'claude:b' })).body.views, []);
  locked.clear();
  // 끄면 바로 404 — 본문을 읽기 전에(큰 본문도 413 이 아니라 404)
  await call(api, '/api/share/together', { on: false });
  assert.equal((await v1.post('{"s":null}')).status, 404);
  assert.equal((await v1.post(JSON.stringify({ s: null, pad: 'x'.repeat(300) }))).status, 404);
  assert.equal(JSON.parse((await v1.feed()).body).together, undefined);
  await api.stop();
});

test('내보내기: 입장 세션을 없애고 그 IP 는 10분 막음(모든 경로 404) · 손잡이는 난수 · 새 PIN 도 고르면 발급 · 미리보기(local) 묶음은 IP 를 막지 않음 · 커서 모드는 보는 사람 10명', async () => {
  const { api, viewer, pin } = await setup();
  const v1 = viewer('203.0.113.7');
  await v1.enter('민지');
  await v1.feed();
  const st = (await call(api, '/api/share/together', { on: true })).body;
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
  hd.together.set(true);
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
  await call(api, '/api/share/together', { on: true });
  const a = v1.slow('{"s":');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await v1.post('{"s":null}')).status, 429); // 같은 사람 동시 둘째
  assert.equal((await v1.feed()).status, 200); // 피드 자리는 그대로
  await call(api, '/api/share/kick', { h: api.status().viewerList[0].h });
  a.finish('null}');
  assert.equal(await a.done, 404); // 기다리는 사이 내보냄 → 받지 않음
  await api.stop();
});

test('함께 보기 켜기: 보는 사람이 10명 넘으면 409 「10명 이하일 때」', async () => {
  const { api, viewer } = await setup();
  for (let i = 0; i < 11; i++) { const v = viewer(`198.51.100.${i + 1}`); await v.enter(`n${i}`); await v.feed(); }
  const r = await call(api, '/api/share/together', { on: true });
  assert.deepEqual([r.status, r.body.code], [409, 'viewers-over']);
  assert.match(r.body.error, /10명 이하/);
  await api.stop();
});

test('이메일 초대: presence 는 그 v 를 처음 본 곳(IP)에서만 — 남의 v 로 덮어쓰기 막기', async () => {
  const { api, viewer } = await setup({ mode: 'invite' });
  const me = viewer('192.0.2.10', 'me@example.com');
  await me.feed();
  await call(api, '/api/share/together', { on: true });
  assert.equal((await me.post('{"s":null}')).status, 200);
  const other = viewer('192.0.2.99', 'me@example.com');
  assert.equal((await other.req(`presence?v=${me.v}`, { method: 'POST', body: '{"s":null}', headers: { origin: `https://t.trycloudflare.com`, 'content-type': 'application/json' } })).status, 404);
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
  await call(api, '/api/share/together', { on: true });
  clock.t += 9_000; // 쉼 — seen 에서 빠짐
  await me.feed();
  const intruder = viewer('192.0.2.99', 'me@example.com');
  await intruder.feed();
  assert.equal((await intruder.req(`presence?v=${intruder.v}`, { method: 'POST', body: '{"s":null}', headers: { origin: 'https://t.trycloudflare.com', 'content-type': 'application/json' } })).status, 404); // 같은 이메일 다른 IP — 처음 본 곳이 아님(쉬어도 그대로)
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


test('채팅 끝까지: PIN + 닉네임은 쓸 수 있음(피드 together.chat 에 이름표 · 정리된 글) · 닉네임 없으면 403 · 주인은 「공유한 사람」 · cs 뒤 글만 · 채팅 끄면 403 · 위치는 그대로 · 끄면 404', async () => {
  const { api, viewer } = await setup();
  const named = viewer('203.0.113.80'); await named.enter('민지'); await named.feed();
  const anon = viewer('203.0.113.81'); await anon.enter(); await anon.feed();
  await call(api, '/api/share/together', { on: true });
  const say = (v, text) => v.req(`chat?v=${v.v}`, { method: 'POST', body: JSON.stringify({ text }), headers: { origin: 'https://t.trycloudflare.com', 'content-type': 'application/json' } });
  assert.equal((await say(named, '안녕‮하세요')).status, 200);
  const no = await say(anon, '익명');
  assert.deepEqual([no.status, JSON.parse(no.body)], [403, { name: false }]);
  assert.equal((await say(named, '바로 또')).status, 429); // 3초 1개
  assert.equal((await named.req(`chat?v=${named.v}`, { method: 'POST', body: '{"text":"x","more":1}', headers: { origin: 'https://t.trycloudflare.com', 'content-type': 'application/json' } })).status, 400);
  assert.deepEqual((await call(api, '/api/share/chat', { text: '주인 글' })).body, { n: 2 });
  const tg = JSON.parse((await anon.feed()).body).together;
  assert.deepEqual(tg.chat.map((m) => [m.n, m.who, m.text]), [[1, { name: '민지' }, '안녕 하세요'], [2, 'owner', '주인 글']]);
  assert.equal(tg.canChat, false); // 닉네임 없음
  assert.deepEqual(JSON.parse((await anon.req(`feed?v=${anon.v}&cs=1`)).body).together.chat.map((m) => m.n), [2]); // cs 뒤 글만
  assert.deepEqual(JSON.parse((await anon.req(`feed?v=${anon.v}&cs=abc`)).body).together.chat.length, 2); // 정수가 아니면 처음부터
  // 주인 쪽도 cs 뒤 글
  assert.deepEqual((await call(api, '/api/share/presence', { s: null, cs: 1 })).body.chat.map((m) => m.n), [2]);
  // 채팅 끄기: 위치는 그대로, 쓰기 403
  await call(api, '/api/share/chat-off', { off: true });
  await new Promise((r) => setTimeout(r, 3100));
  const off = await say(named, '꺼진 뒤');
  assert.deepEqual([off.status, JSON.parse(off.body)], [403, { off: true }]);
  assert.equal((await call(api, '/api/share/chat', { text: '주인도' })).status, 409);
  const tg2 = JSON.parse((await named.feed()).body).together;
  assert.deepEqual([tg2.chatOn, tg2.canChat, tg2.chat.length], [false, false, 2]); // 지난 글은 그대로
  assert.equal((await named.post('{"s":null}')).status, 200); // 위치는 그대로
  await call(api, '/api/share/together', { on: false });
  assert.equal((await say(named, '끈 뒤')).status, 404);
  await api.stop();
});

test('채팅 · 이메일 초대: 읽기만(쓰기 403 invite · canChat false) · 이름표는 익명 번호(이메일 안 씀)', async () => {
  const { api, viewer } = await setup({ mode: 'invite' });
  const me = viewer('192.0.2.30', 'me@example.com');
  await me.feed();
  await call(api, '/api/share/together', { on: true });
  const r = await me.req(`chat?v=${me.v}`, { method: 'POST', body: JSON.stringify({ text: '안녕' }), headers: { origin: 'https://t.trycloudflare.com', 'content-type': 'application/json' } });
  assert.deepEqual([r.status, JSON.parse(r.body)], [403, { invite: true }]);
  const front = JSON.parse((await me.feed()).body).snap.sessions[0].id;
  await me.post(JSON.stringify({ s: front }));
  const tg = JSON.parse((await me.feed()).body).together;
  assert.equal(tg.canChat, false);
  assert.deepEqual(tg.views.map((v) => v.who), [{ anon: 1 }]);
  assert.doesNotMatch(JSON.stringify(tg), /example\.com/);
  await api.stop();
});

test('함께 보기 POST 사전 셈(보안 검토 L2): 셈 없이 갈라지던 POST 도 IP 당 10초 상한(입장 안 한 404 POST 도 셈) — 넘으면 429 · 10초 뒤 다시', async () => {
  const { createShareHandler } = await import('../lib/share/server.mjs');
  const token = 'w'.repeat(43);
  let t = 3_000_000;
  const hd = createShareHandler({ token, expiresAt: t + 3_600_000, now: () => t, snapshot: async () => ({ kind: 'dash', sessions: [] }), assets: {}, limits: { viewers: 20, viewerIdleMs: 8000, windowMs: 10_000, requests: 300, inflight: 40, viewersPerIp: 3, requestsPerIp: 5 } });
  hd.allowHost('h.local');
  hd.together.set(true);
  const srv = http.createServer((q, r) => hd.handle(q, r));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const post = () => new Promise((resolve) => { const q = http.request({ host: '127.0.0.1', port: srv.address().port, method: 'POST', path: `/s/${token}/presence?v=${'cd'.repeat(8)}`, headers: { host: 'h.local', origin: 'http://h.local', 'content-type': 'application/json' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); q.end('{"s":null}'); });
  try {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push(await post());
    assert.deepEqual(codes, [404, 404, 404, 404, 404, 429, 429]); // 피드 먼저가 아니라 404 여도 센다
    t += 11_000;
    assert.equal(await post(), 404);
  } finally { srv.close(); srv.closeAllConnections(); hd.close(); }
});

test('새 공유는 새 채팅 · 위치 표(앞 공유의 글이 4545 에 남던 버그): 공유 A 에서 글 → 끄고 공유 B → 빈 채팅 · 글 번호는 1 부터 · 함께 보기를 끄면 글이 지워진다', async () => {
  const { api } = await setup();
  await call(api, '/api/share/together', { on: true });
  assert.deepEqual((await call(api, '/api/share/chat', { text: '공유 A 글' })).body, { n: 1 });
  await call(api, '/api/share/presence', { s: 'claude:a', cs: 0 });
  await new Promise((r) => setTimeout(r, 3100));
  assert.deepEqual((await call(api, '/api/share/chat', { text: '또' })).body, { n: 2 });
  const startedA = api.status().startedAt;
  await api.stop();
  const r = await call(api, '/api/share/start', { kind: 'dash', mode: 'pin', minutes: 15 });
  assert.equal(r.status, 200);
  await call(api, '/api/share/together', { on: true });
  const b = (await call(api, '/api/share/presence', { s: null, cs: 0 })).body;
  assert.deepEqual([b.chat, b.views], [[], []]); // 앞 공유의 글 · 위치를 이어받지 않음
  assert.deepEqual((await call(api, '/api/share/chat', { text: '공유 B 첫 글' })).body, { n: 1 });
  assert.notEqual(api.status().startedAt, startedA); // 화면이 공유가 바뀐 걸 아는 표
  // 같은 공유에서 함께 보기를 끄면 글이 지워진다(다시 켜면 빈 채)
  await call(api, '/api/share/together', { on: false });
  await call(api, '/api/share/together', { on: true });
  assert.deepEqual((await call(api, '/api/share/presence', { s: null, cs: 0 })).body.chat, []);
  await api.stop();
});
