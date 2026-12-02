// 공유 보기 페이지(public/share/share.js)를 브라우저 없이: 기록에 새 줄이 붙으면 다음 폴링에 보이고(since/v),
// 초대 모드의 Cloudflare Access 인증이 끝나 피드가 로그인으로 넘어가거나(302 · opaqueredirect) HTML 이 오면 묻기를 멈추고 머리에 「다시 열기」 안내,
// 연결이 끊기면 머리(늘 보이는 자리)에 알리고 다시 되면 지운다 — 2026-12-02 실사용에서 새 질문이 안 보이던 것
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const json = (body) => ({ status: 200, ok: true, type: 'basic', redirected: false, headers: { get: () => 'application/json; charset=utf-8' }, json: async () => body });
const snap = (prompts) => ({ title: 'T', status: 'working', tool: 'claude', turns: prompts.map((p) => ({ at: '2026-12-02T00:00:00Z', prompt: p, reply: '답', tools: 0, from: null })), commands: [] });

function load(responses, store = {}, { storageBlocked = false, wide = false } = {}) {
  const els = {};
  const el = (id) => (els[id] ??= { id, hidden: ['sh-alert', 'sh-reopen', 'sh-enter'].includes(id), textContent: '', innerHTML: '', className: '', value: '', disabled: false, dataset: {}, on: {}, attrs: {}, addEventListener(k, fn) { this.on[k] = fn; }, focus() {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? ''; }, classList: { add() {}, remove() {} }, getBoundingClientRect: () => ({ width: 1000, height: 800, left: 0, top: 0 }), parentElement: null, append(c) { c.parentElement = this; }, insertBefore(c) { c.parentElement = this; } });
  const calls = [], timers = [], saved = {}, reloads = [], intervals = [];
  const ctx = vm.createContext({
    navigator: { languages: ['ko-KR'] }, sessionStorage: { getItem: (k) => { if (storageBlocked) throw new Error('blocked'); return store[k] ?? null; }, setItem: (k, v) => { if (storageBlocked) throw new Error('blocked'); store[k] = v; } }, location: { reload: () => reloads.push(Date.now()) }, crypto: { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) }, matchMedia: (q) => ({ matches: wide && q.includes('min-width'), addEventListener() {} }), addEventListener() {},
    document: { getElementById: el, querySelector: () => el('meta'), querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { on: new Set(), toggle(c, v) { if (v) this.on.add(c); else this.on.delete(c); } } }, scrollingElement: { scrollHeight: 0, scrollTop: 0, clientHeight: 0, dataset: {} } },
    setTimeout: (fn, ms) => timers.push(ms), clearTimeout() {}, setInterval: (fn) => intervals.push(fn), requestAnimationFrame: () => 0, cancelAnimationFrame() {}, Date, localStorage: { getItem: () => '저장된이름', setItem: (k, v) => (saved[k] = v) },
    fetch: async (url, opts) => { calls.push({ url, opts }); const r = responses.shift(); if (r instanceof Error) throw r; return r; },
  });
  ctx.window = ctx;
  for (const f of ['share/dict.js', 'js/00-md.js', 'share/share.js', 'share/dash.js', 'share/wide.js', 'share/org.js', 'share/cursor.js']) vm.runInContext(read(f), ctx, { filename: f });
  return { ctx, els, calls, timers, saved, reloads, intervals, poll: () => vm.runInContext('poll()', ctx) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('새 줄: 다음 폴링이 since=<지난 v> 로 묻고, 바뀐 스냅샷이면 새 요청이 그려진다 · 같으면 그대로', async () => {
  const p = load([json({ v: 'v1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['첫 질문']) })]);
  await tick();
  assert.match(p.els['sh-turns'].innerHTML, /첫 질문/);
  assert.doesNotMatch(p.els['sh-turns'].innerHTML, /두 번째/);
  assert.equal(p.calls[0].opts.redirect, 'manual'); // 로그인 302 를 뒤에서 따라가지 않는다
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return json({ v: 'v2', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['첫 질문', '두 번째 질문']) }); };
  await p.poll();
  assert.match(p.calls.at(-1).url, /since=v1/);
  assert.match(p.els['sh-turns'].innerHTML, /두 번째 질문/);
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return json({ v: 'v2', expiresAt: Date.now() + 60_000, now: Date.now(), same: true }); };
  await p.poll();
  assert.match(p.calls.at(-1).url, /since=v2/);
  assert.match(p.els['sh-turns'].innerHTML, /두 번째 질문/);
  assert.equal(p.els['sh-alert'].hidden, true);
});

test('인증 끝(이메일 초대 · Access): 처음엔 페이지를 한 번 새로 고침 · 60초 안에 또 걸리면 새로고침 없이 안내 + 진단 코드 · 저장소가 막히면 안내만', async () => {
  const cases = [
    [{ status: 0, ok: false, type: 'opaqueredirect', redirected: false, headers: { get: () => null } }, '(0 opaqueredirect)'],
    [{ status: 200, ok: true, type: 'basic', redirected: true, headers: { get: () => 'text/html' } }, '(200 basic redirected text/html)'],
    [{ status: 403, ok: false, type: 'basic', redirected: false, headers: { get: () => 'text/html' } }, '(403 basic text/html)'],
    [{ status: 401, ok: false, type: 'basic', redirected: false, headers: { get: () => 'text/html' } }, '(401 basic text/html)'], // Access 의 HTML 401 (우리 PIN 401 은 JSON)
    [{ status: 200, ok: true, type: 'basic', redirected: false, headers: { get: () => 'text/html; charset=utf-8' } }, '(200 basic text/html)'], // Access 로그인 HTML
  ];
  for (const [r, code] of cases) {
    const store = {};
    const first = load([r], store);
    await tick();
    assert.equal(first.reloads.length, 1, code); // 처음은 새로 고침(조용한 재인증 또는 코드 화면)
    assert.ok(Number(store['ad-share-reload']) > 0);
    const again = load([r], store); // 새로 고친 뒤 60초 안에 또
    await tick();
    assert.equal(again.reloads.length, 0, code);
    assert.equal(again.els['sh-alert'].hidden, false);
    assert.equal(again.els['sh-alert-text'].textContent, '인증을 다시 확인해야 해요 — 링크를 다시 열어 주세요(이메일 코드를 다시 물을 수 있어요 — 같은 이메일로 받은 새 코드를 넣으면 돼요)');
    assert.equal(again.els['sh-alert-code'].textContent, code); // 진단: 상태 · 종류만
    assert.equal(again.els['sh-reopen'].hidden, false);
    assert.deepEqual(again.timers, [], '더 묻지 않는다');
  }
  const blocked = load([cases[0][0]], {}, { storageBlocked: true });
  await tick();
  assert.equal(blocked.reloads.length, 0); // 고리가 될 수 있어 자동 새로고침 안 함
  assert.equal(blocked.els['sh-alert'].hidden, false);
  const pin = load([res(401, { enter: true })]);
  await tick();
  assert.equal(pin.reloads.length, 0); // 링크 + PIN 의 401 은 입장 화면(새로고침 아님)
});

test('연결 끊김: 머리에 알리고 계속 묻다가, 다시 되면 지운다 · 404(꺼짐)는 내용을 지우고 끝', async () => {
  const p = load([new TypeError('Failed to fetch')]);
  await tick();
  assert.equal(p.els['sh-alert'].hidden, false);
  assert.equal(p.els['sh-alert-text'].textContent, '연결이 끊겼어요 — 다시 시도하는 중…');
  assert.equal(p.els['sh-reopen'].hidden, true);
  assert.deepEqual(p.timers, [2000]);
  p.ctx.fetch = async () => json({ v: 'v1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['a']) });
  await p.poll();
  assert.equal(p.els['sh-alert'].hidden, true);
  p.ctx.fetch = async () => ({ status: 404, ok: false, type: 'basic', redirected: false, headers: { get: () => 'text/plain' } });
  await p.poll();
  assert.equal(p.els['sh-turns'].innerHTML, '');
  assert.equal(p.els['sh-title'].textContent, '공유가 끝났어요');
});

const res = (status, body) => ({ status, ok: status >= 200 && status < 300, type: 'basic', redirected: false, headers: { get: () => 'application/json; charset=utf-8' }, json: async () => body });
test('PIN 입장: 피드가 JSON 401 {enter:true} 이면 묻기를 멈추고 입장 화면(기억한 닉네임) — 틀림 · 잠김 · 꼴 안내, 맞으면 다시 묻고 닉네임을 기억', async () => {
  const p = load([res(401, { enter: true })]);
  await tick();
  assert.equal(p.els['sh-enter'].hidden, false);
  assert.equal(p.els['sh-main'].hidden, true);
  assert.equal(p.els['sh-name'].value, '저장된이름');
  assert.deepEqual(p.timers, []); // 입장 전엔 묻지 않는다
  assert.ok(!p.els['sh-alert'] || p.els['sh-alert'].hidden); // 인증 끝 안내가 아님
  const submit = () => p.els['sh-enter'].on.submit({ preventDefault() {} });
  p.els['sh-pin'].value = '12';
  await submit();
  assert.equal(p.els['sh-enter-msg'].textContent, '6자리 숫자 PIN 을 넣어 주세요');
  p.els['sh-pin'].value = '000000';
  p.ctx.fetch = async (url, o) => { p.calls.push({ url, o }); return res(403, { wrong: true, left: 3 }); };
  await submit();
  assert.equal(p.els['sh-enter-msg'].textContent, 'PIN 이 맞지 않아요 — 3번 남았어요');
  assert.deepEqual(JSON.parse(p.calls.at(-1).o.body), { pin: '000000', name: '저장된이름' });
  assert.equal(p.calls.at(-1).o.headers['Content-Type'], 'application/json');
  p.ctx.fetch = async () => res(429, { locked: 600 });
  await submit();
  assert.equal(p.els['sh-enter-msg'].textContent, '너무 많이 틀렸어요 — 10분 뒤 다시 해 주세요');
  p.els['sh-name'].value = '민지';
  p.els['sh-pin'].value = '042917';
  const queue = [res(200, { ok: true }), json({ v: 'v1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['들어온 뒤 질문']) })];
  p.ctx.fetch = async () => queue.shift();
  await submit();
  await tick();
  assert.equal(p.els['sh-enter'].hidden, true);
  assert.equal(p.els['sh-main'].hidden, false);
  assert.match(p.els['sh-turns'].innerHTML, /들어온 뒤 질문/);
  assert.equal(p.saved['ad-share-name'], '민지');
  assert.equal(p.els['sh-pin'].value, ''); // PIN 은 남기지 않는다
});

test('보는 사람 난수 v: sessionStorage 에 두어 새로고침해도 같음(이메일 초대의 셈) · 저장이 막히면 그때만 새 난수', async () => {
  const store = {};
  const p1 = load([new TypeError('x')], store);
  await tick();
  const p2 = load([new TypeError('x')], store);
  await tick();
  const v1 = p1.calls[0].url.match(/v=([a-f0-9]+)/)[1], v2 = p2.calls[0].url.match(/v=([a-f0-9]+)/)[1];
  assert.equal(v1, v2);
  assert.equal(store['ad-share-v'], v1);
});

test('429 이유별 문구 · 명단: 전체 · 같은 곳 · 요청 수 / 「보는 사람 N명 · 이름 (직접 입력), 익명 1 (나)」 · 이메일 초대는 「인증된 사람 N명」 · 글자로만', async () => {
  for (const [busy, text] of [['viewers', '지금 보는 사람이 너무 많아요 — 다시 시도하는 중…'], ['viewers-ip', '같은 곳에서 연 창이 너무 많아요 — 잠시 뒤 다시 시도해요…'], ['requests', '요청이 많아요 — 다시 시도하는 중…']]) {
    const p = load([res(429, { busy })]);
    await tick();
    assert.equal(p.els['sh-alert-text'].textContent, text, busy);
  }
  const p = load([json({ v: 'v1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['a']), crowd: { count: 2, list: [{ name: '<b>x</b>' }, { anon: 1, me: true }] } })]);
  await tick();
  assert.equal(p.els['sh-crowd'].textContent, '보는 사람 2명 · <b>x</b> (직접 입력), 익명 1 (나)'); // textContent 라 태그가 아니다
  const q = load([json({ v: 'v1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['a']), crowd: { count: 3 } })]);
  await tick();
  assert.equal(q.els['sh-crowd'].textContent, '인증된 사람 3명');
});

test('자동 새로고침은 같은 탭에서 최대 2번(보안 검토 10) — 60초가 지나 또 걸려도 세 번째부터는 안내만', async () => {
  const bad = { status: 0, ok: false, type: 'opaqueredirect', redirected: false, headers: { get: () => null } };
  const store = {};
  for (let i = 0; i < 4; i++) {
    store['ad-share-reload'] = String(Date.now() - 61_000); // 지난 새로고침이 60초 넘게 전
    if (i === 0) delete store['ad-share-reload'];
    const p = load([bad], store);
    await tick();
    assert.equal(p.reloads.length, i < 2 ? 1 : 0, `${i + 1}번째`);
    if (i >= 2) assert.equal(p.els['sh-alert'].hidden, false);
  }
  assert.equal(store['ad-share-reload-n'], '2');
});

test('대시보드 보기: 목록(프로젝트별 · 잠긴 세션은 「잠긴 세션 N개」 + 상태 점만 · 글자 이스케이프) → 누르면 ?s=id 로 그 세션 · 404 면 목록으로(공유 끝 아님) · 뒤로', async () => {
  const dash = { kind: 'dash', usage: { fiveHour: { percent: 32, resetsAt: 1 }, sevenDay: null }, sessions: [
    { id: 'AAAAAAAAAAAAAAAA', status: 'waiting', tool: 'claude', title: '<img src=x>', folder: 'project1', lastAt: 't', waiting: true, cpu: 3, mem: 734003200 },
  ], locked: { working: 1, idle: 2, constructor: 5 } };
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash })]);
  await tick();
  const html = p.els['sh-dash'].innerHTML;
  assert.equal(p.els['sh-dash'].hidden, false);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /잠긴 세션 3개/); // 이상한 열쇠(constructor)는 세지 않는다
  assert.equal((html.match(/class="dot-s (working|idle)"/g) ?? []).length, 3);
  assert.equal((html.match(/data-sid=/g) ?? []).length, 1); // 잠긴 세션은 누를 수 없다
  assert.match(html, /5시간 68% 남음/);
  assert.match(html, /CPU 3% · 메모리 700MB/);
  assert.equal(p.els['sh-title'].textContent, '대시보드');
  // 줄을 누르면 그 세션 대화
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return json({ v: 's1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['고른 세션 질문']) }); };
  p.els['sh-dash'].on.click({ target: { closest: () => ({ dataset: { sid: 'AAAAAAAAAAAAAAAA' } }) } });
  await p.poll();
  assert.match(p.calls.at(-1).url, /&s=AAAAAAAAAAAAAAAA/);
  assert.doesNotMatch(p.calls.at(-1).url, /since=d1/); // 목록의 since 를 섞지 않는다
  assert.match(p.els['sh-turns'].innerHTML, /고른 세션 질문/);
  assert.equal(p.els['sh-back'].hidden, false);
  // 그 세션이 잠기면 404 → 공유 끝이 아니라 목록으로
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return { status: 404, ok: false, type: 'basic', redirected: false, headers: { get: () => 'text/plain' } }; };
  await p.poll();
  assert.equal(p.els['sh-note'].textContent, '이 세션은 볼 수 없어요(잠겼거나 끝났어요)');
  assert.notEqual(p.els['sh-title'].textContent, '공유가 끝났어요');
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return json({ v: 'd2', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash }); };
  await p.poll();
  assert.doesNotMatch(p.calls.at(-1).url, /&s=/);
  assert.equal(p.els['sh-back'].hidden, true);
});

test('대시보드 보기 · 넓은 화면: 조직도(도구 → 폴더 → 세션 노드) · 잠긴 세션은 노드 · 폴더 상자 없이 위 띠 「잠긴 세션 N개」 · 이스케이프 · 노드 누르면 ?s=id · 대화 중에도 목록을 따로 받음', async () => {
  const dash = { kind: 'dash', usage: { fiveHour: { percent: 40, resetsAt: 1 }, sevenDay: null }, sessions: [
    { id: 'AAAAAAAAAAAAAAAA', status: 'waiting', tool: 'claude', title: '<img src=x onerror=1>', folder: 'proj<b>', lastAt: 't', waiting: true, cpu: 12, mem: 429916160 },
    { id: 'CCCCCCCCCCCCCCCC', status: 'idle', tool: 'codex', title: 'Codex one', folder: 'p2', lastAt: 't', waiting: false, cpu: null, mem: null },
  ], locked: { working: 2 } };
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash })], {}, { wide: true });
  await tick();
  const svg = p.els['sh-vp'].innerHTML;
  assert.equal(p.ctx.document.body.classList.on.has('dash-wide'), true);
  assert.equal(p.els['sh-org'].hidden, false);
  assert.equal((svg.match(/data-sid=/g) ?? []).length, 2); // 세션 노드 둘 — 잠긴 세션 노드 없음
  assert.match(svg, /&lt;img src=x on…/); // 노드 폭에 맞춰 자름
  assert.doesNotMatch(svg, /<img|<b>/);
  assert.match(svg, /proj&lt;b&gt;/);
  assert.equal((svg.match(/class="node proj group/g) ?? []).length, 2); // 폴더 상자는 잠기지 않은 세션의 둘만
  assert.match(svg, />Claude Code</);
  assert.match(svg, />Codex</);
  assert.match(svg, /CPU 12%/);
  assert.match(p.els['sh-side'].innerHTML, /잠긴 세션 2개/); // 왼쪽 목록 맨 아래 한 줄
  assert.equal((p.els['sh-side'].innerHTML.match(/data-sid=/g) ?? []).length, 2);
  assert.match(p.els['sh-usage'].innerHTML, /5시간 60% 남음/);
  assert.match(p.els['sh-chips'].innerHTML, /승인 필요<\/span><b>1<\/b>/);
  assert.match(p.els['sh-chips'].innerHTML, /작업 중<\/span><b>2<\/b>/); // 잠긴 작업 중 2 포함
  assert.equal(p.els['sh-note'].textContent, '조직도에서 세션을 누르면 대화가 여기 보여요');
  // 노드를 누르면 오른쪽 칸에 그 세션 대화
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return json({ v: 's1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: snap(['고른 세션']) }); };
  p.els['sh-graph'].on.click({ target: { closest: () => ({ dataset: { sid: 'CCCCCCCCCCCCCCCC' } }) } });
  assert.match(p.els['sh-vp'].innerHTML, /class="node +idle sel" data-sid="CCCCCCCCCCCCCCCC"/); // 연 세션 강조
  await p.poll();
  assert.match(p.calls.at(-1).url, /&s=CCCCCCCCCCCCCCCC/);
  assert.match(p.els['sh-turns'].innerHTML, /고른 세션/);
  // 대화 중에도 조직도용 목록을 따로(?s 없이) — 바뀐 목록이면 다시 그림
  p.ctx.fetch = async (url) => { p.calls.push({ url }); return json({ v: 'd2', expiresAt: Date.now() + 60_000, now: Date.now(), snap: { ...dash, sessions: dash.sessions.slice(1) } }); };
  for (const fn of p.intervals) await fn();
  assert.ok(p.calls.some((c) => /feed\?v=[a-f0-9]+&since=d1$/.test(c.url)), p.calls.map((c) => c.url).join(' '));
  assert.equal((p.els['sh-vp'].innerHTML.match(/data-sid=/g) ?? []).length, 1);
});

test('대시보드 보기 · 좁은 화면: 조직도 없이 목록 그대로', async () => {
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: { kind: 'dash', usage: {}, sessions: [{ id: 'AAAAAAAAAAAAAAAA', status: 'idle', tool: 'claude', title: 'A', folder: 'p', lastAt: 't', cpu: null, mem: null }], locked: {} } })]);
  await tick();
  assert.equal(p.ctx.document.body.classList.on.has('dash-wide'), false);
  assert.notEqual(p.els['sh-org'].hidden, false);
  assert.equal(p.els['sh-vp']?.innerHTML ?? '', '');
  assert.match(p.els['sh-dash'].innerHTML, /data-sid="AAAAAAAAAAAAAAAA"/);
});

test('대시보드 보기 · 조직도 class 겹 방어: status · tool 은 허용 목록만(모르는 도구는 노드 없음 · 이상한 상태는 class 에서 빠짐)', async () => {
  const dash = { kind: 'dash', usage: {}, locked: {}, sessions: [
    { id: 'AAAAAAAAAAAAAAAA', status: 'idle" onclick="x', tool: 'claude', title: 'A', folder: 'p', cpu: null, mem: null },
    { id: 'BBBBBBBBBBBBBBBB', status: 'idle', tool: 'evil" x="', title: 'B', folder: 'p', cpu: null, mem: null },
  ] };
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash })], {}, { wide: true });
  await tick();
  const svg = p.els['sh-vp'].innerHTML;
  assert.doesNotMatch(svg, /onclick|evil/);
  assert.equal((svg.match(/data-sid=/g) ?? []).length, 1);
  assert.match(svg, /class="node +" data-sid="AAAAAAAAAAAAAAAA"/);
});

test('서로의 커서 · 보기 페이지: 피드에 cursors 가 없으면 보내지 않음 · 넓은 화면 + 켜짐이면 1초마다 POST ./presence(내 커서) · 응답의 주인 커서를 그림 · 404 면 멈춤 · 좁은 화면은 보내지 않음', async () => {
  const dash = { kind: 'dash', usage: {}, locked: {}, sessions: [{ id: 'AAAAAAAAAAAAAAAA', status: 'idle', tool: 'claude', title: 'A', folder: 'p', cpu: null, mem: null }] };
  const presenceCalls = (p) => p.calls.filter((c) => /presence/.test(c.url));
  const runAll = async (p) => { for (const fn of p.intervals) await fn(); };
  // 꺼짐: 피드에 cursors 없음 → 보내지 않음
  const off = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash })], {}, { wide: true });
  await tick();
  off.ctx.fetch = async (url, opts) => { off.calls.push({ url, opts }); return json({ cursors: [] }); };
  await runAll(off);
  assert.equal(presenceCalls(off).length, 0);
  // 켜짐 + 넓은 화면
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), cursors: true, snap: dash })], {}, { wide: true });
  await tick();
  p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return /presence/.test(url) ? json({ cursors: [{ who: 'owner', id: 'AAAAAAAAAAAAAAAA', fx: 0.5, fy: 0.5 }] }) : json({ v: 'd1', same: true, expiresAt: Date.now() + 60_000, now: Date.now(), cursors: true }); };
  // 노드 한가운데(조직도 좌표 → 화면 좌표)
  const [nx, ny] = JSON.parse(vm.runInContext('JSON.stringify([orgView.x + (orgNodes[0].x + orgNodes[0].w / 2) * orgView.k, orgView.y + (orgNodes[0].y + orgNodes[0].h / 2) * orgView.k])', p.ctx));
  p.els['sh-graph'].on.pointermove({ clientX: nx, clientY: ny });
  await runAll(p);
  const c = presenceCalls(p).at(-1);
  assert.ok(c, '보냄');
  assert.equal(c.opts.method, 'POST');
  assert.match(c.url, /^\.\/presence\?v=[a-f0-9]{16}$/);
  const body = JSON.parse(c.opts.body);
  assert.equal(body.c[0], 'AAAAAAAAAAAAAAAA'); // 가장 가까운 세션 노드 기준
  assert.match(p.els['sh-cur'].innerHTML, /class="sh-cursor"/);
  assert.match(p.els['sh-cur'].innerHTML, /공유한 사람/);
  // 노드에서 먼 빈 곳 → 숨김(null)
  p.els['sh-graph'].on.pointermove({ clientX: nx + 1000, clientY: ny });
  await runAll(p);
  assert.equal(JSON.parse(presenceCalls(p).at(-1).opts.body).c, null);
  // 주인이 끄면(404) 그리기를 지우고 멈춤
  p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return { status: 404, ok: false, type: 'basic', redirected: false, headers: { get: () => 'text/plain' } }; };
  await runAll(p);
  assert.equal(vm.runInContext('curAt.shown', p.ctx), false); // 숨김(서서히 투명 — 다음에 나타나면 그 자리에서, 보간 없음)
  const n = presenceCalls(p).length;
  await runAll(p);
  assert.equal(presenceCalls(p).length, n);
  // 좁은 화면: 켜져 있어도 보내지 않음
  const narrow = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), cursors: true, snap: dash })]);
  await tick();
  narrow.ctx.fetch = async (url, opts) => { narrow.calls.push({ url, opts }); return json({ cursors: [] }); };
  await runAll(narrow);
  assert.equal(presenceCalls(narrow).length, 0);
});

test('4545 같은 3단(넓은 화면): 머리 CPU 칩(숫자 · 압력 색) · 왼쪽 카드(이스케이프 · 폴더 · 서브 N) · 조직도 화살표는 판에 있는 두 세션 사이만 「→ N」 · 서브에이전트는 「진행 중 N개」 · 「완료 N개」 칸 · 좁은 화면은 목록만', async () => {
  const A = 'AAAAAAAAAAAAAAAA', B = 'BBBBBBBBBBBBBBBB';
  const dash = { kind: 'dash', usage: {}, locked: {}, sys: { cpu: 18, mem: { used: 12025908428, total: 17179869184 }, pressure: 'warn' },
    sessions: [
      { id: A, status: 'working', tool: 'claude', title: '<i>Lead</i>', folder: 'proj', lastAt: new Date(Date.now() - 90_000).toISOString(), cpu: 12, mem: null, subs: { running: 1, done: 3 } },
      { id: B, status: 'idle', tool: 'codex', title: 'Ops', folder: 'proj', lastAt: null, cpu: null, mem: null },
    ],
    links: [{ from: A, to: B, n: 38 }, { from: B, to: A, n: 24 }, { from: A, to: 'ZZZZZZZZZZZZZZZZ', n: 5 }] };
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash })], {}, { wide: true });
  await tick();
  assert.equal(p.els['sh-sys'].textContent, 'CPU 18/100% · 메모리 11.2/16GB');
  assert.match(p.els['sh-sys'].className, /warn/);
  const side = p.els['sh-side'].innerHTML;
  assert.match(side, /&lt;i&gt;Lead&lt;\/i&gt;/);
  assert.doesNotMatch(side, /<i>/);
  assert.match(side, /proj · 1분 전 · 서브 4/);
  const svg = p.els['sh-vp'].innerHTML;
  assert.equal((svg.match(/class="link"/g) ?? []).length, 2); // 판에 없는 id 로 가는 화살표는 그리지 않음
  assert.match(svg, />→ 38</);
  assert.match(svg, />← 24</);
  assert.match(svg, />진행 중 1개</);
  assert.doesNotMatch(svg, /NaN|undefined/); // 쌓인 서브에이전트 칸도 크기 · 자리가 숫자
  assert.match(svg, />완료 3개</);
  assert.doesNotMatch(svg, /ZZZZ/);
  // 좁은 화면: 머리줄 · 왼쪽 목록 없이 지금 목록
  const n = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), snap: dash })]);
  await tick();
  assert.notEqual(n.els['sh-side']?.hidden, false);
  assert.equal(n.els['sh-side']?.innerHTML ?? '', '');
  assert.match(n.els['sh-dash'].innerHTML, /data-sid="AAAAAAAAAAAAAAAA"/);
});

test('주인 커서: 숨겼다 다시 나타나면 그 자리에서 바로(앞 자리에서 미끄러지지 않음)', async () => {
  const dash = { kind: 'dash', usage: {}, locked: {}, sessions: [{ id: 'AAAAAAAAAAAAAAAA', status: 'idle', tool: 'claude', title: 'A', folder: 'p', cpu: null, mem: null }, { id: 'BBBBBBBBBBBBBBBB', status: 'idle', tool: 'claude', title: 'B', folder: 'q', cpu: null, mem: null }] };
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), cursors: true, snap: dash })], {}, { wide: true });
  await tick();
  const owner = (id) => { p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return /presence/.test(url) ? json({ cursors: id ? [{ who: 'owner', id, fx: 0.5, fy: 0.5 }] : [] }) : json({ v: 'd1', same: true, expiresAt: Date.now() + 60_000, now: Date.now(), cursors: true }); }; };
  const run = async () => { for (const fn of p.intervals) await fn(); };
  owner('AAAAAAAAAAAAAAAA'); await run();
  owner(null); await run(); // 숨김
  owner('BBBBBBBBBBBBBBBB'); await run(); // 다른 노드에서 다시
  const [x, tx] = JSON.parse(vm.runInContext('JSON.stringify([curAt.x, orgNodes[1].x + 0.5 * orgNodes[1].w])', p.ctx));
  assert.equal(x, tx); // 보간 없이 그 자리
});
