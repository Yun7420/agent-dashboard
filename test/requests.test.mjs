// 옆 칸 「이 세션 요청」(public/js/27-requests.js, 브라우저 없이 node:vm): 최근 순 카드 · 상태(맨 위만 세션 상태 · 중단 줄은 빼고 앞 요청에 ✕) ·
// 보조 줄(걸린 시간 · ↙ 보낸 세션 · 고친 파일) · 기록 탭이 받은 것(promptLog)만 씀 · 처음 30 + 더 보기 · 카드 누르면 기록 탭 · 기본 펼침 · 가장자리 탭으로 접기(얇은 띠) · 자리 잡기 / 겹쳐 띄우기 · 좁은 화면은 탭 · Esc
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const els = {};
let mainW = 1368;
const el = (sel) => (els[sel] ??= {
  sel, hidden: sel === '#req-side' || sel === '#req-view', value: '', innerHTML: '', dataset: {}, style: { setProperty(k, v) { this[k] = v; }, getPropertyValue(k) { return this[k] ?? ''; } }, on: {}, attrs: {}, focused: 0, offsetHeight: 40, offsetWidth: 620,
  classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); }, add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
  addEventListener(ev, fn) { (this.on[ev] ??= []).push(fn); }, dispatchEvent(e) { (this.on[e.type] ?? []).forEach((f) => f(e)); }, setAttribute(k, v) { this.attrs[k] = v; },
  getBoundingClientRect() { return { width: sel === '#drawer' ? 620 + (this.classList.contains('side-dock') ? parseFloat(this.style['--side-w']) || 0 : 0) : 0, right: mainW, top: 60, height: 840 }; }, get clientWidth() { return sel === 'main' ? mainW : 0; },
  querySelector: () => null, querySelectorAll: () => [], focus() { this.focused++; },
});
const calls = [];
const g = browserStub({ document: { querySelector: el, addEventListener() {}, hidden: true }, Event: class { constructor(type) { this.type = type; } }, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1368, window: { addEventListener() {} } });
const { run, ctx } = loadFront(['00-md.js', '01-core.js', '27-requests.js'].map((f) => f), { ...g, hist: { key: null, q: '', items: [], total: 0 }, compact: { key: null }, asideW: () => 296, setTab: (t) => { ctx.drawerTab = t; ctx.__tab = t; }, fetchHistory: async (key, o) => { calls.push(['fetch', key, o.offset]); return { items: ctx.__more ?? [], nextOffset: null }; }, loadHistory: async () => true, renderHistory: () => {} });
const iso = (min) => new Date(Date.parse('2026-12-08T01:00:00Z') + min * 60_000).toISOString();
const turn = (n, prompt, startMin, endMin, s = {}) => ({ n, at: iso(startMin), end: iso(endMin), prompt, tools: 3, reply: '', edits: s.edits ?? 0, from: s.from ?? null });
// 기록 탭 첫 묶음(최신이 위): 지금 턴 · 중단 줄 · 중단된 요청 · 끝난 요청
ctx.__log = [
  turn(4, 'v0.3 범위 정리해서 PR 올려 줘', 30, 32, { edits: 3, from: { kind: 'peer', name: 'Planner' } }),
  turn(3, '[Request interrupted by user]', 20, 20),
  turn(2, '애니메이션 전부 다시 만들어 줘', 19, 19.5),
  turn(1, '맵 범위 계산 고쳐 줘\n두 번째 줄', 0, 6.5, { edits: 2 }),
];
run(`state = { home: '/Users/me', sessions: [{ key: 'claude:a', status: 'working', cwd: '/w/a' }] }; selected = 'claude:a'; promptLog = __log; compact.key = 'claude:a'; hist.key = 'claude:a'; hist.total = 4;`);
const side = el('#req-side'), cards = () => [...side.innerHTML.matchAll(/class="rq-card (\w+)" data-req-n="(\d+)"[^>]*><span class="rq-t">([^<]*)<\/span><span class="rq-m">(.*?)<\/span><\/button>/g)].map((m) => ({ cls: m[1], n: m[2], text: m[3], meta: m[4].replace(/<[^>]+>/g, '') }));

test('기본 펼침 · 1368 이면 패널 오른쪽 여백에 자리 · 조직도가 160 보다 좁아지면 겹쳐 띄움 · 좁은 화면은 칸 · 탭 없음 · 폭 220~420', () => {
  run('sideLayout()');
  const fold = el('#req-fold');
  assert.deepEqual([side.hidden, fold.hidden, el('#drawer').classList.contains('side-dock'), side.classList.contains('over')], [false, false, true, false]);
  mainW = 1280; run('sideLayout()'); // 1280 - 296 - 620 - 280 = 84
  assert.deepEqual([el('#drawer').classList.contains('side-dock'), side.classList.contains('over'), fold.classList.contains('over')], [false, true, true]);
  mainW = 1368; ctx.innerWidth = 800; run('sideLayout()');
  assert.deepEqual([side.hidden, fold.hidden], [true, true]);
  ctx.innerWidth = 1368; run('sideLayout()');
  run('sideSetW(100)'); assert.equal(run('pref.reqSideW'), 220);
  run('sideSetW(900)'); assert.equal(run('pref.reqSideW'), 420);
  run('delete pref.reqSideW; sideLayout()');
});

test('접기 탭(왼쪽 목록 접기와 같은 .edge-tab): 누르면 얇은 띠(28px) · 내용 숨김 · 다시 누르면 펼침 · 기억(pref.reqFolded) · 머리 × · 패널 머리 칸 단추 없음', async () => {
  const fold = el('#req-fold');
  fold.on.click.forEach((f) => f());
  assert.equal(run('pref.reqFolded'), true);
  assert.deepEqual([side.hidden, side.classList.contains('folded'), fold.classList.contains('folded'), el('#drawer').style['--side-w'], fold.attrs['aria-expanded'], fold.attrs['aria-label']], [false, true, true, '28px', 'false', '요청 칸 펼치기']);
  fold.on.click.forEach((f) => f());
  assert.deepEqual([run('pref.reqFolded'), side.classList.contains('folded'), el('#drawer').style['--side-w'], fold.attrs['aria-expanded']], [false, false, '280px', 'true']);
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../public/css/04-drawer.css', import.meta.url), 'utf8');
  assert.match(html, /<button type="button" class="edge-tab req-fold" id="req-fold"/);
  assert.doesNotMatch(html + fs.readFileSync(new URL('../public/js/27-requests.js', import.meta.url), 'utf8'), /req-side-btn|data-side-fold/);
  assert.match(css, /\.req-side\.folded > \* \{ display: none; \}/);
});

test('카드: 모두 같은 꼴(글 + 보조 한 줄, 이름표 줄 없음) · 최근 순 · 맨 위만 세션 상태(작업 중 ▶) · 중단 줄은 빼고 앞 요청에 ✕ · 끝난 것 ✓ · 보조 줄(걸린 시간 · ↙ 보낸 세션 · 고친 파일 — 명령 · 실패 없음) · 요청 첫 줄만', () => {
  run('reqRender()');
  const c = cards();
  assert.deepEqual(c.map((x) => [x.cls, x.n]), [['cur', '4'], ['x', '2'], ['done', '1']]);
  assert.match(c[0].meta, /^▶ 작업 중 · [\d:]+ · ↙ Planner · 파일 3$/, '보낸 세션은 보조 줄 안에');
  assert.match(c[1].meta, /^✕ 중단 · 0:30$/);
  assert.match(c[2].meta, /^✓ 끝남 · 6:30 · 파일 2$/);
  assert.doesNotMatch(side.innerHTML, /ask-who|명령|실패|최근 순/, '이름표 줄 · 명령 · 실패 · 「최근 순」 없음');
  assert.equal(c[2].text, '맵 범위 계산 고쳐 줘', '여러 줄 요청은 첫 줄만');
  assert.doesNotMatch(side.innerHTML, /Request interrupted/);
  run("state.sessions[0].status = 'waiting'; reqRender()");
  assert.equal(cards()[0].cls, 'wait', '승인 필요면 ⏸ — 맨 위만');
  run("state.sessions[0].status = 'idle'; reqRender()");
  assert.equal(cards()[0].cls, 'done');
  run("state.sessions[0].status = 'background'; reqRender()");
  assert.equal(cards()[0].cls, 'done', '백그라운드 명령만 도는 중 = 턴 끝남(✓) — 턴 중엔 공식 상태가 busy');
  assert.doesNotMatch(side.innerHTML, /하는 중/, '머리 「하는 중 1」 없음');
});

test('데이터: 기록 탭이 받은 것(promptLog)만 — 다른 세션 몫이면 그리지 않음 · 처음 30개 + 더 보기는 같은 /api/history 나눠 받기 · 카드 누르면 기록 탭', async () => {
  run("compact.key = 'claude:other'; reqRender()");
  assert.equal(cards().length, 0, '다른 세션의 promptLog 는 쓰지 않는다');
  run(`compact.key = 'claude:a'; promptLog = Array.from({ length: 80 }, (_, i) => ({ n: 80 - i, at: '${iso(0)}', end: '${iso(1)}', prompt: '요청 ' + (80 - i), edits: 0 })); req.shown = 30; reqRender()`);
  assert.equal(cards().length, 30);
  side.on.click.forEach((f) => f({ target: { closest: (q) => (q === '[data-req-more]' ? {} : null) } }));
  assert.equal(cards().length, 60, '받아 둔 80개 안에서는 더 묻지 않는다');
  calls.length = 0;
  ctx.__more = [{ n: 0, at: iso(0), end: iso(1), prompt: '더 오래된 요청', edits: 0 }];
  run('req.shown = 80'); await run('reqMore()');
  assert.deepEqual(calls, [['fetch', 'claude:a', 80]], '그다음은 기록 탭과 같은 나눠 받기(offset 80)');
  side.on.click.forEach((f) => f({ target: { closest: (q) => (q === '[data-req-n]' ? { dataset: { reqN: '5' } } : null) } }));
  assert.equal(ctx.__tab, 'log', '카드를 누르면 기록 탭');
});

test('잠긴 세션(#drawer.sealed)이면 칸 자리 · 겹쳐 띄우기 · 접기 탭 없음(접힘 기억은 그대로) · 풀리면 다시', () => {
  run('sideLayout()');
  assert.deepEqual([side.hidden, el('#drawer').classList.contains('side-dock')], [false, true]);
  el('#drawer').classList.add('sealed'); run('sideLayout()');
  assert.deepEqual([side.hidden, el('#req-fold').hidden, el('#drawer').classList.contains('side-dock'), side.classList.contains('over')], [true, true, false, false], '잠기면 패널 여백(칸 자리)도 탭도 없다');
  mainW = 1280; run('sideLayout()');
  assert.equal(side.classList.contains('over'), false, '좁아도 겹쳐 띄우지 않는다');
  mainW = 1368; el('#drawer').classList.remove('sealed'); run('sideLayout()');
  assert.deepEqual([side.hidden, el('#req-fold').hidden, el('#drawer').classList.contains('side-dock')], [false, false, true], '풀리면 그대로');
});

test('Esc 는 퍼지지 않고 입력 칸으로', () => {
  let stopped = 0; const before = el('#msg').focused;
  side.on.keydown.forEach((f) => f({ key: 'Escape', target: side, stopPropagation() { stopped++; }, preventDefault() {} }));
  assert.deepEqual([stopped, el('#msg').focused], [1, before + 1]);
});

test('카드 모양(css): 요청 글 · 보조 줄 모두 한 줄 말줄임 — 두 줄 자리 · 두 줄 말줄임 없음(사용자 12-08 「한 줄 … 으로」)', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../public/css/04-drawer.css', import.meta.url), 'utf8');
  assert.match(css, /\.rq-card > \* \{[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/);
  const rqT = css.match(/^\.rq-t \{[^}]*\}/m)[0];
  assert.doesNotMatch(rqT, /line-clamp|white-space: normal|[{;]\s*height:/, '요청 글은 한 줄(줄바꿈 · 두 줄 자리 없음)');
});

test('칸 제목의 34% 상한 떼기가 세션 패널 머리 규칙(#drawer .head-top h2)을 이긴다 — 칸이 #drawer 안이라 고르기 세기가 낮으면 영어 제목이 「This ses…」로 잘렸다', () => {
  const css = fs.readFileSync(new URL('../public/css/04-drawer.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // 고르기 세기 [id, class, 요소] — 이 파일에 쓰인 꼴(#id · .class · 요소 이름)만 센다
  const spec = (sel) => [(sel.match(/#[\w-]+/g) ?? []).length, (sel.match(/\.[\w-]+/g) ?? []).length, (sel.replace(/[#.][\w-]+/g, '').match(/\b[a-z][\w-]*/g) ?? []).length];
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel, d]) => /head-top h2\s*$/.test(sel.trim()) && /max-width/.test(d) && !/@/.test(sel));
  const cap = rules.find(([, sel, d]) => !/req-side/.test(sel) && /max-width: 34%/.test(d)), lift = rules.find(([, sel]) => /req-side/.test(sel));
  assert.ok(cap && lift, '두 규칙');
  assert.match(lift[2], /max-width: none/);
  const [a, b] = [spec(lift[1]), spec(cap[1])];
  assert.ok(a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))), `${lift[1].trim()} 가 ${cap[1].trim()} 보다 세야 한다`);
});
