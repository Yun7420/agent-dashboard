// lib/share-api.mjs: 본체 쪽 공유 관리 — 입력 검사 · 동시에 하나 · 끄면(만료 · 터널 끝 · 본체 종료) 바로 404 · 자기 자식만 끄기.
// 터널은 가짜(주소만 돌려주는 함수), 공유 서버는 시험 안에서 연 진짜 http 서버로
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createShareApi, readAssets, machineNames, SHARE_MINUTES } from '../lib/share-api.mjs';
import fs from 'node:fs';
import os from 'node:os';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const servers = [];
const listen = (handler) => new Promise((resolve) => {
  const srv = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ port: srv.address().port, close: () => new Promise((r) => { srv.close(r); srv.closeAllConnections(); }), onError: (fn) => srv.on('error', fn) }));
  servers.push(srv);
});
after(() => servers.forEach((s) => s.close()));

function setup({ bin = '/fake/cloudflared', tunnelFail = false, keepOpen = false, graceMs = 0, gate = null, extra = {} } = {}) {
  const hooks = new EventEmitter();
  hooks.exit = (code) => hooks.emit('exited', code);
  const tunnels = [];
  const logs = [];
  let clock = 1_000_000;
  const sessions = { 'claude:a': { key: 'claude:a', title: 'Frontend', status: 'working', tool: 'claude', changes: { commands: [] } }, 'claude:b': { key: 'claude:b', title: 'Backend', status: 'idle', tool: 'claude' } };
  const tunnel = async ({ bin: b, port, emails }) => {
    if (tunnelFail) throw new Error('터널 실패');
    if (gate) await gate; // 켜는 중(터널이 뜨기를 기다림)
    let end;
    const t = { bin: b, port, emails, host: `t${tunnels.length}.trycloudflare.com`, stopped: 0, done: new Promise((r) => (end = r)) };
    t.url = `https://${t.host}`;
    t.stop = () => { t.stopped++; end({ code: 0 }); return t.done; };
    t.end = end;
    tunnels.push(t);
    return t;
  };
  const api = createShareApi({
    findSession: (k) => sessions[k] ?? null,
    promptHistory: async (k) => [{ at: '2026-12-02T00:00:00Z', prompt: `${k} 요청 /Users/me/p hansang@Hans-MBP`, reply: 'password=hunter2xx', tools: 1 }], names: ['hansang', 'Hans-MBP'],
    listen: keepOpen ? async (hd) => ({ ...(await listen(hd)), close: () => new Promise(() => {}) }) : listen, cloudflared: () => bin, publicDir: PUBLIC, tunnel, now: () => clock, log: (...a) => logs.push(a.join(' ')), hooks, graceMs, ...extra,
  });
  return { api, hooks, tunnels, logs, sessions, tick: (ms) => (clock += ms) };
}

// 경로 처리 함수를 가짜 요청으로 부른다(본체 로그인 검사는 server.mjs 의 handle 이 이미 거친 뒤)
function call(api, method, path, body) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    Object.assign(req, { method, url: path, headers: { 'content-type': 'application/json', 'accept-language': 'ko' } });
    const res = { req, headersSent: false, writeHead(code, h) { this.code = code; this.h = h; this.headersSent = true; return this; }, end(b) { resolve({ status: this.code, body: JSON.parse(b || 'null') }); } };
    api.route(req, res, new URL(path, 'http://localhost')).catch((e) => resolve({ status: 'throw', body: e.message }));
    setImmediate(() => { if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body))); req.emit('end'); });
  });
}
// 링크는 터널 주소 — 시험에선 공유 서버에 127.0.0.1 로 직접(Host 는 터널 호스트로)
let jar = ''; // PIN 입장 쿠키(시험 하나에서 이어 씀)
const viaLocal = (t, link, path = '', { method = 'GET', body, headers = {} } = {}) => new Promise((resolve) => {
  const u = new URL(link + path);
  const r = http.request({ host: '127.0.0.1', port: t.port, method, path: u.pathname + u.search, headers: { host: u.host, ...(jar ? { cookie: jar } : {}), ...headers } }, (res) => { let b = ''; res.on('data', (c) => (b += c)).on('end', () => resolve({ status: res.statusCode, body: b, headers: res.headers })); });
  r.on('error', () => resolve({ status: 'closed', body: '' })); // 공유 서버가 이미 닫힘
  r.end(body);
});
// 보기 페이지의 입장 화면처럼 PIN 을 넣고 쿠키를 받는다(터널 호스트 = https 출처)
async function enterPin(t, link, pin) {
  const r = await viaLocal(t, link, 'enter', { method: 'POST', body: JSON.stringify({ pin }), headers: { origin: `https://${new URL(link).host}`, 'content-type': 'application/json' } });
  jar = r.headers?.['set-cookie']?.[0]?.split(';')[0] ?? '';
  return r;
}

test('켜기: 링크 + PIN 1시간 → 링크(https://<터널>/s/<43글자>/) · 상태 · 보기 페이지와 가림 처리된 피드, 끄면 바로 404 · 자식 터널 끔', async () => {
  const { api, tunnels, hooks } = setup();
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.link, /^https:\/\/t0\.trycloudflare\.com\/s\/[A-Za-z0-9_-]{43}\/$/);
  assert.equal(r.body.expiresAt - r.body.now, 60 * 60_000);
  assert.equal(r.body.mode, 'pin');
  assert.match(r.body.pin, /^\d{6}$/); // 공유 창에만 — 링크에는 없다
  assert.ok(!r.body.link.includes(r.body.pin));
  assert.deepEqual(tunnels[0].emails, []);
  assert.equal(hooks.listenerCount('exit'), 1);
  assert.equal(hooks.listenerCount('SIGTERM'), 1);
  const page = await viaLocal(tunnels[0], r.body.link);
  assert.equal(page.status, 200);
  assert.match(page.body, /share\.js/);
  jar = '';
  assert.equal((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).status, 401); // 입장 전
  assert.equal((await enterPin(tunnels[0], r.body.link, r.body.pin)).status, 200);
  const feed = JSON.parse((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).body);
  assert.equal(feed.snap.title, 'Frontend');
  assert.equal(feed.snap.turns[0].prompt, 'claude:a 요청 ~/p ••••@••••'); // 이 Mac 의 사용자 · 호스트 이름도
  assert.equal(feed.snap.turns[0].reply, 'password=••••');
  const st = await call(api, 'GET', '/api/share');
  assert.equal(st.body.on, true);
  assert.equal(st.body.viewers, 1);
  assert.equal(st.body.cloudflared.installCmd, 'brew install cloudflared');
  const off = await call(api, 'POST', '/api/share/stop');
  assert.equal(off.body.on, false);
  assert.equal(tunnels[0].stopped, 1);
  await new Promise((res) => setTimeout(res, 50)); // 공유 서버가 닫힐 때까지
  assert.equal(hooks.listenerCount('exit'), 0); // 끄면 종료 훅도 뗀다
  assert.equal(hooks.listenerCount('SIGTERM'), 0);
});

test('끈 뒤 404: 공유 서버가 닫히기 전에 들어온 요청도 내용 없이 404 — 처리 함수를 먼저 닫는다', async () => {
  const { api, tunnels } = setup({ keepOpen: true }); // 공유 서버 · 터널이 끝나기를 오래 기다리는 사이
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  const t = tunnels[0];
  t.stop = () => new Promise(() => {});
  await enterPin(t, r.body.link, r.body.pin);
  assert.equal((await viaLocal(t, r.body.link, 'feed?v=0123456789abcdef')).status, 200);
  void api.stop();
  for (const p of ['', 'feed?v=0123456789abcdef', 'share.js']) assert.equal((await viaLocal(t, r.body.link, p)).status, 404, p);
});

test('끈 뒤 잠깐(grace): 응답은 바로 꺼짐, 그동안 링크는 404(보기 페이지가 「끝났어요」로) · 터널은 그 뒤에 끄고 종료 훅도 그때 뗀다', async () => {
  const { api, tunnels, hooks } = setup({ graceMs: 300 });
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  const off = await call(api, 'POST', '/api/share/stop');
  assert.equal(off.body.on, false);
  assert.equal(tunnels[0].stopped, 0);
  assert.equal(hooks.listenerCount('SIGTERM'), 1); // 기다리는 동안 본체가 끝나도 터널을 끈다
  assert.equal((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).status, 404);
  await new Promise((res) => setTimeout(res, 450));
  assert.equal(tunnels[0].stopped, 1);
  assert.equal(hooks.listenerCount('SIGTERM'), 0);
  assert.equal((await viaLocal(tunnels[0], r.body.link)).status, 'closed');
});

test('초대 모드: 이메일 검사 뒤 터널에 넘김 · 검사 실패(옵션 꼴 · 빈 목록)는 400 이고 터널을 띄우지 않는다', async () => {
  const { api, tunnels } = setup();
  for (const emails of [['--url=http://evil'], [], ['a@x.com,b@y.com'], 'a@x.com']) {
    const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'invite', emails, minutes: 60 });
    assert.equal(r.status, 400, JSON.stringify(emails));
  }
  assert.equal(tunnels.length, 0);
  const ok = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'invite', emails: ['Me@Example.com'], minutes: 240 });
  assert.equal(ok.status, 200);
  assert.deepEqual(tunnels[0].emails, ['me@example.com']);
  assert.deepEqual(ok.body.emails, ['me@example.com']);
  await api.stop();
});

test('입력 검사: 세션 · 방식 · 시간(15 · 60 · 240 만) · 목록에 없는 세션 404 · 본문 아님 400', async () => {
  const { api, tunnels } = setup();
  const bad = [[{ key: '../x', mode: 'pin', minutes: 60 }, 400], [{ key: 'claude:zz', mode: 'pin', minutes: 60 }, 404], [{ key: 'claude:a', mode: 'edit', minutes: 60 }, 400], [{ key: 'claude:a', mode: 'pin', minutes: 30 }, 400], [{ key: 'claude:a', mode: 'pin', minutes: '60' }, 400], [[1], 400]];
  for (const [body, code] of bad) assert.equal((await call(api, 'POST', '/api/share/start', body)).status, code, JSON.stringify(body));
  assert.equal(tunnels.length, 0);
  assert.deepEqual(SHARE_MINUTES, [15, 60, 240]);
  assert.equal((await call(api, 'POST', '/api/share/nope', {})).status, 404);
  assert.equal((await call(api, 'PUT', '/api/share/start', {})).status, 404);
});

test('cloudflared 없음: 409 code no-cloudflared + 설치 안내(명령 · 공식 페이지), 상태에 installed false', async () => {
  const { api, tunnels } = setup({ bin: null });
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'no-cloudflared');
  assert.match(r.body.error, /brew install cloudflared/);
  const st = await call(api, 'GET', '/api/share');
  assert.deepEqual(st.body.cloudflared, { installed: false, version: null, installCmd: 'brew install cloudflared', installUrl: 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/' });
  assert.equal(tunnels.length, 0);
});

test('동시에 하나: 켜져 있으면 409 busy, replace 면 앞의 것을 끄고(그 터널만) 새로 · 터널 실패면 502 · 공유 서버도 닫힘', async () => {
  const { api, tunnels } = setup();
  await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  const busy = await call(api, 'POST', '/api/share/start', { key: 'claude:b', mode: 'pin', minutes: 60 });
  assert.equal(busy.status, 409);
  assert.equal(busy.body.code, 'busy');
  const next = await call(api, 'POST', '/api/share/start', { key: 'claude:b', mode: 'pin', minutes: 60, replace: true });
  assert.equal(next.status, 200);
  assert.equal(next.body.title, 'Backend');
  assert.deepEqual(tunnels.map((t) => t.stopped), [1, 0]);
  await api.stop();
  const f = setup({ tunnelFail: true });
  const r = await call(f.api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  assert.equal(r.status, 502);
  assert.equal((await call(f.api, 'GET', '/api/share')).body.on, false);
});

test('저절로 끝남: 만료 시각 · 터널(cloudflared)이 먼저 끝남 → 상태 꺼짐, 그 뒤 링크 404', async () => {
  const { api, tunnels, tick } = setup();
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  tick(15 * 60_000);
  assert.equal((await viaLocal(tunnels[0], r.body.link)).status, 404); // 만료 시각이 지나면 타이머 전에도 404
  tunnels[0].end({ code: 1 }); // 터널이 끝남
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(api.status().on, false);
});

test('본체 종료: 공유 중 exit · SIGTERM · SIGINT 를 받으면 자식 터널을 끄고(SIGTERM 은 143 으로 끝냄) — 공유가 없으면 훅도 없다', async () => {
  const { api, hooks, tunnels } = setup();
  assert.equal(hooks.listenerCount('SIGINT'), 0);
  await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  const codes = [];
  hooks.on('exited', (c) => codes.push(c));
  hooks.emit('SIGTERM', 'SIGTERM');
  assert.deepEqual(codes, [143]);
  assert.equal(tunnels[0].stopped, 1);
  hooks.emit('exit');
  assert.equal(tunnels[0].stopped, 2); // 이미 끝난 자식에 다시 — 가짜 터널은 세기만(진짜 stop 은 끝났으면 아무것도 안 함)
  await api.stop();
});

test('보기 페이지 파일: public/share 셋 + 색 토큰 · 마크다운만 — 본체 화면 js(채팅 · 승인 · apiFetch)는 싣지 않는다', () => {
  const a = readAssets(PUBLIC);
  assert.deepEqual(Object.keys(a).sort(), ['base.css', 'dash.js', 'dict.js', 'index.html', 'md.js', 'org.css', 'org.js', 'share.css', 'share.js', 'together.css', 'together.js', 'wide.css', 'wide.js']);
  const js = String(a['share.js'].body) + String(a['dash.js'].body) + String(a['org.js'].body) + String(a['together.js'].body) + String(a['wide.js'].body) + String(a['md.js'].body) + String(a['dict.js'].body);
  for (const word of ['apiFetch', '/api/', 'EventSource', 'X-Dashboard-Request', 'approve', 'sendChat']) assert.ok(!js.includes(word), word);
  const html = String(a['index.html'].body);
  assert.doesNotMatch(html, /<script>|<script [^>]*>[^<]|\son\w+=|javascript:/i); // 인라인 스크립트 · 이벤트 속성 없음(CSP)
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.match(m[1], /^\.\/[\w.-]*$/, m[1]); // 모두 같은 폴더 상대 주소(토큰이 페이지 글자에 없음)
});

test('켜는 중에 끄기: 터널이 뜨기 전에 「공유 끄기」가 오면 뜨자마자 정리 — 409 cancelled · 상태 꺼짐 · 종료 훅 없음', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { api, tunnels, hooks, logs } = setup({ gate });
  const starting = call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(api.status().starting, true);
  const off = await call(api, 'POST', '/api/share/stop');
  assert.equal(off.body.on, false);
  release();
  const r = await starting;
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'cancelled');
  assert.equal(tunnels[0].stopped, 1); // 뜬 터널은 바로 끔
  assert.equal(api.status().on, false);
  assert.equal(hooks.listenerCount('SIGTERM'), 0);
  assert.ok(logs.some((l) => l.includes('켜는 중에 꺼서 정리')));
  const again = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 }); // 다음 켜기는 정상
  assert.equal(again.status, 200);
  await api.stop();
});

test('데모 모드: 기본은 가짜 터널(.invalid · cloudflared 없어도) — DASHBOARD_DEMO_REAL_TUNNEL(realTunnel) 일 때만 진짜 cloudflared 를 찾는다', async () => {
  const base = { findSession: () => ({ key: 'claude:a', title: 'A', status: 'idle' }), promptHistory: async () => [], listen, cloudflared: () => null, publicDir: PUBLIC, log: () => {}, hooks: new EventEmitter(), graceMs: 0 };
  const demo = createShareApi({ ...base, demo: true });
  const st = await call(demo, 'GET', '/api/share');
  assert.equal(st.body.cloudflared.installed, true);
  const r = await call(demo, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  assert.equal(r.status, 200);
  assert.match(r.body.link, /^https:\/\/demo-link\.invalid\/s\/[A-Za-z0-9_-]{43}\/$/);
  await demo.stop();
  const real = createShareApi({ ...base, demo: true, realTunnel: true });
  assert.equal((await call(real, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 })).body.code, 'no-cloudflared');
  const prod = createShareApi({ ...base, demo: false });
  assert.equal((await call(prod, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 })).body.code, 'no-cloudflared'); // 실제 모드는 가짜를 쓰지 않음
  assert.match(fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8'), /demo: DEMO, realTunnel: process\.env\.DASHBOARD_DEMO_REAL_TUNNEL === '1'/);
});

test('이 Mac 이름: machineNames 는 사용자 · 호스트(짧은 이름 포함)를 넘기고, 공유 구역은 os 를 부르지 않는다', () => {
  const n = machineNames();
  assert.ok(n.includes(os.hostname()) && n.includes(os.hostname().split('.')[0]));
  assert.ok(n.includes(os.userInfo().username));
});

test('미리보기 봇: 보기 페이지 HTML 에는 대화 · 세션 이름이 없고(JS 폴링으로만 옴) · 페이지 · 파일 요청은 보는 사람으로 세지 않는다 · 링크가 나온 시각(startedAt)', async () => {
  const { api, tunnels } = setup();
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  assert.equal(r.body.startedAt, r.body.now);
  for (const p of ['', 'share.js', 'dash.js', 'share.css', 'base.css', 'md.js', 'dict.js']) {
    const x = await viaLocal(tunnels[0], r.body.link, p);
    assert.equal(x.status, 200, p);
    for (const leak of ['Frontend', 'claude:a', 'hunter2xx', 'Hans-MBP']) assert.ok(!x.body.includes(leak), `${p || 'index.html'} 에 ${leak}`);
  }
  assert.equal(api.status().viewers, 0); // JS 를 실행하지 않는 봇(페이지만 가져감)은 자리를 차지하지 않는다
  const html = (await viaLocal(tunnels[0], r.body.link)).body;
  assert.doesNotMatch(html, /og:|twitter:|<meta name="description"/); // 미리보기 카드에 쓸 내용 메타 없음 — 제목은 고정 「Agent Dashboard」
  assert.match(html, /<title>Agent Dashboard<\/title>/);
  await api.stop();
});

test('게시 잠금 · PIN: 「public」 은 서버가 400(public-locked) · PIN 은 6자리로 상태(로그인한 공유 창)에만, 로그 · 링크 · 보기 페이지에는 없다', async () => {
  const { api, tunnels, logs } = setup();
  const pub = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'public', minutes: 60 });
  assert.equal(pub.status, 400);
  assert.equal(pub.body.code, 'public-locked');
  assert.equal(tunnels.length, 0);
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  const { pin, link } = r.body;
  assert.ok(!logs.join('\n').includes(pin), logs.join('\n'));
  assert.ok(!link.includes(pin));
  for (const p of ['', 'share.js', 'dash.js', 'dict.js', 'md.js']) assert.ok(!(await viaLocal(tunnels[0], link, p)).body.includes(pin), p);
  await api.stop();
});

test('PIN 을 전체로 많이 틀리면: 공유는 켜진 채 새 입장만 막힘(frozen) · 로그 「새 입장을 막았어요」 · 들어온 사람은 계속 · 새 PIN 발급으로 다시 열림', async () => {
  const { api, tunnels, logs } = setup();
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  const origin = { origin: `https://${new URL(r.body.link).host}`, 'content-type': 'application/json' };
  const ok = await viaLocal(tunnels[0], r.body.link, 'enter', { method: 'POST', body: JSON.stringify({ pin: r.body.pin }), headers: { ...origin, 'cf-connecting-ip': '10.9.9.9' } });
  const inside = ok.headers['set-cookie'][0].split(';')[0];
  const wrong = r.body.pin === '000000' ? '111111' : '000000';
  for (let i = 0; i < 30; i++) await viaLocal(tunnels[0], r.body.link, 'enter', { method: 'POST', body: JSON.stringify({ pin: wrong }), headers: { ...origin, 'cf-connecting-ip': `10.0.${i}.1` } });
  const st = api.status();
  assert.equal(st.on, true);
  assert.equal(st.frozen, true);
  assert.equal(tunnels[0].stopped, 0);
  assert.ok(logs.some((l) => l.includes('[공유] PIN 을 여러 번 틀려 새 입장을 막았어요')));
  jar = inside;
  assert.equal((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).status, 200);
  const np = await call(api, 'POST', '/api/share/new-pin');
  assert.equal(np.status, 200);
  assert.equal(np.body.frozen, false);
  assert.match(np.body.pin, /^\d{6}$/);
  assert.ok(logs.some((l) => l.includes('[공유] 새 PIN 을 발급했어요')) && !logs.join('\n').includes(np.body.pin));
  assert.equal((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).status, 200); // 들어온 사람은 그대로
  jar = '';
  assert.equal((await enterPin(tunnels[0], r.body.link, np.body.pin)).status, 200);
  await api.stop();
  assert.equal((await call(api, 'POST', '/api/share/new-pin')).status, 409); // 링크 + PIN 공유가 없으면
});

test('보는 사람 목록: PIN 으로 들어온 닉네임이 상태의 viewerList 에(공유 창만)', async () => {
  const { api, tunnels } = setup();
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  const e = await viaLocal(tunnels[0], r.body.link, 'enter', { method: 'POST', body: JSON.stringify({ pin: r.body.pin, name: 'Jane' }), headers: { origin: `https://${new URL(r.body.link).host}`, 'content-type': 'application/json' } });
  jar = e.headers['set-cookie'][0].split(';')[0];
  await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef');
  assert.deepEqual(api.status().viewerList.map(({ h, ...r }) => r), [{ name: 'Jane', kind: 'typed' }]);
  jar = '';
  await api.stop();
});

test('공유 중에 잠기면: 스냅샷마다 다시 확인해 빈 판(대화 · 이름 없음) — 공유를 끄는 길이 늦거나 빠져도 내용이 나가지 않게', async () => {
  let locked = false;
  const { api, tunnels, tick } = setup({ extra: { isLocked: () => locked } });
  const r = await call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 60 });
  await enterPin(tunnels[0], r.body.link, r.body.pin);
  assert.equal(JSON.parse((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).body).snap.turns.length, 1);
  locked = true;
  tick(2000); // 스냅샷 캐시(1.5초) 뒤
  const snap = JSON.parse((await viaLocal(tunnels[0], r.body.link, 'feed?v=0123456789abcdef')).body).snap;
  assert.deepEqual([snap.turns, snap.title, snap.status], [[], '', 'ended']);
  const refused = await call(api, 'POST', '/api/share/start', { key: 'claude:b', mode: 'pin', minutes: 60, replace: true });
  assert.equal(refused.status, 423); // 잠긴 세션은 시작 거절
  jar = '';
  await api.stop();
});

// Cloudflare 의 일시 거절(429): 가짜 터널이 정해진 횟수만큼 cloudflared 가 끝난 것처럼 거절한 뒤 성공
const BUSY = 'cloudflared 가 끝났어요(코드 1) quick tunnel provisioning failed with status 429: [10000] Tunnelstore request failed';
function flaky(fails, err = BUSY) {
  let n = 0;
  const attempts = [];
  return { attempts, tunnel: async ({ port, emails }) => { attempts.push(Date.now()); if (n++ < fails) throw new Error(err); let end; return { port, emails, host: 'ok.trycloudflare.com', url: 'https://ok.trycloudflare.com', stop: () => { end?.({ code: 0 }); return Promise.resolve(); }, done: new Promise((r) => (end = r)) }; } };
}
const quick = (o) => setup({ extra: { retryMs: [20, 20, 20], ...o } });

test('Cloudflare 429: 두 번 거절 뒤 성공 → 켜짐(새로 세 번) · 그동안 상태에 retry n/3', async () => {
  const f = flaky(2);
  const { api, logs } = quick({ tunnel: f.tunnel });
  const p = call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(api.status().retry, { n: 1, of: 3 });
  const r = await p;
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(f.attempts.length, 3);
  assert.ok(logs.some((l) => l.includes('Cloudflare 가 바빠 다시 시도해요(2/3)')));
  await api.stop();
});

test('Cloudflare 429 네 번 → 503 cloudflare-busy 「1분쯤 뒤」 · 다른 오류는 다시 시도 없이 · 연결 오류만 인터넷 문구', async () => {
  const f = flaky(4);
  const r = await call(quick({ tunnel: f.tunnel }).api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'cloudflare-busy');
  assert.match(r.body.error, /1분쯤 뒤/);
  assert.equal(f.attempts.length, 4); // 처음 + 다시 3번
  const other = flaky(9, 'cloudflared 가 끝났어요(코드 1) failed to parse flags');
  const o = await call(quick({ tunnel: other.tunnel }).api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  assert.deepEqual([o.status, o.body.code, other.attempts.length], [502, 'tunnel', 1]);
  const usage = flaky(9, 'cloudflared 가 주소를 주지 않고 끝났어요(코드 0) Incorrect Usage. flag provided but not defined: -icmpv4-src');
  const u = await call(quick({ tunnel: usage.tunnel }).api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  assert.deepEqual([u.status, u.body.code, usage.attempts.length], [502, 'cloudflared-usage', 1]); // 인자를 모름 — 다시 시도 없이
  assert.match(u.body.error, /brew upgrade cloudflared/);
  const net = flaky(9, 'cloudflared 가 끝났어요(코드 1) dial tcp: lookup api.trycloudflare.com: no such host');
  const n = await call(quick({ tunnel: net.tunnel }).api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  assert.deepEqual([n.status, n.body.code, net.attempts.length], [502, 'network', 1]);
  assert.match(n.body.error, /인터넷 연결/);
});

test('다시 시도 중에 끄기: 기다리는 사이 「공유 끄기」 → 409 cancelled · 더 띄우지 않음 · 남는 터널 없음', async () => {
  const f = flaky(9);
  const { api } = setup({ extra: { retryMs: [150, 150, 150], tunnel: f.tunnel } });
  const p = call(api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  await new Promise((r) => setTimeout(r, 30));
  await call(api, 'POST', '/api/share/stop');
  const r = await p;
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'cancelled');
  assert.equal(f.attempts.length, 1); // 기다림이 끝나도 새 자식을 띄우지 않았다
  assert.equal(api.status().on, false);
});

test('켜는 중에 잠그면(보안 검토 5): 터널을 기다리는 사이 stopIfKey(잠금) → 409 cancelled · 켜기 직전에 잠김을 다시 봐 423', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const a = setup({ gate });
  const p = call(a.api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  await new Promise((r) => setTimeout(r, 20));
  a.api.stopIfKey('claude:a'); // 그 세션을 잠금(lib/lock-api.mjs onLock)
  release();
  const r = await p;
  assert.deepEqual([r.status, r.body.code], [409, 'cancelled']);
  assert.equal(a.api.status().on, false);
  assert.equal(a.tunnels[0].stopped, 1);
  let locked = false, release2;
  const gate2 = new Promise((res) => (release2 = res));
  const b = setup({ gate: gate2, extra: { isLocked: () => locked } });
  const p2 = call(b.api, 'POST', '/api/share/start', { key: 'claude:a', mode: 'pin', minutes: 15 });
  await new Promise((res) => setTimeout(res, 20));
  locked = true; // onLock 을 거치지 않고 잠김(이중 안전장치)
  release2();
  const r2 = await p2;
  assert.deepEqual([r2.status, r2.body.code], [423, 'locked']);
  assert.equal(b.api.status().on, false);
  assert.equal(b.tunnels[0].stopped, 1);
});
