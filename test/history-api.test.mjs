// 기록 · 자동 요약 시각 · 검색 · 오늘 한 일(lib/history-api.mjs)을 가짜 어댑터로: 크기가 같으면 다시 읽지 않기 · 검색 순서 · 하루 요약 거르기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistoryApi } from '../lib/history-api.mjs';

const T = (h) => new Date(Date.UTC(2026, 10, 16, h)).toISOString();
function setup({ sessions = [], files, demo = false, delayMs = 0 } = {}) {
  const calls = { history: 0, daySummary: 0 };
  const scanned = files ?? [{ id: 'a', file: '/f/a', size: 10, mtimeMs: Date.parse(T(5)), birthtimeMs: Date.parse(T(1)) }];
  const claude = {
    id: 'claude',
    scan: async () => scanned,
    history: async (s) => (delayMs && (await new Promise((r) => setTimeout(r, delayMs))), calls.history++, [{ at: T(1), prompt: `${s.id} 첫 요청 필터`, reply: '답' }, { at: T(3), prompt: '둘째', reply: '필터를 고쳤어요', from: 'peer' }]),
    daySummary: async (s) => (calls.daySummary++, s.id === 'empty' ? { prompts: 0, files: [], commands: 0, tokens: { total: 0 } } : { prompts: 2, files: ['x'], commands: 1, lastAt: T(4) }),
    describe: async () => ({ title: '기록 제목', cwd: '/p/app' }),
  };
  const codex = { id: 'codex', scan: async () => [], history: async () => [] };
  const api = createHistoryApi({ demo, demoData: { DEMO_HISTORY: { 'claude:d': [{ n: 1 }, { n: 2 }] }, DEMO_DAY: ['demo-day'] }, adapters: [claude, codex], sessions: () => sessions, projectName: (cwd) => `프로젝트(${cwd})` });
  return { api, calls, scanned };
}

test('promptHistory: 같은 크기면 어댑터를 다시 부르지 않고, 커지면 다시 · 모르는 도구 · 없는 세션은 빈 목록', async () => {
  const { api, calls, scanned } = setup();
  assert.equal((await api.promptHistory('claude:a')).length, 2);
  await api.promptHistory('claude:a');
  assert.equal(calls.history, 1);
  scanned[0].size = 20;
  await api.promptHistory('claude:a');
  assert.equal(calls.history, 2);
  assert.deepEqual(await api.promptHistory('nope:a'), []);
  assert.deepEqual(await api.promptHistory('claude:없음'), []);
});

test('searchHistory: 2글자부터, 요청 · 답변 어디서 찾았는지 · 최신순, 고아 세션은 빼고 제목 · 프로젝트는 목록에서', async () => {
  const sessions = [{ key: 'claude:a', title: '세션 A', project: 'app' }, { key: 'claude:a', orphan: true }];
  const { api } = setup({ sessions });
  assert.deepEqual(await api.searchHistory('필'), []);
  const r = await api.searchHistory(' 필터 ');
  assert.deepEqual(r.map((x) => [x.where, x.at, x.from, x.title, x.project]), [['reply', T(3), 'peer', '세션 A', 'app'], ['prompt', T(1), null, '세션 A', 'app']]);
  assert.equal(r[1].snippet, 'a 첫 요청 필터');
});

test('daySummary: 날짜가 틀리면 빈 목록, 그날 일이 없는 세션은 빼고, 목록에 없으면 기록의 제목 · 프로젝트, 같은 크기면 다시 계산하지 않음', async () => {
  const files = [
    { id: 'a', file: '/f/a', size: 10, mtimeMs: Date.parse(T(5)), birthtimeMs: 0 },
    { id: 'empty', file: '/f/e', size: 10, mtimeMs: Date.parse(T(5)), birthtimeMs: 0 },
    { id: 'old', file: '/f/o', size: 10, mtimeMs: Date.parse('2026-11-01T00:00:00Z'), birthtimeMs: 0 }, // 그날 전에 끝남
  ];
  const { api, calls } = setup({ files, sessions: [] });
  assert.deepEqual(await api.daySummary('2026-02-30'), []);
  const day = new Date(Date.parse(T(5))).toLocaleDateString('sv'); // 로컬 날짜(YYYY-MM-DD)
  const r = await api.daySummary(day);
  assert.deepEqual(r.map((x) => [x.key, x.title, x.project, x.prompts]), [['claude:a', '기록 제목', '프로젝트(/p/app)', 2]]);
  await api.daySummary(day);
  assert.equal(calls.daySummary, 2); // a · empty 한 번씩만
});

test('데모 모드: 가짜 기록(최신이 위) · 하루 요약', async () => {
  const { api } = setup({ demo: true });
  assert.deepEqual(await api.promptHistory('claude:d'), [{ n: 2 }, { n: 1 }]);
  assert.deepEqual(await api.daySummary('2026-11-16'), ['demo-day']);
});

test('경로 처리 함수: 세션 열쇠 · 날짜가 틀리면 400, 기록은 나눠서(80개씩 · limit), 검색 · 하루 요약은 그대로', async () => {
  const { api } = setup();
  const res = () => {
    const r = { code: null, body: '' };
    r.writeHead = (c) => { r.code = c; return r; };
    r.end = (b) => { r.body = b ?? ''; return r; };
    return r;
  };
  const call = async (fn, q) => { const r = res(); await fn({}, r, new URL(`http://x/?${q}`)); return [r.code, r.code === 200 ? JSON.parse(r.body) : r.body]; };
  assert.deepEqual(await call(api.getHistory, 'key=bad key'), [400, '세션을 고르지 않았어요']);
  assert.deepEqual(await call(api.getDay, 'date=2026-1-1'), [400, '날짜는 2026-11-13 처럼 YYYY-MM-DD 로 보내 주세요']);
  const [code, page] = await call(api.getHistory, 'key=claude:a&limit=1');
  assert.equal(code, 200);
  assert.deepEqual([page.items.length, page.total], [1, 2]);
  assert.equal((await call(api.getSearch, 'q=필터'))[0], 200);
  assert.equal((await call(api.getDay, 'date=2026-11-16'))[0], 200);
});

// 점검 G1: 기록 캐시(30개)를 넘는 기간이면 검색마다 처음부터 다시 읽는데, 글자를 칠 때마다 검색이 겹쳐 쌓였다
test('searchHistory: 한 번에 하나 — 겹쳐 온 검색은 마지막 것만 끝까지, 앞의 것은 null(읽기를 멈춤) · 읽은 횟수는 한 번 검색만큼', async () => {
  const files = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, file: `/f/s${i}`, size: 10, mtimeMs: 0, birthtimeMs: 0 }));
  const sessions = files.map((f) => ({ key: `claude:${f.id}`, title: f.id, project: 'p' }));
  const { api, calls } = setup({ files, sessions });
  const runs = ['필터', '필터 ', ' 필터', '필터'].map((q) => api.searchHistory(q));
  const r = await Promise.all(runs);
  assert.deepEqual(r.slice(0, 3), [null, null, null]);
  assert.equal(r[3].length, 80); // 40개 세션 × 2(요청 · 답변) — 100개 상한 안
  assert.equal(calls.history, 40); // 예전: 4번 × 40 = 160
  // 하던 검색 도중에 새 검색이 오면, 하던 것은 다음 세션 앞에서 멈춘다
  const slow = setup({ files, sessions, delayMs: 5 });
  const first = slow.api.searchHistory('필터');
  await new Promise((res) => setTimeout(res, 30)); // 몇 세션 읽은 뒤
  const second = slow.api.searchHistory('요청');
  assert.equal(await first, null);
  assert.ok(slow.calls.history < 40, String(slow.calls.history));
  assert.ok(Array.isArray(await second));
});

test('daySummary: daySummary 가 있는 도구는 모두(Codex 도) — 열쇠는 「도구:ID」, tool 칸, 최신순', async () => {
  const file = (id, h) => ({ id, file: `/f/${id}`, size: 1, mtimeMs: Date.parse(T(h)), birthtimeMs: 0 });
  const one = (id, h) => ({ id, scan: async () => [file(`${id}1`, h)], history: async () => [], describe: async () => ({ title: `${id} 제목`, cwd: '/p' }), daySummary: async () => ({ prompts: 1, files: [], commands: 0, lastAt: T(h) }) });
  const api = createHistoryApi({ adapters: [one('claude', 3), one('codex', 5), { id: 'other', scan: async () => [file('o', 5)] }], sessions: () => [], projectName: () => 'p' });
  const r = await api.daySummary(new Date(Date.parse(T(5))).toLocaleDateString('sv'));
  assert.deepEqual(r.map((x) => [x.key, x.tool, x.title]), [['codex:codex1', 'codex', 'codex 제목'], ['claude:claude1', 'claude', 'claude 제목']]);
});

test('titleOf: 목록에 없는 세션의 이름은 기록 파일(어댑터 describe)에서 · 없는 세션 · 모르는 도구 · 데모는 null — 세션 잠금이 옛 id 를 이름으로 잡게', async () => {
  const { api } = setup();
  assert.equal(await api.titleOf('claude:a'), '기록 제목');
  assert.equal(await api.titleOf('claude:none'), null);
  assert.equal(await api.titleOf('gemini:x'), null);
  assert.equal(await setup({ demo: true }).api.titleOf('claude:a'), null);
});

// 잠긴 터미널에서 막 켠 세션은 목록에 나오기 전이라 창을 모른다 → 목록보다 새 기록은 새 상태를 보고 판단(lib/history-api.mjs unsettled)
function late({ locked = true, appears = null, refresh = true } = {}) {
  let at = Date.parse(T(4)), list = ['old', 'new'].map((id) => ({ key: `claude:${id}`, title: id, project: 'p', status: 'ended' })), waits = 0; // new: 끝난 세션을 이어 연 것
  const files = [{ id: 'old', file: '/f/old', size: 10, mtimeMs: Date.parse(T(2)), birthtimeMs: 1 }, { id: 'new', file: '/f/new', size: 10, mtimeMs: Date.parse(T(5)), birthtimeMs: 1 }];
  const claude = { id: 'claude', scan: async () => files, history: async (s) => [{ at: T(1), prompt: `${s.id} 필터`, reply: '' }], daySummary: async () => ({ prompts: 1, files: [], commands: 0, lastAt: T(4), tokens: { total: 1 } }), describe: async () => ({ title: 't', cwd: '/p' }) };
  const api = createHistoryApi({ demo: false, adapters: [claude], sessions: () => list, projectName: () => 'p', stateAt: () => at,
    hidden: (s) => locked && Boolean(s.unplaced || s.secret),
    nextState: async () => { waits += 1; if (refresh) { at = Date.parse(T(6)); if (appears) list = [list[0], appears]; } } });
  const keys = async () => [(await api.searchHistory('필터', 'ko', {})).map((x) => x.key).sort(), (await api.daySummary('2026-11-16', 'ko', {})).map((x) => x.key).sort()];
  return { api, keys, waits: () => waits, setAt: (v) => { at = v; } };
}
const BOTH = ['claude:new', 'claude:old'];
test('목록보다 새 기록: 잠긴 터미널이 없으면 기다리지 않는다', async () => {
  const x = late({ locked: false });
  assert.deepEqual(await x.keys(), [BOTH, BOTH]);
  assert.equal(x.waits(), 0);
});
test('목록보다 새 기록: 새 상태를 보고 끝난 것으로 확인되면 그대로 나온다(오래된 상태가 멀쩡한 기록을 빼지 않는다)', async () => {
  const x = late();
  x.setAt(Date.parse(T(0))); // 틱이 오래 쉬었던 때처럼
  assert.deepEqual(await x.keys(), [BOTH, BOTH]);
  assert.equal(x.waits(), 1); // 한 번 새로 읽으면 다음 요청은 기다리지 않는다
});
test('목록보다 새 기록: 알고 보니 잠긴 터미널 안이면 빠지고, 다른 곳이면 나온다', async () => {
  assert.deepEqual(await late({ appears: { key: 'claude:new', status: 'working', secret: true } }).keys(), [['claude:old'], ['claude:old']]);
  assert.deepEqual(await late({ appears: { key: 'claude:new', status: 'working' } }).keys(), [BOTH, BOTH]);
});
test('목록보다 새 기록: 상태를 못 읽으면(처음부터 없음 포함) 막는 쪽으로', async () => {
  const x = late({ refresh: false });
  assert.deepEqual(await x.keys(), [['claude:old'], ['claude:old']]);
  x.setAt(0);
  assert.deepEqual(await x.keys(), [[], []]);
  assert.equal((await x.api.unsettled({}))('claude:old'), true);
});
