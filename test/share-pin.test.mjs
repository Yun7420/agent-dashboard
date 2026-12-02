// 「링크 + PIN」 입장(lib/share/pin.mjs · server.mjs): 맞으면 이 공유 전용 쿠키 · 피드는 쿠키가 있어야(없으면 401 {enter:true}),
// 틀리면 IP 당 5번 → 10분 잠금 · 전체 30번 → 공유를 끔, 본문 크기 · 타입 · 필드 · 출처 거절, 닉네임 검사, 끈 뒤 쿠키 무효
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createShareHandler, SHARE_LIMITS } from '../lib/share/server.mjs';
import { checkName, newPin, PIN_LIMITS, COOKIE } from '../lib/share/pin.mjs';

const token = crypto.randomBytes(32).toString('base64url');
const HOST = 'pin-test.trycloudflare.com';
const PIN = '042917';
let clock = 5_000_000;
let lockouts = 0;
const mk = () => {
  const h = createShareHandler({ token, expiresAt: clock + 3_600_000, now: () => clock, pin: PIN, onLockout: () => lockouts++, assets: { 'index.html': { type: 'text/html; charset=utf-8', body: '<title>x</title>' } },
    snapshot: async () => ({ title: 'T', status: 'idle', tool: 'claude', turns: [{ at: 'x', prompt: '비밀 아님 요청', reply: '', tools: 0, from: null }], commands: [] }), limits: { ...SHARE_LIMITS, requestsPerIp: 1000, requests: 5000 } });
  h.allowHost(HOST, { tunnel: true });
  return h;
};
let h = mk();
const srv = http.createServer((req, res) => h.handle(req, res));
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
after(() => srv.close());

function req(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, headers: { host: HOST, ...headers } }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    r.on('error', reject);
    if (body != null) r.write(body);
    r.end();
  });
}
const ORIGIN = { origin: `https://${HOST}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
const enter = (b, ip = '203.0.113.1', extra = {}) => req(`/s/${token}/enter`, { method: 'POST', headers: { ...ORIGIN, 'cf-connecting-ip': ip, ...extra }, body: typeof b === 'string' ? b : JSON.stringify(b) });
const vid = () => crypto.randomBytes(8).toString('hex');
const cookieOf = (r) => r.headers['set-cookie']?.[0]?.split(';')[0];

test('PIN 맞음: 이 공유 전용 쿠키(HttpOnly · Secure · SameSite=Lax · Path=/s/<토큰>/ · 공유 만료와 같은 Max-Age) → 피드 200, 쿠키 없이는 401 {enter:true}', async () => {
  const no = await req(`/s/${token}/feed?v=${vid()}`);
  assert.equal(no.status, 401);
  assert.deepEqual(JSON.parse(no.body), { enter: true });
  const r = await enter({ pin: PIN, name: '민지' });
  assert.equal(r.status, 200);
  const sc = r.headers['set-cookie'][0];
  assert.match(sc, new RegExp(`^${COOKIE}=[A-Za-z0-9_-]{32}; Path=/s/${token}/; HttpOnly; SameSite=Lax; Max-Age=3600; Secure$`));
  const ok = await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: cookieOf(r) } });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(ok.body).snap.title, 'T');
  assert.deepEqual(h.viewerList(), [{ name: '민지', kind: 'typed' }]);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: `${COOKIE}=${'x'.repeat(32)}` } })).status, 401); // 지어낸 쿠키
  const anon = await enter({ pin: PIN }, '203.0.113.2');
  await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: cookieOf(anon) } });
  assert.deepEqual(h.viewerList(), [{ name: '민지', kind: 'typed' }, { anon: 1, kind: 'anon' }]); // 비우면 익명 번호
});

test('PIN 틀림: 남은 횟수 · IP 당 5번이면 10분 잠금(맞는 PIN 도 거절) · 다른 IP 는 그대로 · 10분 뒤 풀림', async () => {
  h = mk();
  for (let i = 1; i < PIN_LIMITS.failsPerIp; i++) {
    const r = await enter({ pin: '000000' }, '198.51.100.9');
    assert.equal(r.status, 403);
    assert.deepEqual(JSON.parse(r.body), { wrong: true, left: PIN_LIMITS.failsPerIp - i });
  }
  const lock = await enter({ pin: '000000' }, '198.51.100.9');
  assert.equal(lock.status, 429);
  assert.deepEqual(JSON.parse(lock.body), { locked: 600 });
  assert.equal((await enter({ pin: PIN }, '198.51.100.9')).status, 429); // 잠긴 동안은 맞아도
  assert.equal((await enter({ pin: PIN }, '198.51.100.10')).status, 200);
  clock += PIN_LIMITS.lockMs + 1;
  assert.equal((await enter({ pin: PIN }, '198.51.100.9')).status, 200);
});

test('전체 30번 틀리면 그 공유를 끈다(onLockout) — 그 뒤 모든 경로 404 · 이미 받은 쿠키도 무효', async () => {
  h = mk();
  lockouts = 0;
  const good = cookieOf(await enter({ pin: PIN }, '192.0.2.1'));
  let last;
  for (let i = 0; i < PIN_LIMITS.failsTotal; i++) last = await enter({ pin: '111111' }, `192.0.2.${10 + Math.floor(i / 4)}`); // IP 를 바꿔 가며(IP 잠금 피하기)
  assert.equal(last.status, 404);
  assert.equal(lockouts, 1);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: good } })).status, 404);
  assert.equal((await req(`/s/${token}/`)).status, 404);
});

test('받는 것 좁게: 출처 · Sec-Fetch-Site · Content-Type · 200바이트 · 필드 · PIN 꼴 · 닉네임 꼴 — 모두 거절하고 쿠키 없음', async () => {
  h = mk();
  const cases = [
    [{ pin: PIN }, { origin: 'https://evil.example' }, 403],
    [{ pin: PIN }, { origin: undefined }, 403],
    [{ pin: PIN }, { 'sec-fetch-site': 'cross-site' }, 403],
    [{ pin: PIN }, { 'content-type': 'text/plain' }, 415],
    [{ pin: PIN }, { 'content-type': 'application/x-www-form-urlencoded' }, 415],
    [JSON.stringify({ pin: PIN, name: 'x'.repeat(300) }), {}, 413],
    [{ pin: PIN, admin: true }, {}, 400],
    [[PIN], {}, 400],
    ['{bad json', {}, 400],
    [{ pin: 42917 }, {}, 400],
    [{ pin: '42917' }, {}, 400],
    [{ pin: PIN, name: '<script>' }, {}, 400],
    [{ pin: PIN, name: 'a'.repeat(21) }, {}, 400],
    [{ pin: PIN, name: 7 }, {}, 400],
  ];
  for (const [b, extra, code] of cases) {
    const headers = { ...extra };
    if ('origin' in extra && extra.origin === undefined) delete headers.origin;
    const r = await req(`/s/${token}/enter`, { method: 'POST', headers: { ...ORIGIN, 'cf-connecting-ip': '203.0.113.50', ...headers, ...('origin' in extra && extra.origin === undefined ? { origin: '' } : {}) }, body: typeof b === 'string' ? b : JSON.stringify(b) });
    assert.equal(r.status, code, `${JSON.stringify(b).slice(0, 60)} ${JSON.stringify(extra)}`);
    assert.equal(r.headers['set-cookie'], undefined);
  }
  assert.equal((await req(`/s/${token}/enter`)).status, 404); // GET /enter 는 없음
  for (const p of [`/s/${token}/`, `/s/${token}/feed?v=${vid()}`]) assert.equal((await req(p, { method: 'POST', headers: ORIGIN, body: '{}' })).status, 404); // POST 는 /enter 하나
});

test('PIN 없는 공유(이메일 초대): /enter 가 없고, 피드는 쿠키 없이 · 터널 Host 의 Access 인증 이메일을 목록에(✓)', async () => {
  const e = createShareHandler({ token, expiresAt: clock + 60_000, now: () => clock, assets: {}, snapshot: async () => ({ turns: [] }) });
  e.allowHost(HOST, { tunnel: true });
  const prev = h;
  h = e;
  try {
    assert.equal((await enter({ pin: PIN })).status, 404);
    const r = await req(`/s/${token}/feed?v=${vid()}`, { headers: { 'cf-access-authenticated-user-email': 'Me@Example.com' } });
    assert.equal(r.status, 200);
    assert.deepEqual(e.viewerList(), [{ name: 'me@example.com', kind: 'email' }]);
  } finally { h = prev; }
});

test('닉네임 검사 · PIN 난수: 20글자 · 글자 · 숫자 · 공백 · 몇몇 기호만, 비우면 익명 · PIN 은 6자리(앞 0 포함)', () => {
  assert.deepEqual(checkName('  민지  '), { name: '민지' });
  assert.deepEqual(checkName("Jane O'Neil (QA)"), { name: "Jane O'Neil (QA)" });
  assert.deepEqual(checkName(''), { name: null });
  assert.deepEqual(checkName(null), { name: null });
  for (const bad of ['<b>x</b>', 'a"b', 'x'.repeat(21), 'a\u0000b', 'javascript:alert(1)', '😀😀', 'a/b']) assert.ok(checkName(bad).error, bad);
  const pins = new Set(Array.from({ length: 200 }, newPin));
  assert.ok([...pins].every((p) => /^\d{6}$/.test(p)));
  assert.ok(pins.size > 150);
});
