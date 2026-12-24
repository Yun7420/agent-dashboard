// 2초 틱과 SSE(lib/live-feed.mjs): 가짜 buildState 로 첫 상태 · 바뀐 것만 보내기 · 다시 보내기(invalidate) · 성능 값
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createLiveFeed } from '../lib/live-feed.mjs';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const fakeRes = () => {
  const r = { code: null, body: '', writes: [], headersSent: false };
  r.writeHead = (c) => { r.code = c; r.headersSent = true; return r; };
  r.end = (b) => { r.body = b ?? ''; return r; };
  r.write = (x) => r.writes.push(x);
  return r;
};

function setup({ afterBuild } = {}) {
  let sessions = [{ key: 'claude:a', status: 'idle' }];
  const buildState = async () => {
    return { generatedAt: 'g', host: 'h', home: '/h', tools: [], sessions, links: [], usage: null, restore: null };
  };
  const feed = createLiveFeed({ buildState, afterBuild, scanMs: 60_000 });
  feed.stop(); // 다음 틱을 잡지 않게 — 시험은 start() 를 부를 때마다 한 틱씩 돌린다
  return { feed, setSessions: (s) => (sessions = s) };
}

test('틱: 서버를 켠 직후엔 latest 가 null, 틱 뒤엔 그 상태 — afterBuild 가 보내기 전에 고친 값(restore)도 같이 간다', async () => {
  const { feed } = setup({ afterBuild: (st) => (st.restore = ['r']) });
  assert.equal(feed.latest(), null);
  const res = fakeRes();
  await feed.openEvents(new EventEmitter(), res); // 첫 상태 전엔 따로 만든 상태(restore 없음)
  await feed.start();
  assert.deepEqual(feed.latest().restore, ['r']);
  assert.deepEqual(JSON.parse(res.writes.at(-1).slice(6)).restore, ['r']); // 보낸 글에도
});

test('SSE: 처음엔 지금 상태 전체, 그 뒤엔 바뀐 때만 · invalidate 면 같아도 다시, 탭을 닫으면 더 보내지 않는다', async () => {
  const { feed, setSessions } = setup();
  await feed.start(); // 첫 틱 — 아직 연 탭이 없다
  const req = new EventEmitter(), res = fakeRes();
  await feed.openEvents(req, res);
  assert.equal(res.code, 200);
  assert.equal(JSON.parse(res.writes[0].slice(6)).sessions[0].key, 'claude:a');
  await feed.start(); // 같은 상태 → 보내지 않음
  assert.equal(res.writes.length, 1);
  setSessions([{ key: 'claude:a', status: 'working' }]);
  await feed.start();
  assert.equal(res.writes.length, 2);
  assert.equal(JSON.parse(res.writes[1].slice(6)).sessions[0].status, 'working');
  feed.invalidate();
  await feed.start();
  assert.equal(res.writes.length, 3);
  req.emit('close');
  feed.invalidate();
  await feed.start();
  assert.equal(res.writes.length, 3);
});

test('afterBuild 가 던지면 이번 틱은 보내지 않고, 다음 틱은 그대로 돈다', async () => {
  let bad = true;
  const { feed } = setup({ afterBuild: () => { if (bad) throw new Error('x'); } });
  const req = new EventEmitter(), res = fakeRes();
  await feed.openEvents(req, res); // latest 가 없어서 따로 만든 상태를 보낸다
  const err = console.error; console.error = () => {};
  try { await feed.start(); } finally { console.error = err; }
  assert.equal(res.writes.length, 1);
  bad = false;
  await feed.start();
  assert.equal(res.writes.length, 2);
});

test('성능: 틱 수 · 가운데 · 최대 시간, 보낸 크기', async () => {
  const { feed } = setup();
  const before = fakeRes();
  await feed.getPerf({}, before);
  assert.deepEqual([JSON.parse(before.body).ticks, JSON.parse(before.body).medianMs], [0, null]);
  await feed.start();
  await feed.start();
  const res = fakeRes();
  await feed.getPerf({}, res);
  const p = JSON.parse(res.body);
  assert.equal(p.ticks, 2);
  assert.equal(typeof p.medianMs, 'number');
  assert.equal(p.payloadKB, 0); // 작은 가짜 상태
});

// 점검 P3: 틱은 바뀐 세션만(patch). 화면(17-live.js 의 applyPatch)이 합친 상태가 새로 연 탭이 받는 전체와 늘 같아야 한다.
// 전체를 다시 받는 길(처음 연결 · invalidate · 머리 바뀜 · 못 보낸 틱 뒤)도 여기서 확인
test('patch: 바뀐 세션만 보내고 화면이 합친 결과 = 전체 상태(추가 · 사라짐 · 순서 · links · usage, 한국어 · 영어 탭), 전체를 다시 받는 길', async () => {
  const { run } = loadFront(['01-core.js', '17-live.js'], browserStub({ EventSource: class { close() {} addEventListener() {} }, window: { addEventListener() {} }, updateAgo() {} }));
  const applyPatch = run('applyPatch');
  const S = (key, status, extra = {}) => ({ key, status, title: key, ...extra });
  let st = { sessions: [S('a', 'idle'), S('b', 'idle'), S('c', 'working')], links: [], usage: { five: 10 }, restore: null, firstPrompts: [], sysload: null }; // 실제 상태처럼 firstPrompts 는 늘 목록(lib/state.mjs) · sysload 는 켠 직후 null(lib/sysload.mjs)
  let fail = false;
  const feed = createLiveFeed({ buildState: async () => ({ generatedAt: 'g', host: 'h', home: '/h', tools: [], ...structuredClone(st) }), afterBuild: () => { if (fail) throw new Error('x'); }, scanMs: 60_000 });
  feed.stop();
  await feed.start();
  const ko = fakeRes(), en = fakeRes(), enReq = new EventEmitter();
  enReq.url = '/events?lang=en'; enReq.headers = {};
  await feed.openEvents(new EventEmitter(), ko);
  await feed.openEvents(enReq, en);
  const view = { ko: null, en: null }, seen = { ko: 0, en: 0 };
  const sync = () => {
    for (const [k, r] of [['ko', ko], ['en', en]]) {
      for (; seen[k] < r.writes.length; seen[k]++) view[k] = JSON.parse(JSON.stringify(applyPatch(view[k], JSON.parse(r.writes[seen[k]].slice(6)))));
    }
  };
  const fresh = async (req = new EventEmitter()) => { const r = fakeRes(); await feed.openEvents(req, r); req.emit('close'); return JSON.parse(r.writes[0].slice(6)); };
  const same = async (why) => {
    sync();
    const want = await fresh(), wantEn = await fresh(Object.assign(new EventEmitter(), { url: '/events?lang=en', headers: {} }));
    for (const [v, w] of [[view.ko, want], [view.en, wantEn]]) for (const f of ['sessions', 'links', 'usage', 'restore', 'firstPrompts', 'sysload']) assert.deepEqual(v[f], w[f], `${why}: ${f}`);
  };
  const last = (r) => JSON.parse(r.writes.at(-1).slice(6));
  await same('처음');
  st.sessions[2] = S('c', 'idle', { lastTool: 'Bash' });
  await feed.start();
  assert.equal(last(ko).patch, true);
  assert.deepEqual(last(ko).sessions.map((x) => x.key), ['c']); // 바뀐 세션 하나만
  assert.equal('usage' in last(ko), false); // 안 바뀐 부분은 싣지 않는다
  assert.equal('sysload' in last(ko), false);
  await same('세션 하나 바뀜');
  // 머리 칩: 켠 직후 null 로 연 탭도 값이 생기면 patch 로 받는다(예전엔 틱 메시지에 없어 칩이 끝내 안 보였다) — 영어 탭도
  st = { ...st, sysload: { cpu: 21, memUsed: 1, memTotal: 2, pressure: 'normal' } };
  await feed.start();
  assert.equal(last(ko).patch, true);
  assert.deepEqual(last(ko).sysload, st.sysload);
  assert.deepEqual(last(en).sysload, st.sysload);
  await same('sysload 생김');
  st = { ...st, sessions: [S('d', 'waiting'), st.sessions[0], st.sessions[2]], links: [{ from: 'a', to: 'c' }], usage: { five: 11 } }; // 추가 · 사라짐(b) · 순서 · links · usage
  await feed.start();
  assert.deepEqual(last(ko).sessions.map((x) => x.key), ['d']);
  await same('추가 · 사라짐 · 순서');
  await feed.start();
  const n = ko.writes.length;
  await feed.start();
  assert.equal(ko.writes.length, n); // 같으면 보내지 않음
  feed.invalidate();
  await feed.start();
  assert.equal(last(ko).patch, undefined); // invalidate → 전체
  assert.equal(last(ko).sessions.length, 3);
  fail = true; st.sessions[0] = S('d', 'idle');
  const err = console.error; console.error = () => {};
  try { await feed.start(); } finally { console.error = err; }
  fail = false;
  await feed.start();
  assert.equal(last(ko).patch, undefined); // 못 보낸 틱 뒤 → 전체
  await same('못 보낸 틱 뒤');
  assert.equal(applyPatch(null, { patch: true, order: ['a'], sessions: [] }), null); // 지난 상태가 없거나
  assert.equal(applyPatch({ sessions: [] }, { patch: true, order: ['zz'], sessions: [] }), null); // 모르는 세션이면 → 새로 연결해 전체
});

// B2: 넣지 못한 첫 프롬프트(firstPrompts)는 새로 연 탭만이 아니라 **이미 열린 연결**이 틱으로 받아야 한다(못 받으면 30분 뒤 글이 사라졌다)
test('firstPrompts: 열린 연결이 틱(patch)으로 받고, 세션이 안 바뀐 다음 patch 에도 화면이 합친 값이 남는다 · 지워지면 빈 목록이 간다', async () => {
  const { run } = loadFront(['01-core.js', '17-live.js'], browserStub({ EventSource: class { close() {} addEventListener() {} }, window: { addEventListener() {} }, updateAgo() {} }));
  const applyPatch = run('applyPatch');
  let st = { sessions: [{ key: 'claude:a', status: 'idle', title: 'a' }], links: [], usage: null, restore: null, firstPrompts: [], modelIds: { opus: 'claude-opus-5-6' } };
  const feed = createLiveFeed({ buildState: async () => ({ generatedAt: 'g', host: 'h', home: '/h', tools: [], ...structuredClone(st) }), scanMs: 60_000 });
  feed.stop();
  await feed.start();
  const res = fakeRes();
  await feed.openEvents(new EventEmitter(), res); // 먼저 연 탭(글이 생기기 전)
  let view = null, seen = 0;
  const sync = () => { for (; seen < res.writes.length; seen++) view = JSON.parse(JSON.stringify(applyPatch(view, JSON.parse(res.writes[seen].slice(6))))); };
  sync();
  assert.deepEqual(view.firstPrompts, []);
  const fp = [{ key: 'claude:a', title: 'a', text: '첫 글' }];
  st = { ...st, firstPrompts: fp };
  await feed.start(); // 세션은 그대로 — 첫 프롬프트만 생김
  assert.equal(res.writes.length, 2); // 바뀐 게 firstPrompts 뿐이어도 보낸다
  sync();
  assert.deepEqual(view.firstPrompts, fp);
  st = { ...st, sessions: [{ key: 'claude:a', status: 'working', title: 'a' }] };
  await feed.start(); // 세션만 바뀐 patch — firstPrompts 는 싣지 않지만 화면은 지난 값을 이어 받는다
  assert.equal('firstPrompts' in JSON.parse(res.writes.at(-1).slice(6)), false);
  assert.deepEqual(view.modelIds, { opus: 'claude-opus-5-6' }); // 셀렉트의 판 번호도 전체 때 한 번만 싣고 patch 뒤에 남는다
  sync();
  assert.deepEqual(view.firstPrompts, fp);
  st = { ...st, firstPrompts: [] };
  await feed.start(); // 받았다고 알려 서버가 지움
  sync();
  assert.deepEqual(view.firstPrompts, []);
});

test('첫 틱 전에 연 탭은 첫 틱이 만드는 상태를 같이 기다린다(buildState 한 번) · 첫 틱이 실패하면 그다음 탭은 따로 만든다', async () => {
  let calls = 0;
  const waiting = [];
  const release = () => waiting.splice(0).forEach((r) => r({ generatedAt: 'g', host: 'h', home: '/h', tools: [], sessions: [], links: [], usage: null, restore: null }));
  const buildState = () => { calls++; return new Promise((r) => waiting.push(r)); };
  const feed = createLiveFeed({ buildState, scanMs: 60_000 });
  const first = feed.start(); // 첫 틱 시작(아직 안 끝남)
  feed.stop();
  const opened = feed.openEvents(new EventEmitter(), fakeRes());
  release();
  await Promise.all([first, opened]);
  assert.equal(calls, 1);
  // 실패한 틱 뒤: 새 탭은 실패한 Promise 를 기다리지 않고 따로 만든다
  const feed2 = createLiveFeed({ buildState: () => { calls++; return Promise.reject(new Error('down')); }, scanMs: 60_000 });
  const orig = console.error; console.error = () => {};
  try { await feed2.start(); } finally { console.error = orig; }
  feed2.stop();
  calls = 0;
  await assert.rejects(feed2.openEvents(new EventEmitter(), fakeRes()), /down/);
  assert.equal(calls, 1);
});

test('nextState: 지금부터 다음 틱이 끝나면 풀린다 — 틱이 실패해도 풀려 요청이 매달리지 않는다', async () => {
  let bad = false;
  const { feed } = setup({ afterBuild: () => { if (bad) throw new Error('x'); } });
  for (bad of [false, true]) {
    let done = false;
    const p = feed.nextState().then(() => { done = true; });
    await new Promise((r) => setImmediate(r));
    assert.equal(done, false);
    await feed.start();
    await p;
    assert.equal(done, true);
  }
});
