// 「링크 + PIN」 입장(lib/share/pin.mjs · server.mjs): 맞으면 이 공유 전용 쿠키 · 피드는 쿠키가 있어야(없으면 401 {enter:true}),
// 틀리면 IP 당 5번 → 10분 잠금 · 전체 30번 → 공유를 끔, 본문 크기 · 타입 · 필드 · 출처 거절, 닉네임 검사, 끈 뒤 쿠키 무효
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createShareHandler, SHARE_LIMITS } from '../lib/share/server.mjs';
import { checkName, newPin, PIN_LIMITS, COOKIE } from '../lib/share/pin.mjs';
const noH = (xs) => xs.map(({ h, ...r }) => { assert.match(h, /^[a-f0-9]{16}$/); return r; }); // h = 「내보내기」 손잡이(난수)

const token = crypto.randomBytes(32).toString('base64url');
const HOST = 'pin-test.trycloudflare.com';
const PIN = '042917';
let clock = 5_000_000;
let frozen = 0;
const mk = (o = {}) => {
  const h = createShareHandler({ token, expiresAt: clock + 3_600_000, now: () => clock, pin: PIN, onFrozen: () => frozen++, pinLimits: o.pinLimits, assets: { 'index.html': { type: 'text/html; charset=utf-8', body: '<title>x</title>' } },
    snapshot: async () => ({ title: 'T', status: 'idle', tool: 'claude', turns: [{ at: 'x', prompt: '비밀 아님 요청', reply: '', tools: 0, from: null }], commands: [] }), limits: o.limits ?? { ...SHARE_LIMITS, requestsPerIp: 1000, requests: 5000 } });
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
// 본문을 다 보내지 않는 입장 요청 — 서버가 끊으면 'closed'
const slowEnter = (ip) => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port, path: `/s/${token}/enter`, method: 'POST', headers: { host: HOST, ...ORIGIN, 'cf-connecting-ip': ip, 'content-length': 100 } }, (res) => { res.resume(); res.on('end', () => resolve(`status ${res.statusCode}`)); });
  r.on('error', () => resolve('closed'));
  r.write('{"pin":"');
});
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
  assert.deepEqual(noH(h.viewerList()), [{ name: '민지', kind: 'typed' }]);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: `${COOKIE}=${'x'.repeat(32)}` } })).status, 401); // 지어낸 쿠키
  const anon = await enter({ pin: PIN }, '203.0.113.2');
  await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: cookieOf(anon) } });
  assert.deepEqual(noH(h.viewerList()), [{ name: '민지', kind: 'typed' }, { anon: 1, kind: 'anon' }]); // 비우면 익명 번호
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

test('전체 30번 틀리면 새 입장만 얼린다(onFrozen) — 맞는 PIN 도 423 · 이미 들어온 쿠키 · 피드는 그대로 · 새 PIN 발급으로 다시 열림', async () => {
  h = mk();
  frozen = 0;
  const good = cookieOf(await enter({ pin: PIN }, '192.0.2.1'));
  let last;
  for (let i = 0; i < PIN_LIMITS.failsTotal; i++) last = await enter({ pin: '111111' }, `192.0.2.${10 + Math.floor(i / 4)}`); // IP 를 바꿔 가며(IP 잠금 피하기)
  assert.equal(last.status, 423);
  assert.deepEqual(JSON.parse(last.body), { frozen: true });
  assert.equal(frozen, 1);
  assert.equal(h.frozen(), true);
  for (let i = 0; i < 6; i++) assert.equal((await enter({ pin: PIN }, '192.0.2.200')).status, 423); // 맞아도 새 입장은 막힘(시도로 세지도 않아 잠금으로 바뀌지 않음)
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: good } })).status, 200); // 이미 들어온 사람은 계속
  assert.equal((await req(`/s/${token}/`)).status, 200);
  h.resetPin('550055');
  assert.equal(h.frozen(), false);
  assert.equal((await enter({ pin: PIN }, '192.0.2.201')).status, 403); // 옛 PIN 은 이제 틀림
  assert.equal((await enter({ pin: '550055' }, '192.0.2.201')).status, 200);
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: good } })).status, 200);
});

test('새 PIN 발급은 IP 잠금을 풀지 않는다 — 무차별 대입 중이던 IP 는 새 PIN 으로도 10분 동안 못 들어옴(전체 셈 · 얼림만 처음부터)', async () => {
  h = mk();
  for (let i = 0; i < PIN_LIMITS.failsPerIp; i++) await enter({ pin: '111111' }, '198.51.100.66');
  assert.equal((await enter({ pin: PIN }, '198.51.100.66')).status, 429);
  h.resetPin('660066');
  assert.equal((await enter({ pin: '660066' }, '198.51.100.66')).status, 429); // 그대로 잠김
  assert.equal((await enter({ pin: '660066' }, '198.51.100.67')).status, 200); // 다른 IP 는 새 PIN 으로
});

test('동시 요청: 같은 IP 병렬 12번 오답 — 시도를 본문 기다리기 전에 세어 4번만 「남은 횟수」, 나머지는 잠금(입장 동시 한도를 넓혀서 셈만 봄)', async () => {
  h = mk({ pinLimits: { ...PIN_LIMITS, active: 50, activePerIp: 50 } });
  const all = await Promise.all(Array.from({ length: 12 }, () => enter({ pin: '999999' }, '203.0.113.77')));
  const wrong = all.filter((r) => r.status === 403);
  const locked = all.filter((r) => r.status === 429 && JSON.parse(r.body).locked);
  assert.equal(wrong.length, PIN_LIMITS.failsPerIp - 1, all.map((r) => r.status).join(','));
  assert.equal(locked.length, 12 - wrong.length);
  assert.deepEqual(wrong.map((r) => JSON.parse(r.body).left).sort(), [1, 2, 3, 4]);
});

test('동시 요청: 같은 IP 가 오답 11개를 동시에 보낸 뒤 맞는 PIN 을 보내도 — 다섯 번째 뒤의 시도는 PIN 을 견주지도 않고 거절', async () => {
  h = mk({ pinLimits: { ...PIN_LIMITS, active: 50, activePerIp: 50 } });
  // 오답 11개는 본문을 늦게(200ms) 보내 맞는 PIN 이 도착할 때 아직 기다리는 중이게
  const late = (ip) => new Promise((resolve) => {
    const body = JSON.stringify({ pin: '999999' });
    const r = http.request({ host: '127.0.0.1', port, path: `/s/${token}/enter`, method: 'POST', headers: { host: HOST, ...ORIGIN, 'cf-connecting-ip': ip, 'content-length': Buffer.byteLength(body) } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.on('error', () => resolve('closed'));
    r.flushHeaders(); // 머리글은 바로(서버가 시도를 먼저 센다), 본문만 늦게
    setTimeout(() => r.end(body), 200);
  });
  const many = Array.from({ length: 11 }, () => late('203.0.113.78'));
  await new Promise((r) => setTimeout(r, 50));
  const right = await enter({ pin: PIN }, '203.0.113.78');
  await Promise.all(many);
  assert.equal(right.status, 429); // 맞혀도 잠금(동시 추측으로 5번을 넘지 못함)
  assert.equal(right.headers['set-cookie'], undefined);
});

test('입장 동시 한도: 기본은 IP 당 1 · 전체 5 — 같은 IP 의 겹친 요청은 429 busy, 공용 요청 자리(inflight)는 쓰지 않는다', async () => {
  h = mk({ pinLimits: { ...PIN_LIMITS, bodyMs: 400 }, limits: { ...SHARE_LIMITS, inflight: 1, requestsPerIp: 1000, requests: 5000 } });
  const slow = slowEnter('203.0.113.80'); // 본문을 다 보내지 않는 입장
  await new Promise((r) => setTimeout(r, 50));
  const second = await enter({ pin: PIN }, '203.0.113.80');
  assert.equal(second.status, 429);
  assert.deepEqual(JSON.parse(second.body), { busy: 'enter' });
  assert.equal((await req(`/s/${token}/`)).status, 200); // inflight 1 인데도 페이지 · 피드는 그대로(입장이 자리를 안 씀)
  const t0 = Date.now();
  assert.equal(await slow, 'closed'); // 시간 안에 본문이 안 오면 연결을 끊는다
  assert.ok(Date.now() - t0 < 1500);
  assert.equal(PIN_LIMITS.bodyMs, 5_000);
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
  let n = 0;
  for (const [b, extra, code] of cases) {
    n++; // 시도마다 다른 IP — 꼴이 틀린 본문도 시도로 세어 한 IP 는 5번에 잠기므로
    const headers = { ...extra };
    if ('origin' in extra && extra.origin === undefined) delete headers.origin;
    const r = await req(`/s/${token}/enter`, { method: 'POST', headers: { ...ORIGIN, 'cf-connecting-ip': `203.0.114.${n}`, ...headers, ...('origin' in extra && extra.origin === undefined ? { origin: '' } : {}) }, body: typeof b === 'string' ? b : JSON.stringify(b) });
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
    assert.deepEqual(noH(e.viewerList()), [{ name: 'me@example.com', kind: 'email' }]);
  } finally { h = prev; }
});

test('닉네임 검사 · PIN 난수: 20글자 · 글자 · 숫자 · 공백 · 몇몇 기호만, 비우면 익명 · PIN 은 6자리(앞 0 포함)', () => {
  assert.deepEqual(checkName('  민지  '), { name: '민지' });
  assert.deepEqual(checkName("Jane O'Neil (QA)"), { name: "Jane O'Neil (QA)" });
  assert.deepEqual(checkName(''), { name: null });
  assert.deepEqual(checkName(null), { name: null });
  for (const bad of ['<b>x</b>', 'a"b', 'x'.repeat(21), 'javascript:alert(1)', '😀😀', 'a/b', 'me@example.com']) assert.ok(checkName(bad).error, bad); // @ 도 거절(이메일처럼 보이지 않게)
  assert.deepEqual(checkName('a\u0000b'), { name: 'a b' }); // 보이지 않는 글자는 공백으로 정리(채팅과 같은 규칙)
  // 보이지 않는 글자만 · 한글 채움만이면 빈 이름 → 거절(익명이 아니라 거절 — 넣었는데 비어 보이는 이름을 막음)
  for (const blank of ['\u3164', '\u115F\u3164', '\u200B\u200D', '\u00AD', '\u{E0041}\u{E0042}', 'ㅤ']) assert.ok(checkName(blank).error, JSON.stringify(blank));
  // 예약 이름(주인 · 관리자처럼 보이는 것) — NFKC · 대소문자 · 공백 · 기호를 무시하고 견줌
  for (const r of ['공유한 사람', '공유한사람', 'Sharer', 'SHARER', 'ｓｈａｒｅｒ', 'Owner', 'admin', '관리자', ' 주인 ', 'host', 'Agent Dashboard']) assert.ok(checkName(r).error, r);
  assert.deepEqual(checkName('공유한 사람 팬'), { name: '공유한 사람 팬' }); // 예약 이름을 포함만 한 건 괜찮음
  const pins = new Set(Array.from({ length: 200 }, newPin));
  assert.ok([...pins].every((p) => /^\d{6}$/.test(p)));
  assert.ok(pins.size > 150);
});

test('보는 사람 목록: 키는 세션마다 — 같은 닉네임 둘 · 숫자 닉네임과 익명 번호가 겹치지 않는다', async () => {
  h = mk();
  const cs = [];
  for (const [name, ip] of [['민지', '198.51.100.31'], ['민지', '198.51.100.32'], ['1', '198.51.100.33'], [undefined, '198.51.100.34']]) cs.push(cookieOf(await enter(name ? { pin: PIN, name } : { pin: PIN }, ip)));
  for (const [i, c] of cs.entries()) await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: c, 'cf-connecting-ip': `198.51.100.${31 + i}` } }); // IP 당 보는 사람 3 상한에 걸리지 않게
  assert.deepEqual(noH(h.viewerList()), [{ name: '민지', kind: 'typed' }, { name: '민지', kind: 'typed' }, { name: '1', kind: 'typed' }, { anon: 1, kind: 'anon' }]);
});

test('세션 표: IP 당 5개를 넘으면 그 IP 의 가장 오래된 것부터 · 10분 넘게 피드를 안 물은 세션부터 비워 자리를 만든다', async () => {
  h = mk({ pinLimits: { ...PIN_LIMITS, sessions: 6 } });
  const mine = [];
  for (let i = 0; i < 6; i++) { mine.push(cookieOf(await enter({ pin: PIN }, '198.51.100.50'))); clock += 1; }
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: mine[0] } })).status, 401); // 가장 오래된 것이 비워짐
  assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: mine[5] } })).status, 200);
  assert.equal((await enter({ pin: PIN }, '198.51.100.60')).status, 200); // 표 6칸이 찼어도
  assert.equal((await enter({ pin: PIN }, '198.51.100.61')).status, 429); // 다 최근이면 더는 없음
  clock += PIN_LIMITS.idleMs + 1;
  assert.equal((await enter({ pin: PIN }, '198.51.100.61')).status, 200); // 오래 안 물은 세션을 비우고 들어감
});

test('기다리는 사이 얼면: 본문을 기다리던 맞는 PIN 도 423(다시 확인)', async () => {
  const { EventEmitter } = await import('node:events');
  const { createPinGate } = await import('../lib/share/pin.mjs');
  const g = createPinGate({ pin: PIN, expiresAt: clock + 60_000, now: () => clock, limits: { ...PIN_LIMITS, failsTotal: 2 } });
  const fake = (ip) => { const r = new EventEmitter(); r.headers = { origin: 'https://x', 'content-type': 'application/json' }; r.destroy = () => {}; r.resume = () => {}; return r; };
  const waiting = fake();
  const p = g.enter(waiting, { ip: 'a', origin: 'https://x', secure: true, path: '/s/t/' });
  for (const ip of ['b', 'c']) { const r = fake(); const q = g.enter(r, { ip, origin: 'https://x', secure: true, path: '/s/t/' }); r.emit('data', Buffer.from('{"pin":"000000"}')); r.emit('end'); await q; }
  assert.equal(g.frozen(), true);
  waiting.emit('data', Buffer.from(JSON.stringify({ pin: PIN })));
  waiting.emit('end');
  assert.equal((await p).code, 423);
});

test('보는 사람 세기: 같은 입장 쿠키로 v 를 바꿔 5번(새로고침 · 탭) → 1명 · 429 없음 / 다른 쿠키 4개(같은 IP) → 4번째는 viewers-ip', async () => {
  h = mk();
  const c = cookieOf(await enter({ pin: PIN, name: '상윤' }, '198.51.100.70'));
  for (let i = 0; i < 5; i++) assert.equal((await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: c, 'cf-connecting-ip': '198.51.100.70' } })).status, 200, `${i}`);
  assert.equal(h.viewers(), 1);
  assert.deepEqual(noH(h.viewerList()), [{ name: '상윤', kind: 'typed' }]);
  const others = [];
  for (let i = 0; i < 4; i++) { others.push(cookieOf(await enter({ pin: PIN }, '198.51.100.80'))); }
  const codes = [];
  for (const o of others) { const r = await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: o, 'cf-connecting-ip': '198.51.100.80' } }); codes.push(r.status === 429 ? JSON.parse(r.body).busy : r.status); }
  assert.deepEqual(codes, [200, 200, 200, 'viewers-ip']);
});

test('피드의 명단(crowd): 링크 + PIN 은 닉네임 · 익명 번호 · 내 표시만 — 이메일 · IP · 세션 id 없음 · 이메일 초대는 숫자만', async () => {
  h = mk();
  const a = cookieOf(await enter({ pin: PIN, name: '<b>민지</b>'.replace(/[<>/]/g, '') }, '198.51.100.90'));
  const b = cookieOf(await enter({ pin: PIN }, '198.51.100.91'));
  await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: a, 'cf-connecting-ip': '198.51.100.90' } });
  const r = await req(`/s/${token}/feed?v=${vid()}`, { headers: { cookie: b, 'cf-connecting-ip': '198.51.100.91' } });
  const crowd = JSON.parse(r.body).crowd;
  assert.deepEqual(crowd, { count: 2, list: [{ name: 'b민지b' }, { anon: 1, me: true }] });
  for (const leak of ['198.51', 'ad_share', a.split('=')[1], 'email']) assert.ok(!JSON.stringify(crowd).includes(leak), leak);
  const e = createShareHandler({ token, expiresAt: clock + 60_000, now: () => clock, assets: {}, snapshot: async () => ({ turns: [] }) });
  e.allowHost(HOST, { tunnel: true });
  const prev = h; h = e;
  try {
    const x = JSON.parse((await req(`/s/${token}/feed?v=${vid()}`, { headers: { 'cf-access-authenticated-user-email': 'me@example.com', 'cf-connecting-ip': '198.51.100.92' } })).body);
    assert.deepEqual(x.crowd, { count: 1 }); // 이메일은 보내지 않는다
  } finally { h = prev; }
});
