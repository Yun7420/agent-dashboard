// 터미널 창의 칸(public/js/29-term-split.js): 칸 고르기 · 줄이기 · 되살리기 · 잠긴 세션 · 입력이 다른 칸으로 새지 않기.
// 28 · 29 를 진짜로 불러 작은 가짜 화면 위에서 돌린다 — xterm 과 서버만 흉내
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub, readFront } from './_helpers/vm.mjs';

const plain = (v) => JSON.parse(JSON.stringify(v));
const settle = () => new Promise((r) => setTimeout(r, 5));

// 이 파일이 쓰는 만큼의 요소: 안쪽은 고르는 말마다 하나씩 만들어 기억한다
function makeEl(doc, up = null) {
  const kids = new Map(), cls = new Set(), hear = {};
  const el = {
    up, hear, dataset: {}, attrs: {}, style: {}, children: [], textContent: '', hidden: false, isConnected: true, open: false, clientWidth: 816, clientHeight: 320, html: '',
    set innerHTML(v) { el.html = v; }, get innerHTML() { return el.html; },
    classList: { add: (c) => cls.add(c), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c), toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } },
    addEventListener: (ev, f) => (hear[ev] ??= []).push(f),
    fire(ev, e = {}) { const v = { target: el, defaultPrevented: false, preventDefault() { v.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...e }; for (const f of hear[ev] ?? []) f(v); return v; },
    querySelector(s) { if (!kids.has(s)) kids.set(s, makeEl(doc, el)); return kids.get(s); }, querySelectorAll: () => [],
    contains(o) { for (let v = o; v; v = v.up) if (v === el) return true; return false; },
    closest: () => null, setAttribute(k, v) { el.attrs[k] = v; }, append(...v) { for (const c of v) { c.up = el; el.children.push(c); } },
    replaceChildren() { el.html = ''; if (el.contains(doc.activeElement) && doc.activeElement !== el) doc.activeElement = null; }, remove() { el.up.children.splice(el.up.children.indexOf(el), 1); if (el.contains(doc.activeElement)) doc.activeElement = null; el.up = null; },
    after(v) { v.at = el; }, focus() { doc.activeElement = el; for (let v = el; v; v = v.up) for (const f of v.hear.focusin ?? []) f({ target: el }); }, close() { el.open = false; el.fire('close'); }, click: () => el.fire('click'),
  };
  return el;
}

// sessions: key → 덧붙일 상태. 기억한 값은 split
async function screen({ sessions = { a: {}, b: {}, c: {}, d: {}, e: {} }, split, narrow = false } = {}) {
  const doc = { activeElement: null, hidden: false, addEventListener() {}, fonts: { load: async () => {} }, head: { append: (css, js) => js.onload() } }, wins = {}, els = {}, did = [], sent = [], xs = {};
  doc.createElement = () => makeEl(doc);
  const $ = (q) => (els[q] ??= makeEl(doc));
  doc.querySelector = $;
  doc.documentElement = $('html');
  $('#more-btn').parentElement = $('menu');
  for (const n of [1, 2, 4]) { const b = makeEl(doc); b.dataset.n = String(n); $('#tv-n').append(b); }
  $('#term-view').append($('#tv-panes'));
  class Terminal {
    constructor() { Object.assign(this, { cols: 80, rows: 24, text: '', options: {}, parser: { registerCsiHandler() {}, registerDcsHandler() {}, registerOscHandler() {} } }); this.element = { querySelector: () => ({ getBoundingClientRect: () => ({ width: 640, height: 384 }) }) }; }
    open(body) { this.area = makeEl(doc, body); this.body = body; }
    attachCustomKeyEventHandler(f) { this.key = f; } onData(f) { this.type = f; }
    write(v, done) { this.text += typeof v === 'string' ? v : new TextDecoder().decode(v); done?.(); } reset() { this.text = ''; } resize(cols, rows) { Object.assign(this, { cols, rows }); } focus() { this.area.focus(); } dispose() { this.gone = true; }
  }
  const media = { matches: narrow, addEventListener: (_, f) => { media.change = f; } };
  const { run, ctx } = loadFront(['00-md.js', '01-core.js', '02-kinds.js', '02-lock.js', '02-load.js', '09-attach.js', '27-term-esc.js', '28-term.js'], browserStub({
    window: { addEventListener: (ev, f) => (wins[ev] ??= []).push(f), dispatchEvent: (e) => { for (const f of wins[e.type] ?? []) f(e); } }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o.detail; } },
    document: doc, matchMedia: () => media, Terminal, TextEncoder, atob, getComputedStyle: () => ({ getPropertyValue: () => '#000' }), setTimeout, clearTimeout,
    menuHide() {}, renderInfo() {}, renderLock() {}, focusCard: (k) => did.push(['card', k]), closeRead() {}, select: (k) => did.push(['read', k]),
    askUnlock: (s) => { if (s) did.push(['password', s.key]); }, lockGone: (k) => ctx.lock(k), lockLost: (k) => did.push(['lost', k]), loginNeeded: () => did.push(['login']), connect() {},
    fakeFetch: async (p, { body }) => { const kind = p.split(/[/?]/)[3], key = p.split('key=')[1]; if (kind !== 'size') sent.push([kind, key, ...(kind === 'input' ? [JSON.parse(body).d] : [])]); return { ok: true, status: 200, text: async () => '' }; },
  }));
  ctx.lock = (k) => { Object.assign(run('state').sessions.find((s) => s.key === k), { locked: true, unlockedView: false }); };
  run(`state = { sessions: ${JSON.stringify(Object.entries(sessions).map(([key, o]) => ({ key, title: `T-${key}`, tool: 'claude', status: 'idle', tmux: { target: '%1' }, ...o })))} }; pref.termSplit = ${JSON.stringify(split)}; setHtml = (el, h) => { if (el.html === h) return false; el.html = h; return true; }; openModal = (d, o) => { d.open = true; d.opener = o; }; toast = (m) => { told.push(m); }; var told = []; liveLink = 'n1'; apiFetch = fakeFetch;`);
  run(readFront('29-term-split.js'));
  const v = {
    run, ctx, sent, did, doc, $, xs, media, dlg: $('#term-view'),
    tell: (ev, detail) => { for (const f of wins[ev] ?? []) f({ detail }); },
    open: async (key) => { v.tell('open-session', key); await settle(); },
    count: async (n) => { const b = $('#tv-n').children.find((x) => x.dataset.n === String(n)); $('#tv-n').fire('click', { target: { closest: () => b } }); await settle(); },
    keys: () => plain(run('panes.map((p) => p.key)')), live: () => plain(run('panes.map((p) => p.term?.key ?? null)')), at: () => run('paneAt'),
    pane: (i) => run(`panes[${i}]`), term: (key) => run(`terms.get('${key}')`), saved: () => plain(run('pref.termSplit ?? null')),
    take: async () => { await settle(); return sent.splice(0); },
  };
  return v;
}
const LOCKED = { locked: true, tmux: { locked: true } };

test('칸 줄이기: 누른 칸은 꼭, 나머지는 열린 칸 먼저 · 앞 칸부터', async () => {
  const { run } = await screen();
  const keep = (...a) => plain(run(`paneKeep(${a.map((x) => JSON.stringify(x)).join()})`));
  const all = [true, true, true, true];
  assert.deepEqual([keep(all, 2, 2), keep(all, 2, 1), keep(all, 0, 2), keep([false, true, true, true], 3, 2), keep([true, false, false, true], 1, 2)], [[0, 2], [2], [0, 1], [1, 3], [0, 1]]);
});

test('들어갈 칸: 이미 있으면 그 칸 · 없으면 빈 칸(누른 빈 칸 먼저) · 빈 칸도 없으면 누른 칸', async () => {
  const { run } = await screen();
  const f = (...a) => run(`paneFor(${a.map((x) => JSON.stringify(x)).join()})`);
  assert.deepEqual([f(['a', 'b'], 0, 'b'), f(['a', null, null, 'd'], 0, 'x'), f(['a', null, null, 'd'], 2, 'x'), f(['a', 'b'], 1, 'x')], [1, 1, 2, 1]);
});

test('1칸: 누른 세션만 열고, 다른 카드를 누르면 바꾼다 · ✕ 는 창 닫기 · 세션은 끄지 않고 보기만 끊는다', async () => {
  const v = await screen();
  await v.open('a');
  assert.deepEqual([v.keys(), v.dlg.open, v.saved()], [['a'], true, { n: 1, keys: [] }]);
  await v.open('b');
  assert.deepEqual(await v.take(), [['open', 'a'], ['close', 'a'], ['open', 'b']]);
  v.dlg.close();
  assert.deepEqual([await v.take(), v.keys(), v.run('terms.size')], [[['close', 'b']], [], 0]);
});

test('1 → 2 → 4 → 2 → 1: 남는 칸은 다시 연결하지 않고 빠진 칸만 끊는다', async () => {
  const v = await screen();
  await v.open('a'); await v.take();
  const first = v.term('a');
  await v.count(2);
  assert.deepEqual([v.keys(), await v.take(), v.at()], [['a', null], [], 0]);
  assert.ok(!v.pane(1).body.html.includes('data-open="a"') && v.pane(1).body.html.includes('data-open="b"')); // 열린 세션은 목록에서 뺀다
  await v.open('b'); await v.count(4); await v.open('c'); await v.open('d');
  assert.deepEqual([v.keys(), await v.take()], [['a', 'b', 'c', 'd'], [['open', 'b'], ['open', 'c'], ['open', 'd']]]);
  v.pane(2).el.fire('pointerdown');
  await v.count(2);
  assert.deepEqual([v.keys(), v.at(), await v.take()], [['a', 'c'], 1, [['close', 'b'], ['close', 'd']]]);
  await v.count(1);
  assert.deepEqual([v.keys(), await v.take(), v.saved()], [['c'], [['close', 'a']], { n: 1, keys: [] }]);
  assert.equal(first.x.gone, true);
});

test('칸의 ✕: 칸 수는 그대로, 그 칸만 목록으로 — 다른 칸은 그대로', async () => {
  const v = await screen({ split: { n: 2, keys: ['a', 'b'] } });
  await v.open('a'); await v.take();
  v.pane(1).x.fire('click');
  assert.deepEqual([v.keys(), v.live(), await v.take(), v.saved()], [['a', null], ['a', null], [['close', 'b']], { n: 2, keys: ['a', null] }]);
  assert.match(v.pane(1).body.html, /data-open="b"/);
  assert.equal(v.pane(1).x.hidden, true);
});

test('다시 열기: 기억한 칸 수와 세션 — 누른 세션이 있으면 그 칸, 없으면 빈 칸, 빈 칸도 없으면 마지막에 누른 칸 · 사라진 세션은 빈 칸', async () => {
  const v = await screen({ split: { n: 4, keys: ['a', 'gone', 'c', 'd'] } });
  await v.open('c');
  assert.deepEqual([v.keys(), v.at()], [['a', null, 'c', 'd'], 2]);
  v.dlg.close();
  assert.deepEqual(v.saved(), { n: 4, keys: ['a', null, 'c', 'd'] });
  await v.open('b');
  assert.deepEqual([v.keys(), v.at()], [['a', 'b', 'c', 'd'], 1]);
  v.pane(3).el.fire('pointerdown'); v.dlg.close(); await v.take();
  await v.open('e');
  assert.deepEqual([v.keys(), v.at()], [['a', 'b', 'c', 'e'], 3]);
  assert.ok(!(await v.take()).some(([, k]) => k === 'd')); // 밀려난 세션은 열지도 않는다
  await v.open('a'); // 창이 열린 채 알림을 눌러도 같은 규칙
  assert.deepEqual([v.at(), await v.take()], [0, []]);
});

test('빈 칸 목록: tmux 로 띄운 살아 있는 세션만, 잠긴 것은 자물쇠와 함께', async () => {
  const v = await screen({ sessions: { a: {}, out: { tmux: null }, done: { status: 'ended' }, lock: LOCKED } });
  await v.open('a'); await v.count(2);
  const html = v.pane(1).body.html;
  assert.deepEqual([...html.matchAll(/data-open="(\w+)"/g)].map((m) => m[1]), ['lock']);
  assert.match(html, /lock-ic/);
});

test('잠긴 세션: 목록에서 고르면 비밀번호부터(칸은 그대로) · 기억한 것은 묻지 않고 단추로', async () => {
  const v = await screen({ sessions: { a: {}, lock: LOCKED }, split: { n: 2, keys: ['a', 'lock'] } });
  await v.open('a');
  assert.deepEqual([v.keys(), v.live(), v.did, await v.take()], [['a', 'lock'], ['a', null], [], [['open', 'a']]]);
  assert.match(v.pane(1).body.html, /<button type="button" data-open="lock">.*잠긴 세션<\/button>/);
  const hit = v.pane(1).body;
  hit.fire('click', { target: { closest: () => ({ dataset: { open: 'lock' } }) } });
  assert.deepEqual([v.did.splice(0), await v.take()], [[['password', 'lock']], []]);
  Object.assign(v.run('state').sessions[1], { unlockedView: true });
  await v.open('lock'); // 풀리면 같은 길로 다시 온다
  assert.deepEqual([v.live(), v.at(), await v.take()], [['a', 'lock'], 1, [['open', 'lock']]]);
});

test('열어 둔 중에 잠기면 그 칸만 글자까지 지운다 — 여기서 잠가도, 서버가 닫아도', async () => {
  for (const how of ['here', 'server']) {
    const v = await screen({ split: { n: 2, keys: ['a', 'b'] } });
    await v.open('a'); await v.take();
    const a = v.term('a'), b = v.term('b');
    v.tell('live-term', { key: 'b', t: 'snap', cols: 80, rows: 24, d: 'c2VjcmV0' });
    await settle();
    assert.equal(b.x.text, 'secret');
    if (how === 'here') { v.ctx.lock('b'); v.tell('session-shut', 'b'); } else v.tell('live-term', { key: 'b', t: 'end', why: 'locked' });
    await settle();
    assert.deepEqual([b.x.gone, v.live(), v.keys(), v.dlg.open, v.did], [true, ['a', null], ['a', 'b'], true, []], how);
    if (how === 'server') assert.deepEqual(await v.take(), []); // 이미 닫힌 것을 또 닫지 않는다
    assert.ok(a === v.term('a') && !a.x.gone && !v.pane(1).body.html.includes('secret'));
    assert.match(v.pane(1).body.html, /잠긴 세션/);
  }
});

test('1칸에서 잠기면 전처럼 창을 닫는다 · 로그인이 끝나면 칸이 몇이든 모두 지우고 닫는다', async () => {
  const v = await screen();
  await v.open('a');
  v.tell('live-term', { key: 'a', t: 'end', why: 'locked' }); await settle();
  assert.deepEqual([v.dlg.open, v.keys(), v.did.filter(([k]) => k === 'lost')], [false, [], [['lost', 'a']]]);
  const w = await screen({ split: { n: 4, keys: ['a', 'b', 'c', 'd'] } });
  await w.open('a');
  const xs = ['a', 'b', 'c', 'd'].map((k) => w.term(k).x);
  w.run('loginShown = true'); w.tell('live-lost');
  assert.deepEqual([w.dlg.open, w.keys(), xs.map((x) => x.gone)], [false, [], [true, true, true, true]]);
});

test('끝난 세션의 칸은 목록으로 돌아가고 다른 칸은 그대로', async () => {
  const v = await screen({ split: { n: 2, keys: ['a', 'b'] } });
  await v.open('a'); await v.take();
  v.run('state').sessions[1].status = 'ended';
  v.tell('live-term', { key: 'b', t: 'end', why: 'gone' }); await settle();
  assert.deepEqual([v.keys(), v.live(), v.run('told.length')], [['a', null], ['a', null], 1]);
  assert.doesNotMatch(v.pane(1).body.html, /data-open="b"/);
});

test('섞이지 않는다: 친 키 · 붙여넣기 · 화면 글 · Esc 두 번 · 안내 글은 그 칸의 세션에만', async () => {
  const v = await screen({ sessions: { a: { status: 'working' }, b: { status: 'working' } }, split: { n: 2, keys: ['a', 'b'] } });
  await v.open('a'); await v.take();
  const a = v.term('a'), b = v.term('b');
  a.x.type('x'); b.x.type('y');
  assert.deepEqual(await v.take(), [['input', 'a', 'x'], ['input', 'b', 'y']]);
  v.$('#tv-panes').fire('paste', { target: b.x.area, clipboardData: { getData: () => '글', files: [] } });
  assert.deepEqual(await v.take(), [['input', 'b', '글']]);
  const out = v.$('#tv-panes').fire('paste', { target: v.$('#tv-n'), clipboardData: { getData: () => '글', files: [] } });
  assert.deepEqual([await v.take(), out.defaultPrevented], [[], false]);
  v.tell('live-term', { key: 'a', t: 'out', d: 'QQ==' }); await settle();
  assert.deepEqual([a.x.text, b.x.text], ['A', '']);
  a.x.type('\x1b'); b.x.type('\x1b'); // 한 칸의 첫 Esc 가 다른 칸의 두 번째가 되지 않는다
  assert.deepEqual([await v.take(), a.note.textContent === '', b.note.textContent === ''], [[], false, false]);
  a.x.type('\x1b');
  assert.deepEqual([await v.take(), a.note.textContent === '', b.note.textContent === ''], [[['input', 'a', '\x1b']], true, false]);
  v.dlg.close(); // 시계 정리
});

test('치던 칸이 사라지면 키보드는 다른 터미널로 옮겨 가지 않는다 — 끝남 · 잠김 · ✕', async () => {
  for (const how of ['gone', 'locked', 'x']) {
    const v = await screen({ split: { n: 2, keys: ['a', 'b'] } });
    await v.open('b');
    assert.equal(v.doc.activeElement, v.term('b').x.area);
    if (how === 'x') v.pane(1).x.fire('click'); else v.tell('live-term', { key: 'b', t: 'end', why: how });
    await settle();
    assert.equal(v.doc.activeElement, v.pane(1).el, how);
  }
});

test('⋯ 메뉴는 하나: 누른 칸의 머리로 옮겨 그 세션을 가리키고, 빈 칸이나 창을 닫으면 읽기 창 자리로', async () => {
  const v = await screen({ split: { n: 4, keys: ['a', 'b'] } }), menu = v.$('menu');
  const now = () => [v.run('termKey'), menu.at];
  await v.open('a');
  assert.deepEqual(now(), ['a', v.pane(0).note]);
  v.pane(1).more.fire('click');
  assert.deepEqual(now(), ['b', v.pane(1).note]);
  v.pane(2).el.fire('pointerdown');
  assert.deepEqual(now(), [null, v.$('#rv-note')]);
  v.pane(1).el.fire('pointerdown'); v.dlg.close();
  assert.deepEqual(now(), [null, v.$('#rv-note')]);
});

test('좁은 화면은 1칸만 — 기억한 칸은 그대로 두었다가 넓어지면 되살린다', async () => {
  const split = { n: 2, keys: ['a', 'b'] }, v = await screen({ split, narrow: true });
  await v.open('c');
  assert.deepEqual([v.keys(), v.saved()], [['c'], split]);
  v.media.matches = false; v.media.change(); await settle();
  assert.deepEqual(v.keys().length, 2);
  assert.ok(v.keys().includes('c'));
  const w = await screen({ split });
  await w.open('b');
  w.media.matches = true; w.media.change(); await settle();
  assert.deepEqual([w.keys(), w.saved()], [['b'], split]);
});

test('Esc 로 창이 닫히지 않는다(2 · 4칸) · tmux 밖 세션을 열면 터미널 창을 닫고 읽기 창', async () => {
  const v = await screen({ sessions: { a: {}, out: { tmux: null } }, split: { n: 2, keys: ['a', null] } });
  await v.open('a');
  assert.equal(v.dlg.fire('cancel').defaultPrevented, true);
  await v.open('out');
  assert.deepEqual([v.dlg.open, v.did.at(-1)], [false, ['read', 'out']]);
});

test('칸 크기가 바뀌면: 남의 크기를 따르는 세션은 글자를 다시 맞추고, 내 크기인 세션은 새 화면이 올 때까지 그대로', async () => {
  const v = await screen();
  await v.open('a');
  const me = v.term('a'), snap = (cols, rows) => { v.tell('live-term', { key: 'a', t: 'snap', cols, rows, d: '' }); return settle(); };
  const box = async (w, h) => { me.body.clientWidth = w + 16; me.body.clientHeight = h; await v.run('termFit(terms.get("a"))'); return me.x.options.fontSize; };
  await box(1600, 800); await snap(100, 40); // 다른 터미널의 크기
  const big = me.x.options.fontSize;
  assert.ok(await box(700, 500) < big);
  assert.equal(await box(1600, 800), big);
  await snap(me.asked.cols, me.asked.rows); // 내가 청한 크기
  assert.equal(await box(700, 500), big);
});
