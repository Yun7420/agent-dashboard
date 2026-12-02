// lib/share/server.mjs: 바깥(터널)에서 오는 요청을 받는 공유 서버 — 파일 · 프로세스 모듈을 부르지 않고, 경로 셋(페이지 · 파일 · 피드)만,
// 틀린 토큰 · 끝난 공유 · 모르는 Host · 쓰기는 모두 같은 404, 상한을 넘으면 429, 응답마다 엄격한 머리글
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { createShareHandler, SHARE_HEADERS, SHARE_LIMITS } from '../lib/share/server.mjs';

const SHARE_DIR = new URL('../lib/share/', import.meta.url);

test('공유 구역(lib/share/)은 node:crypto 와 같은 폴더 파일만 import — fs · child_process · net · 본체 lib 를 부르지 않는다', () => {
  const files = fs.readdirSync(SHARE_DIR).filter((f) => f.endsWith('.mjs'));
  assert.deepEqual(files.sort(), ['chat.mjs', 'dash.mjs', 'pin.mjs', 'presence.mjs', 'redact.mjs', 'server.mjs', 'snapshot.mjs', 'together.mjs']);
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(new URL(f, SHARE_DIR), 'utf8');
    for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)['"]([^'"]+)['"]/gm)) if (!['node:crypto'].includes(m[1]) && !/^\.\/[\w-]+\.mjs$/.test(m[1])) bad.push(`${f} → ${m[1]}`);
    if (/\brequire\s*\(|process\.(binding|dlopen)|globalThis\.process/.test(src)) bad.push(`${f}: 우회 불러오기`);
  }
  assert.deepEqual(bad, []);
});

// 시험 서버: 처리 함수를 진짜 http 서버에 물려 요청한다
const token = crypto.randomBytes(32).toString('base64url');
let clock = 1_000_000;
const now = () => clock;
let snapCalls = 0;
const assets = { 'index.html': { type: 'text/html; charset=utf-8', body: '<!doctype html><title>share</title>' }, 'share.js': { type: 'text/javascript; charset=utf-8', body: 'void 0' } };
const mk = (o = {}) => createShareHandler({ token, expiresAt: clock + 60_000, now, assets, snapshot: async () => { snapCalls++; return { title: 'A', status: 'idle', tool: 'claude', turns: [], commands: [] }; }, ...o });
let h = mk();
const srv = http.createServer((req, res) => h.handle(req, res));
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const HOST = 'abc-def.trycloudflare.com';
h.allowHost(HOST);
after(() => srv.close());

function req(path, { method = 'GET', host = HOST, ip } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, headers: { host, ...(ip ? { 'cf-connecting-ip': ip } : {}) } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    r.on('error', reject).end();
  });
}
const vid = () => crypto.randomBytes(8).toString('hex');

test('경로 셋: 페이지(/s/<토큰>/) · 파일 · 피드, /s/<토큰> 은 / 붙여 넘김 — 응답마다 CSP · frame-ancestors · no-referrer · no-store', async () => {
  const page = await req(`/s/${token}/`);
  assert.equal(page.status, 200);
  assert.match(page.body, /<title>share/);
  for (const [k, v] of Object.entries(SHARE_HEADERS)) assert.equal(page.headers[k.toLowerCase()], v, k);
  assert.match(page.headers['content-security-policy'], /script-src 'self';/);
  assert.doesNotMatch(page.headers['content-security-policy'], /unsafe-inline|unsafe-eval/);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal((await req(`/s/${token}/share.js`)).status, 200);
  const r = await req(`/s/${token}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, `${token}/`);
  const f = await req(`/s/${token}/feed?v=${vid()}`);
  assert.equal(f.status, 200);
  const j = JSON.parse(f.body);
  assert.equal(j.snap.title, 'A');
  assert.equal(j.expiresAt, clock + 60_000);
  const again = JSON.parse((await req(`/s/${token}/feed?v=${vid()}&since=${j.v}`)).body);
  assert.deepEqual(again, { v: j.v, expiresAt: j.expiresAt, now: clock, crowd: { count: 2 }, same: true }); // 바뀐 게 없으면 짧게(명단은 이메일 초대라 숫자만)
});

test('404 하나로: 틀린 토큰 · 짧은 토큰 · 모르는 경로 · /api · __proto__ · 보는 사람 난수 없음 — 본문도 같다', async () => {
  const ok404 = await req('/nothing');
  assert.equal(ok404.status, 404);
  const wrong = crypto.randomBytes(32).toString('base64url');
  for (const p of [`/s/${wrong}/`, `/s/${token.slice(0, -1)}/`, `/s/${token}x/`, '/', '/api/state', '/events', `/s/${token}/api`, `/s/${token}/__proto__`, `/s/${token}/feed`, `/s/${token}/feed?v=xyz`, `/s/${token}/../../etc/passwd`, `/s/${token}/index.html/x`]) {
    const r = await req(p);
    assert.equal(r.status, 404, p);
    assert.equal(r.body, ok404.body, p);
  }
});

test('Host: 발급된 터널 호스트와 허용한 로컬 주소만 — 그 밖(리바인딩 · localhost · 4545)은 404', async () => {
  for (const host of ['evil.example', 'localhost:4545', `127.0.0.1:${port}`, `x.${HOST}`, '']) assert.equal((await req(`/s/${token}/`, { host })).status, 404, host);
  assert.equal((await req(`/s/${token}/`, { host: HOST.toUpperCase() })).status, 200); // 대소문자는 같은 호스트
  h.allowHost(`127.0.0.1:${port}`);
  assert.equal((await req(`/s/${token}/`, { host: `127.0.0.1:${port}` })).status, 200);
});

test('쓰기 경로 없음: POST · PUT · DELETE · PATCH · OPTIONS 는 어떤 경로든 404', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) for (const p of [`/s/${token}/`, `/s/${token}/feed?v=${vid()}`, '/api/cmd/send']) assert.equal((await req(p, { method })).status, 404, `${method} ${p}`);
  const src = fs.readFileSync(new URL('server.mjs', SHARE_DIR), 'utf8');
  assert.doesNotMatch(src, /\breq\.on\(['"]data|readBody|jsonBody/); // 본문을 읽는 곳은 PIN 입장(lib/share/pin.mjs, 200바이트) 하나뿐 — PIN 없는 공유엔 그 길도 없다
});

test('끝: 만료 시각이 지나거나 close() 뒤에는 모든 경로 404', async () => {
  clock += 61_000;
  assert.equal((await req(`/s/${token}/`)).status, 404);
  assert.equal(h.closed(), true);
  clock -= 61_000;
  assert.equal((await req(`/s/${token}/`)).status, 200);
  h.close();
  assert.equal((await req(`/s/${token}/`)).status, 404);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`)).status, 404);
  h = mk();
  h.allowHost(HOST);
});

test('상한: 보는 사람 수(난수별) 를 넘으면 새 사람은 429, 있던 사람은 계속 · 10초 요청 수를 넘으면 429 · 스냅샷은 1.5초에 한 번', async () => {
  h = mk({ limits: { ...SHARE_LIMITS, viewers: 2, requests: 12 } });
  h.allowHost(HOST);
  const [a, b, c] = [vid(), vid(), vid()];
  snapCalls = 0;
  assert.equal((await req(`/s/${token}/feed?v=${a}`)).status, 200);
  assert.equal((await req(`/s/${token}/feed?v=${b}`)).status, 200);
  const full = await req(`/s/${token}/feed?v=${c}`);
  assert.equal(full.status, 429);
  assert.deepEqual(JSON.parse(full.body), { busy: 'viewers' });
  assert.equal((await req(`/s/${token}/feed?v=${a}`)).status, 200);
  assert.equal(h.viewers(), 2);
  assert.equal(snapCalls, 1);
  clock += SHARE_LIMITS.viewerIdleMs + 1; // 8초 넘게 안 물으면 나간 것으로
  assert.equal(h.viewers(), 0);
  assert.equal((await req(`/s/${token}/feed?v=${c}`)).status, 200);
  for (let i = 0; i < 8; i++) await req(`/s/${token}/`);
  const over = await req(`/s/${token}/`);
  assert.equal(over.status, 429);
  assert.equal(over.headers['retry-after'], '5');
  clock += SHARE_LIMITS.windowMs + 1;
  assert.equal((await req(`/s/${token}/`)).status, 200);
});

test('토큰: 32바이트 난수(43글자 base64url) 보다 짧으면 만들지 않는다', () => {
  assert.throws(() => createShareHandler({ token: 'short', expiresAt: 0, snapshot: async () => ({}), assets: {} }));
  assert.throws(() => createShareHandler({ token: 'a'.repeat(42), expiresAt: 0, snapshot: async () => ({}), assets: {} }));
  assert.ok(createShareHandler({ token, expiresAt: 0, snapshot: async () => ({}), assets: {} }));
});

test('IP 별 상한: 터널 호스트로 온 요청은 CF-Connecting-IP 마다 보는 사람 3 · 10초 60번 — 한 사람이 자리를 다 차지하지 못하고 다른 IP 는 계속', async () => {
  clock += SHARE_LIMITS.windowMs + SHARE_LIMITS.viewerIdleMs + 1;
  h = mk();
  h.allowHost(HOST, { tunnel: true });
  for (let i = 0; i < SHARE_LIMITS.viewersPerIp; i++) assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { ip: '203.0.113.7' })).status, 200);
  const hog = await req(`/s/${token}/feed?v=${vid()}`, { ip: '203.0.113.7' });
  assert.equal(hog.status, 429);
  assert.deepEqual(JSON.parse(hog.body), { busy: 'viewers-ip' }); // 이유: 같은 곳에서 연 창이 너무 많음
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { ip: '198.51.100.2' })).status, 200); // 다른 사람은 들어온다
  let last;
  for (let i = 0; i <= SHARE_LIMITS.requestsPerIp; i++) last = await req(`/s/${token}/`, { ip: '192.0.2.9' });
  assert.equal(last.status, 429); // 61번째
  assert.equal((await req(`/s/${token}/`, { ip: '198.51.100.2' })).status, 200);
  clock += SHARE_LIMITS.windowMs + 1;
  assert.equal((await req(`/s/${token}/`, { ip: '192.0.2.9' })).status, 200);
});

test('IP 머리글: 로컬 미리보기(127.0.0.1 Host)는 CF-Connecting-IP 를 믿지 않고 한 묶음 · 꼴이 이상한 값은 unknown 한 묶음', async () => {
  clock += SHARE_LIMITS.windowMs + SHARE_LIMITS.viewerIdleMs + 1;
  h = mk();
  h.allowHost(HOST, { tunnel: true });
  h.allowHost(`127.0.0.1:${port}`);
  const local = { host: `127.0.0.1:${port}` };
  for (let i = 0; i < SHARE_LIMITS.viewersPerIp; i++) assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { ...local, ip: `10.0.0.${i}` })).status, 200);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { ...local, ip: '10.0.0.99' })).status, 429); // 머리글을 바꿔도 같은 묶음
  for (let i = 0; i < SHARE_LIMITS.viewersPerIp; i++) assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { ip: `<x${i}>` })).status, 200);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { ip: 'not an ip' })).status, 429);
});

test('스냅샷 몰림: 낡았을 때 동시에 온 요청들은 진행 중인 스냅샷 하나를 같이 기다린다', async () => {
  clock += SHARE_LIMITS.windowMs + SHARE_LIMITS.viewerIdleMs + 1;
  let calls = 0, release;
  const gate = new Promise((r) => (release = r));
  h = mk({ snapshot: async () => { calls++; await gate; return { title: 'B', status: 'idle', tool: 'claude', turns: [], commands: [] }; }, limits: { ...SHARE_LIMITS, viewersPerIp: 20 } });
  h.allowHost(HOST);
  const all = Array.from({ length: 8 }, () => req(`/s/${token}/feed?v=${vid()}`));
  await new Promise((r) => setTimeout(r, 50));
  release();
  const res = await Promise.all(all);
  assert.ok(res.every((r) => r.status === 200));
  assert.equal(calls, 1);
});

test('대시보드 보기 ?s=: 모르는 id 는 sessionSnapshot 을 부르지 않고(캐시를 밀어내지 못함) 404 · invalidate() 는 만드는 중이던 판을 버린다', async () => {
  clock += 20_000; // 앞 시험들의 요청 셈(10초 창)을 넘긴다
  const me = vid();
  const asked = [];
  let release;
  let listGate = null, sessGate = null;
  h = mk({
    knownSession: (id) => id === 'AAAAAAAAAAAAAAAA',
    sessionSnapshot: async (id) => { asked.push(id); const m = sessGate ? 'old' : 'new'; if (sessGate) await sessGate; return { title: m, status: 'idle', tool: 'claude', turns: [], commands: [] }; },
    snapshot: async () => { const m = listGate ? 'old' : 'new'; if (listGate) await listGate; return { kind: 'dash', marker: m, sessions: [] }; },
  });
  h.allowHost(HOST);
  for (let i = 0; i < 20; i++) assert.equal((await req(`/s/${token}/feed?v=${me}&s=${crypto.randomBytes(12).toString('base64url')}`)).status, 404);
  assert.deepEqual(asked, []);
  assert.equal((await req(`/s/${token}/feed?v=${me}&s=AAAAAAAAAAAAAAAA`)).status, 200);
  assert.deepEqual(asked, ['AAAAAAAAAAAAAAAA']);
  // 목록을 만드는 사이 invalidate → 그 판(old)은 캐시 · 응답에 쓰이지 않고 새로 만든 판이 나간다
  listGate = new Promise((r) => (release = r));
  const pending = req(`/s/${token}/feed?v=${me}`);
  await new Promise((r) => setTimeout(r, 30));
  h.invalidate();
  const gate = listGate;
  listGate = null;
  release();
  await gate;
  assert.equal(JSON.parse((await pending).body).snap.marker, 'new');
  // 대화도 같다: 만드는 사이 invalidate → 그 판(old)은 버리고 다시 만든 판
  clock += 2_000; // 대화 캐시(1.5초) 지나게
  sessGate = new Promise((r) => (release = r));
  const p2 = req(`/s/${token}/feed?v=${me}&s=AAAAAAAAAAAAAAAA`);
  await new Promise((r) => setTimeout(r, 30));
  h.invalidate();
  const g2 = sessGate;
  sessGate = null;
  release();
  await g2;
  assert.equal(JSON.parse((await p2).body).snap.title, 'new');
  h = mk();
  h.allowHost(HOST);
});
