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
  const el = (id) => (els[id] ??= { id, hidden: ['sh-alert', 'sh-reopen', 'sh-enter'].includes(id), _t: '', get textContent() { return this._t; }, set textContent(v) { this._t = v; if (v === '' && this.children) this.children.length = 0; }, innerHTML: '', className: '', value: '', disabled: false, dataset: {}, on: {}, attrs: {}, addEventListener(k, fn) { this.on[k] = fn; }, focus() {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? ''; }, classList: { on: new Set(), add() {}, remove() {}, toggle(c, v) { if (v) this.on.add(c); else this.on.delete(c); } }, getBoundingClientRect: () => ({ width: 1000, height: 800, left: 0, top: 0 }), parentElement: null, append(...cs) { for (const c of cs) { c.parentElement = this; (this.children ??= []).push(c); } }, insertBefore(c) { c.parentElement = this; } });
  const calls = [], timers = [], saved = {}, reloads = [], intervals = [];
  const ctx = vm.createContext({
    navigator: { languages: ['ko-KR'] }, sessionStorage: { getItem: (k) => { if (storageBlocked) throw new Error('blocked'); return store[k] ?? null; }, setItem: (k, v) => { if (storageBlocked) throw new Error('blocked'); store[k] = v; } }, location: { reload: () => reloads.push(Date.now()) }, crypto: { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) }, matchMedia: (q) => ({ matches: wide && q.includes('min-width'), addEventListener() {} }), addEventListener() {},
    document: { getElementById: el, querySelector: () => el('meta'), querySelectorAll: () => [], addEventListener() {}, createElement: (tag) => ({ tag, children: [], textContent: '', className: '', title: '', append(...c) { this.children.push(...c); } }), documentElement: { dataset: {} }, body: { classList: { on: new Set(), toggle(c, v) { if (v) this.on.add(c); else this.on.delete(c); } }, style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } } }, scrollingElement: { scrollHeight: 0, scrollTop: 0, clientHeight: 0, dataset: {} } },
    setTimeout: (fn, ms) => timers.push(ms), clearTimeout() {}, innerHeight: 1000, removeEventListener() {}, setInterval: (fn) => intervals.push(fn), requestAnimationFrame: () => 0, cancelAnimationFrame() {}, Date, localStorage: { getItem: () => '저장된이름', setItem: (k, v) => (saved[k] = v) },
    fetch: async (url, opts) => { calls.push({ url, opts }); const r = responses.shift(); if (r instanceof Error) throw r; return r; },
  });
  ctx.window = ctx;
  for (const f of ['share/dict.js', 'js/00-md.js', 'share/share.js', 'share/dash.js', 'share/wide.js', 'share/org.js', 'share/together.js']) vm.runInContext(read(f), ctx, { filename: f });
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


test('함께 보기 · 보기 페이지: 피드 together → 조직도 노드에 이름 동그라미(이스케이프 · 나 표시 · +N) · 채팅 글은 글자로만 · 닉네임 없으면 입력 칸 대신 안내 · 다음 피드에 &cs= · 위치를 바뀔 때 + 10초마다 보냄 · 꺼지면 거둠', async () => {
  const A = 'AAAAAAAAAAAAAAAA';
  const dash = { kind: 'dash', usage: {}, locked: {}, sessions: [{ id: A, status: 'idle', tool: 'claude', title: 'A', folder: 'p', cpu: null, mem: null }] };
  const tg = { views: [{ who: 'owner', s: A }, { who: { name: '<b>지</b>' }, s: A }, { who: { anon: 2 }, s: A, me: true }, { who: { anon: 3 }, s: A }], chat: [{ n: 1, who: { name: '<img src=x>' }, text: '<script>x</script>', at: 1 }, { n: 2, who: 'owner', text: '주인', at: 2 }, { n: 3, who: { name: '공유한 사람 팬' }, text: '흉내', at: 3 }], chatOn: true, canChat: false };
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), crowd: { count: 2, list: [] }, together: tg, snap: dash })], {}, { wide: true });
  await tick();
  const svg = p.els['sh-views'].innerHTML;
  assert.equal((svg.match(/class="tg-vw/g) ?? []).length, 4); // 3 + 「+1」
  assert.match(svg, /&lt;b&gt;지&lt;\/b&gt;/);
  assert.doesNotMatch(svg, /<b>/);
  assert.match(svg, /익명 2 \(나\)/);
  assert.match(svg, />\+1</);
  const li = p.els['sh-chat-list'].children[0];
  assert.equal(li.children[0].textContent, '<img src=x>'); // 글자로만
  assert.equal(li.children[0].className, ''); // 보는 사람 글 — 주인 모양 아님
  const kids = p.els['sh-chat-list'].children;
  assert.deepEqual([kids[1].children[0].className, kids[1].children[0].textContent], ['own', '공유한 사람 ✓']); // 주인 글만 배지 · ✓
  assert.deepEqual([kids[2].children[0].className, kids[2].children[0].textContent], ['', '공유한 사람 팬']); // 비슷한 닉네임은 보통 모양
  assert.match(svg, /class="tg-vw c\d own"/); // 주인 동그라미만 own(✓)
  assert.equal((svg.match(/ own"/g) ?? []).length, 1);
  assert.equal(li.children[2].textContent, '<script>x</script>');
  assert.equal(p.els['sh-chat-form'].hidden, true); // 닉네임 없음
  assert.match(p.els['sh-chat-note'].textContent, /닉네임을 정하면/);
  assert.equal(p.els['sh-chat'].hidden, false);
  assert.equal(p.els['sh-chat'].classList.on.has('folded'), false); // 함께 보기가 켜지면 처음부터 펼침
  assert.equal(p.els['sh-chat-head'].attrs['aria-expanded'], 'true');
  const pres = p.calls.find((c) => /presence/.test(c.url));
  assert.deepEqual(JSON.parse(pres.opts.body), { s: null });
  // 다음 피드는 &cs=1 · 같은 위치면 10초 안에는 다시 안 보냄
  p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return json({ v: 'd1', same: true, expiresAt: Date.now() + 60_000, now: Date.now(), crowd: { count: 2, list: [] }, together: { ...tg, chat: [] } }); };
  await p.poll();
  assert.match(p.calls.filter((c) => /feed/.test(c.url)).at(-1).url, /&cs=3$/);
  assert.equal(p.calls.filter((c) => /presence/.test(c.url)).length, 1);
  // 꺼짐: together 없음 → 동그라미 · 창 거둠
  p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return json({ v: 'd1', same: true, expiresAt: Date.now() + 60_000, now: Date.now() }); };
  await p.poll();
  assert.equal(p.els['sh-views'].innerHTML, '');
  assert.equal(p.els['sh-chat'].hidden, true);
  assert.deepEqual([p.els['sh-chat-list'].children.length, p.els['sh-pill'].hidden], [0, true]); // 꺼지면 글 · 알약도 비움(다시 켜면 빈 채로)
  await p.poll(); // 그다음 피드부터 cs 없음
  assert.doesNotMatch(p.calls.at(-1).url, /cs=/);
});

test('함께 보기 섹션(보기 페이지): 글 줄(보낸 사람 · 시각 · 본문) · 머리 「N명 보는 중」 · 빈 상태 한 줄 · 읽지 않은 수는 보이고 맨 아래일 때만 0 · 내 글은 안 셈 · 머리줄 알약 · 탭 제목 · 접기 · 높이 기억 · 남은 글자 · Enter', async () => {
  const A = 'AAAAAAAAAAAAAAAA';
  const dash = { kind: 'dash', usage: {}, locked: {}, sessions: [{ id: A, status: 'idle', tool: 'claude', title: 'A', folder: 'p', cpu: null, mem: null }] };
  const at = new Date(2026, 11, 2, 9, 5).getTime();
  const tg = (chat) => ({ views: [], chat, chatOn: true, canChat: true });
  const p = load([json({ v: 'd1', expiresAt: Date.now() + 60_000, now: Date.now(), crowd: { count: 3, list: [] }, together: tg([]), snap: dash })], {}, { wide: true });
  await tick();
  assert.equal(p.els['sh-chat-empty'].hidden, false); // 아직 대화가 없어요
  assert.equal(p.els['sh-chat-title'].textContent, '3명 보는 중');
  assert.equal(p.ctx.document.body.style.vars['--tgh'], '378px'); // (1000 - 56) 의 40%
  const ul = p.els['sh-chat-list'];
  const more = (chat) => { p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return json({ v: 'd1', same: true, expiresAt: Date.now() + 60_000, now: Date.now(), crowd: { count: 3, list: [] }, together: tg(chat) }); }; };
  Object.assign(ul, { scrollHeight: 900, scrollTop: 600, clientHeight: 300 });
  more([{ n: 1, who: 'owner', text: '첫 글', at }]); await p.poll();
  assert.deepEqual(ul.children.at(-1).children.map((c) => c.textContent), ['공유한 사람 ✓', '09:05', '첫 글']);
  assert.deepEqual([ul.scrollTop, p.els['sh-chat-n'].hidden, p.els['sh-pill'].hidden], [900, true, true]); // 맨 아래 → 바로 읽음
  // 위로 올려 읽는 중: 붙잡지 않고 숫자 · 「새 글 N개 ↓」 · 알약 · 탭 제목
  Object.assign(ul, { scrollTop: 100 });
  more([{ n: 2, who: { name: 'B' }, text: '둘', at }, { n: 3, who: { name: 'B' }, text: '셋이에요', at }]); await p.poll();
  assert.equal(ul.scrollTop, 100);
  assert.deepEqual([p.els['sh-chat-n'].textContent, p.els['sh-chat-new'].textContent, p.els['sh-pill'].hidden, p.els['sh-pill-t'].textContent], ['2', '새 글 2개 ↓', false, 'B: 셋이에요']);
  assert.match(p.ctx.document.title, /^💬 2 · /);
  // 맨 아래까지 내리면 읽음
  Object.assign(ul, { scrollTop: 600 }); p.els['sh-chat-list'].on.scroll();
  assert.deepEqual([p.els['sh-chat-n'].hidden, p.els['sh-pill'].hidden], [true, true]);
  assert.doesNotMatch(p.ctx.document.title, /💬/);
  // 접기 → 기억 · 접힌 동안 새 글은 읽지 않은 채 → 알약 누르면 펼침 · 읽음
  p.els['sh-chat-head'].on.click();
  assert.equal(p.saved['ad-share-chat-folded'], '1');
  assert.equal(p.ctx.document.body.classList.on.has('tg-folded'), true);
  more([{ n: 4, who: { name: 'B' }, text: '넷', at }]); await p.poll();
  assert.equal(p.els['sh-chat-n'].textContent, '1');
  p.els['sh-pill'].on.click();
  assert.deepEqual([p.els['sh-chat'].classList.on.has('folded'), p.els['sh-chat-n'].hidden, p.els['sh-pill'].hidden], [false, true, true]);
  // 높이 ↑ 키 → 기억
  p.els['sh-chat-grip'].on.keydown({ key: 'ArrowUp', preventDefault() {} });
  assert.equal(p.saved['ad-share-chat-h'], '402');
  // 남은 글자 · Enter → 보낸 글 번호(답의 n)는 내 글이라 위로 올려 있어도 안 셈
  p.els['sh-chat-in'].value = '안녕하세요';
  p.els['sh-chat-in'].on.input();
  assert.equal(p.els['sh-chat-left'].textContent, '115');
  p.ctx.fetch = async (url, opts) => { p.calls.push({ url, opts }); return json({ n: 5 }); };
  await p.els['sh-chat-form'].on.submit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(p.calls.at(-1).opts.body), { text: '안녕하세요' });
  assert.deepEqual([p.els['sh-chat-in'].value, p.els['sh-chat-left'].textContent], ['', '120']);
  Object.assign(ul, { scrollTop: 100 });
  more([{ n: 5, who: { name: '나' }, text: '안녕하세요', at }]); await p.poll();
  assert.equal(p.els['sh-chat-n'].hidden, true);
});
