// 터미널 창의 칸(public/js/29-term-split.js): 세션 더하기 · 닫을 때 당기기 · 되살리기 · 잠긴 세션 · 입력이 다른 칸으로 새지 않기.
// 14 · 28 · 29 · 30 을 진짜로 불러 작은 가짜 화면 위에서 돌린다 — xterm 과 서버만 흉내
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
    closest: () => null, setPointerCapture() {}, get offsetWidth() { const box = el.up, i = box?.children.indexOf(el); return box?.dataset.n ? colsOf(doc, box)[{ 3: [0, 1, 1], 4: [0, 1, 1, 0] }[box.dataset.n]?.[i] ?? [0, 1, 2, 2, 1][i]] : 0; }, setAttribute(k, v) { el.attrs[k] = v; }, append(...v) { for (const c of v) el.insertBefore(c, null); },
    insertBefore(c, at) { if (c.up) c.up.children.splice(c.up.children.indexOf(c), 1); c.up = el; c.isConnected = true; el.children.splice(at ? el.children.indexOf(at) : el.children.length, 0, c); },
    getBoundingClientRect: () => { const i = el.up?.children.indexOf(el) ?? 0, n = el.up?.dataset.n ?? 1, [dx, dy] = (el.style.transform?.match(/-?\d+/g) ?? [0, 0]).map(Number), width = n > 1 ? 50 : 100, height = Number(n) === 4 || (n > 2 && i) ? 50 : 100, left = (Number(n) === 5 ? [0, 50, 100, 100, 50][i] : i === 1 || i === 2 ? 50 : 0) + dx, top = (i > (Number(n) === 5 ? 2 : 1) ? 50 : 0) + dy; return { left, top, width, height, right: left + width, bottom: top + height }; },
    animate(frames) { const a = { from: frames[0].transform, to: frames[1].transform, cancel() { a.no(); }, finish() { a.end(); } }; a.finished = new Promise((ok, no) => { a.end = ok; a.no = no; }); a.finished.catch(() => {}); el.moves = [...(el.moves ?? []), a]; if (doc.quick) a.end(); return a; },
    replaceChildren() { el.html = ''; if (el.contains(doc.activeElement) && doc.activeElement !== el) doc.activeElement = null; }, remove() { el.up?.children.splice(el.up.children.indexOf(el), 1); el.isConnected = false; if (el.contains(doc.activeElement)) doc.activeElement = null; el.up = null; },
    after(v) { v.at = el; }, prepend(...v) { for (const c of v) { c.parentElement = el; el.insertBefore(c, el.children[0] ?? null); } }, cloneNode() { const c = makeEl(doc); c.html = el.html; c.copy = true; return c; }, before(...v) { for (const c of v) c.parentElement = doc.body; }, getAnimations: () => el.slides ?? [], focus() { doc.activeElement = el; for (let v = el; v; v = v.up) for (const f of v.hear.focusin ?? []) f({ target: el }); }, close() { el.open = false; el.fire('close'); }, click: () => el.fire('click'),
  };
  return el;
}

// 격자를 브라우저처럼 푼다: minmax(min(최소px, 똑같이 나눈 폭), 비율fr) — 최소에 걸린 열을 뺀 나머지를 비율대로. 전체 폭은 doc.wide, 틈은 12
function colsOf(doc, box) {
  const fr = [...(box.style.gridTemplateColumns ?? '').matchAll(/, ([\d.]+)fr\)/g)].map((m) => Number(m[1])), room = doc.wide - 12 * (fr.length - 1);
  const min = Math.min(Number(box.style.gridTemplateColumns?.match(/min\((\d+)px/)?.[1]), room / fr.length), stuck = new Set();
  for (;;) {
    const free = fr.reduce((a, w, i) => a + (stuck.has(i) ? 0 : w), 0), left = room - stuck.size * min, low = fr.findIndex((w, i) => !stuck.has(i) && (left * w) / free < min - 1e-6);
    if (low < 0) return fr.map((w, i) => (stuck.has(i) ? min : (left * w) / free));
    stuck.add(low);
  }
}

// sessions: key → 덧붙일 상태. 기억한 값은 split
async function screen({ sessions = { a: {}, b: {}, c: {}, d: {}, e: {}, f: {} }, split, page, narrow = false } = {}) {
  const doc = { quick: true, wide: 1836, activeElement: null, hidden: false, heard: {}, addEventListener(ev, f) { (this.heard[ev] ??= []).push(f); }, fire(ev) { for (const f of this.heard[ev] ?? []) f({}); }, fonts: { load: async () => {} }, head: { append: (css, js) => js.onload() } }, wins = {}, els = {}, did = [], sent = [], xs = {};
  doc.createElement = () => Object.assign(makeEl(doc), { isConnected: false });
  const $ = (q) => (els[q] ??= makeEl(doc));
  doc.querySelector = $;
  doc.documentElement = $('html');
  $('#more-btn').parentElement = $('menu');
  $('#term-view').append($('#tv-panes')); $('#tv-panes').append($('#tv-add'));
  class Terminal {
    constructor() { Object.assign(this, { cols: 80, rows: 24, text: '', options: {}, parser: { registerCsiHandler() {}, registerDcsHandler() {}, registerOscHandler() {} } }); this.element = { querySelector: () => ({ getBoundingClientRect: () => ({ width: 640, height: 384 }) }) }; }
    open(body) { this.area = makeEl(doc, body); this.body = body; }
    attachCustomKeyEventHandler(f) { this.key = f; } onData(f) { this.type = f; }
    write(v, done) { this.text += typeof v === 'string' ? v : new TextDecoder().decode(v); done?.(); } reset() { this.text = ''; } resize(cols, rows) { Object.assign(this, { cols, rows }); } focus() { this.area.focus(); } dispose() { this.gone = true; }
  }
  const calm = { matches: false }, turns = [], media = { matches: narrow, addEventListener: (_, f) => turns.push(f), change: () => { for (const f of turns) f(); } };
  const { run, ctx } = loadFront(['00-md.js', '01-core.js', '02-kinds.js', '02-lock.js', '02-load.js', '09-attach.js', '27-term-esc.js', '28-term.js'], browserStub({
    window: { addEventListener: (ev, f) => (wins[ev] ??= []).push(f), dispatchEvent: (e) => { for (const f of wins[e.type] ?? []) f(e); } }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    document: doc, matchMedia: () => media, reduceMotion: calm, Terminal, TextEncoder, atob, getComputedStyle: () => ({ getPropertyValue: () => '#000', gridTemplateColumns: colsOf(doc, $('#tv-panes')).map((w) => `${w}px`).join(' ') }), setTimeout, clearTimeout,
    tipHide: () => { ctx.tips += 1; }, menuHide() {}, olderWant: false, view: {}, render() {}, renderList() { ctx.lists += 1; }, renderInfo() {}, renderLock() {}, focusCard: (k) => did.push(['card', k]), closeRead() {}, select: (k) => did.push(['read', k]),
    askUnlock: (s) => { if (s) did.push(['password', s.key]); }, lockGone: (k) => ctx.lock(k), lockLost: (k) => did.push(['lost', k]), loginNeeded: () => did.push(['login']), connect() {},
    fakeFetch: async (p, { body }) => { const kind = p.split(/[/?]/)[3], key = p.split('key=')[1]; if (kind === 'size') ctx.fits += 1; else sent.push([kind, key, ...(kind === 'input' ? [JSON.parse(body).d] : [])]); return { ok: true, status: 200, text: async () => '' }; },
  }));
  ctx.fits = 0; ctx.tips = 0; ctx.lists = 0;
  ctx.lock = (k) => { Object.assign(run('state').sessions.find((s) => s.key === k), { locked: true, unlockedView: false }); };
  run(`state = { sessions: ${JSON.stringify(Object.entries(sessions).map(([key, o]) => ({ key, title: `T-${key}`, tool: 'claude', status: 'idle', tmux: { target: '%1' }, ...o })))} }; pref.termSplit = ${JSON.stringify(split)}; pref.termPage = ${page}; setHtml = (el, h) => { if (el.html === h) return false; el.html = h; return true; }; openModal = (d, o) => { d.open = true; d.opener = o; modalOpener.set(d, o); }; toast = (m) => { told.push(m); }; var told = []; liveLink = 'n1'; apiFetch = fakeFetch;`);
  doc.body = $('body'); $('#aside').parentElement = $('#aside-fold').parentElement = doc.body;
  run(readFront('14-collapse.js')); run(readFront('29-term-split.js')); run(readFront('30-term-drag.js')); ctx.asked = []; run('var openSpawn = (o) => { asked.push(o); }; var spawnNow = (body, made) => { asked.push({ body, made }); }'); run(readFront('31-term-shell.js')); run(readFront('32-term-pages.js')); run(readFront('33-term-width.js'));
  const v = {
    run, ctx, sent, did, doc, $, xs, media, calm, dlg: $('#term-view'),
    tell2: (ev, e) => { let on = true; for (const f of wins[ev] ?? []) if (on) f({ ...e, stopImmediatePropagation() { on = false; e.stopImmediatePropagation?.(); } }); },
    tell: (ev, detail) => { for (const f of wins[ev] ?? []) f({ detail }); },
    open: async (key) => { v.tell('open-session', key); await settle(); },
    plus: () => { $('#tv-add').focus(); $('#tv-add').fire('click', { currentTarget: $('#tv-add') }); },
    add: async (key) => { v.plus(); await v.pick(key); },
    n: () => $('#tv-panes').dataset.n,
    list: () => [...$('#pick-list').html.matchAll(/data-open="(\w+)"/g)].map((m) => m[1]),
    pick: async (key) => { $('#pick-list').fire('click', { target: { closest: () => ({ dataset: { open: key } }) } }); await settle(); run("modalClosed($('#pick-dlg'))"); }, // 진짜 브라우저의 닫힘 소식은 새 터미널이 켜진 뒤에 온다
    keys: () => plain(run('panes.map((p) => p.key)')), live: () => plain(run('panes.map((p) => p.term?.key ?? null)')), at: () => run('paneAt'),
    pane: (i) => run(`panes[${i}]`), term: (key) => run(`terms.get('${key}')`), saved: () => plain(run('pref.termSplit ?? null')),
    more: (i) => { v.pane(i).el.fire('pointerdown'); $('#more-btn').fire('click'); }, shut: (i) => { v.more(i); $('#more-menu').fire('click'); $('#close-one').fire('click'); }, // ⋯ → 「이 창 닫기」
    take: async () => { await settle(); return sent.splice(0); },
  };
  return v;
}
const LOCKED = { locked: true, tmux: { locked: true } };

test('들어갈 자리: 이미 있으면 그대로 · ＋ 로 고르면 맨 뒤 · 그 밖엔(카드 · 알림) 3칸이어도 누른 칸을 바꾼다', async () => {
  const { run } = await screen();
  const f = (...a) => plain(run(`paneWith(${a.map((x) => JSON.stringify(x)).join()})`)).join('');
  assert.deepEqual([f([], 2, 'x'), f(['a'], 0, 'x'), f(['a'], 0, 'x', true), f(['a', 'b'], 1, 'a', true), f(['a', 'b'], 1, 'x'), f(['a', 'b'], 3, 'x'), f(['a', 'b', 'c'], 0, 'x'), f(['a', 'b', 'c', 'd'], 2, 'x', true), f(['a', 'b', 'c', 'd', 'e'], 2, 'x', true)], ['x', 'x', 'ax', 'ab', 'ax', 'ax', 'xbc', 'abcdx', 'abcdex']);
});

test('하나: 누른 세션만 열고, 알림으로 다른 세션을 열면 바꾼다 · 창을 닫아도 세션은 끄지 않고 보기만 끊는다', async () => {
  const v = await screen();
  await v.open('a');
  assert.deepEqual([v.keys(), v.dlg.open, v.saved()], [['a'], true, []]);
  await v.open('b');
  const cut = await v.take();
  assert.deepEqual([v.keys(), cut.filter(([k]) => k === 'open'), cut.filter(([k]) => k === 'close')], [['b'], [['open', 'a'], ['open', 'b']], [['close', 'a']]]);
  v.dlg.close();
  assert.deepEqual([await v.take(), v.keys(), v.run('terms.size')], [[['close', 'b']], [], 0]);
});

test('＋ 로 하나씩 1 → 5: 고른 뒤에 나뉘고, 있던 칸은 다시 연결하지 않는다 · ＋ 는 늘 맨 뒤', async () => {
  const v = await screen();
  await v.open('a'); await v.take();
  for (const [i, key] of ['b', 'c', 'd', 'e'].entries()) {
    v.plus();
    assert.deepEqual([v.$('#pick-dlg').open, v.n()], [true, i + 1]);
    await v.pick(key);
    assert.deepEqual([v.$('#pick-dlg').open, v.n(), v.at(), await v.take(), v.doc.activeElement === v.term(key).x.area], [false, i + 2, i + 1, [['open', key]], true]);
  }
  assert.deepEqual([v.keys(), v.saved()], [['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e']]);
  assert.equal(v.$('#tv-panes').children.filter((e) => e.className !== 'tv-gap').at(-1), v.$('#tv-add'));
});

test('칸 머리에는 상태를 두지 않는다(왼쪽 목록에 늘 보인다) · 고르는 창에는 있다', async () => {
  const v = await screen();
  await v.open('a'); v.plus();
  const head = v.pane(0).el.html.split('modal-b')[0];
  assert.match(head, /<h3>.*win-load.*pane-note.*pane-more/);
  assert.doesNotMatch(head, /dot-s|-st"/);
  assert.match(v.$('#pick-list').html, /class="pick-st"><span class="dot-s idle">/);
});

test('「이 창 닫기」로 4 → 3 → 2 → 1 → 닫힘: 차례를 지킨 채 당기고, 남는 칸은 다시 연결하지 않는다', async () => {
  const v = await screen({ split: ['a', 'b', 'c', 'd'] });
  await v.open('a'); await v.take();
  const c = v.term('c');
  for (const [key, left] of [['b', ['a', 'c', 'd']], ['a', ['c', 'd']], ['d', ['c']]]) {
    v.shut(v.keys().indexOf(key));
    assert.deepEqual([v.keys(), v.live(), v.n(), await v.take(), v.saved()], [left, left, left.length, [['close', key]], left.length > 1 ? left : []]);
    assert.deepEqual(v.$('#tv-panes').children.filter((e) => e.className !== 'tv-gap'), [...left.map((_, i) => v.pane(i).el), v.$('#tv-add')]);
  }
  assert.equal(v.term('c'), c);
  v.shut(0);
  assert.deepEqual([v.dlg.open, v.keys(), await v.take()], [false, [], [['close', 'c']]]);
  v.dlg.opener.focus();
  assert.deepEqual(v.did, [['card', 'c']]);
});

test('다른 칸이 빠져도 누른 칸은 그대로 누른 칸이다', async () => {
  const v = await screen({ split: ['a', 'b', 'c'] });
  await v.open('c'); v.pane(1).el.fire('pointerdown');
  v.tell('live-term', { key: 'c', t: 'end', why: 'gone' }); await settle();
  assert.deepEqual([v.keys(), v.at()], [['a', 'b'], 1]);
  v.pane(1).el.fire('pointerdown'); v.tell('live-term', { key: 'a', t: 'end', why: 'gone' }); await settle();
  assert.deepEqual([v.keys(), v.at(), v.run('termKey')], [['b'], 0, 'b']);
});

test('다시 열기: 기억한 세션과 같이 — 누른 세션이 거기 없으면 마지막에 누른 칸을 바꾸고 · 사라진 세션은 뺀다 · 열어 둔 채 알림을 눌러도 같다', async () => {
  const v = await screen({ split: ['a', 'gone', 'c'] });
  await v.open('c');
  assert.deepEqual([v.keys(), v.at(), v.saved()], [['a', 'c'], 1, ['a', 'c']]);
  v.dlg.close(); await v.take();
  await v.open('b');
  assert.deepEqual([v.keys(), v.at()], [['a', 'b'], 1]);
  assert.ok(!(await v.take()).some(([, k]) => k === 'c')); // 밀려난 세션은 열지도 않는다
  await v.open('a');
  assert.deepEqual([v.at(), await v.take()], [0, []]);
  await v.add('d'); await v.open('e'); // 3칸이어도 늘지 않는다
  assert.deepEqual(v.keys(), ['a', 'b', 'e']);
});

test('고르는 창: 살아 있는 tmux 세션만(연 것은 빼고, 잠긴 것은 자물쇠) · 그만두면 그대로이고 초점은 ＋ · 더할 것이 없으면 한 줄', async () => {
  const v = await screen({ sessions: { a: {}, out: { tmux: null }, done: { status: 'ended' }, b: {}, lock: LOCKED } });
  await v.open('a'); await v.take();
  const dlg = v.$('#pick-dlg'); v.plus();
  assert.deepEqual([dlg.open, v.list(), dlg.opener === v.$('#tv-add')], [true, ['b', 'lock'], true]);
  assert.match(v.$('#pick-list').html, /lock-ic/);
  dlg.close();
  assert.deepEqual([v.keys(), await v.take()], [['a'], []]);
  v.plus(); v.dlg.close();
  assert.equal(dlg.open, false); // 터미널 창이 닫히면 같이
  const w = await screen({ sessions: { a: {} } });
  await w.open('a'); w.plus();
  assert.match(w.$('#pick-list').html, /더 고를 수 있는 tmux 세션이 없어요/);
});

test('잠긴 세션 더하기: 비밀번호부터 — 그만두면 칸이 그대로고 더하기도 잊는다, 풀리면 그때 나뉜다', async () => {
  const v = await screen({ sessions: { a: {}, lock: LOCKED } });
  await v.open('a'); await v.take();
  await v.add('lock');
  assert.deepEqual([v.did.splice(0), v.keys(), v.n(), v.dlg.open, await v.take(), v.doc.activeElement === v.$('#tv-add')], [[['password', 'lock']], ['a'], 1, true, [], true]);
  v.$('#unlock-dlg').close();
  assert.equal(v.run('paneNew'), null);
  await v.add('lock');
  Object.assign(v.run('state').sessions[1], { unlockedView: true });
  v.tell('open-session', 'lock'); v.$('#unlock-dlg').close(); await settle(); // 풀리면 같은 길로 다시 온다(23-lock.js)
  assert.deepEqual([v.live(), v.at(), await v.take()], [['a', 'lock'], 1, [['open', 'lock']]]);
});

test('기억한 잠긴 세션: 묻지 않고 단추로 자리를 지킨다 · 누르면 비밀번호, 풀리면 그 칸에', async () => {
  const v = await screen({ sessions: { a: {}, lock: LOCKED }, split: ['a', 'lock'] });
  await v.open('a');
  assert.deepEqual([v.keys(), v.live(), v.did, await v.take()], [['a', 'lock'], ['a', null], [], [['open', 'a']]]);
  assert.match(v.pane(1).body.html, /<button type="button" data-open="lock">.*잠긴 세션<\/button>/);
  v.pane(1).body.fire('click', { target: { closest: () => ({ dataset: { open: 'lock' } }) } });
  assert.deepEqual([v.did.splice(0), await v.take()], [[['password', 'lock']], []]);
  Object.assign(v.run('state').sessions[1], { unlockedView: true });
  await v.open('lock');
  assert.deepEqual([v.live(), v.at(), await v.take()], [['a', 'lock'], 1, [['open', 'lock']]]);
});

test('열어 둔 중에 잠기면 그 칸만 글자까지 지운다 — 여기서 잠가도, 서버가 닫아도', async () => {
  for (const how of ['here', 'server']) {
    const v = await screen({ split: ['a', 'b'] });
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
  const w = await screen({ split: ['a', 'b', 'c', 'd'] });
  await w.open('a');
  const xs = ['a', 'b', 'c', 'd'].map((k) => w.term(k).x);
  w.run('loginShown = true'); w.tell('live-lost');
  assert.deepEqual([w.dlg.open, w.keys(), xs.map((x) => x.gone)], [false, [], [true, true, true, true]]);
});

test('끝난 세션의 칸은 빠지고 다른 칸은 그대로 · 마지막이면 모두 닫는다 · 잠긴 채 끝나도', async () => {
  const v = await screen({ split: ['a', 'b'] });
  await v.open('a'); await v.take();
  v.tell('live-term', { key: 'b', t: 'end', why: 'gone' }); await settle();
  assert.deepEqual([v.keys(), v.live(), v.run('told.length'), await v.take()], [['a'], ['a'], 1, []]);
  v.tell('live-term', { key: 'a', t: 'end', why: 'gone' }); await settle();
  assert.deepEqual([v.dlg.open, v.keys()], [false, []]);
  const w = await screen({ sessions: { a: {}, lock: LOCKED }, split: ['a', 'lock'] });
  await w.open('a'); w.shut(0);
  assert.deepEqual([w.dlg.open, w.keys()], [true, ['lock']]); // 잠긴 칸도 열린 세션이다
  w.run('state').sessions[1].status = 'ended'; w.tell('live-state');
  assert.equal(w.dlg.open, false);
});

test('섞이지 않는다: 친 키 · 붙여넣기 · 화면 글 · Esc 두 번 · 안내 글은 그 칸의 세션에만', async () => {
  const v = await screen({ sessions: { a: { status: 'working' }, b: { status: 'working' } }, split: ['a', 'b'] });
  await v.open('a'); await v.take();
  const a = v.term('a'), b = v.term('b');
  a.x.type('x'); b.x.type('y');
  assert.deepEqual(await v.take(), [['input', 'a', 'x'], ['input', 'b', 'y']]);
  v.$('#tv-panes').fire('paste', { target: b.x.area, clipboardData: { getData: () => '글', files: [] } });
  assert.deepEqual(await v.take(), [['input', 'b', '글']]);
  const out = v.$('#tv-panes').fire('paste', { target: v.pane(0).title, clipboardData: { getData: () => '글', files: [] } });
  assert.deepEqual([await v.take(), out.defaultPrevented], [[], false]);
  v.tell('live-term', { key: 'a', t: 'out', d: 'QQ==' }); await settle();
  assert.deepEqual([a.x.text, b.x.text], ['A', '']);
  a.x.type('\x1b'); b.x.type('\x1b'); // 한 칸의 첫 Esc 가 다른 칸의 두 번째가 되지 않는다
  assert.deepEqual([await v.take(), a.note.textContent === '', b.note.textContent === ''], [[], false, false]);
  a.x.type('\x1b');
  assert.deepEqual([await v.take(), a.note.textContent === '', b.note.textContent === ''], [[['input', 'a', '\x1b']], true, false]);
  v.dlg.close(); // 시계 정리
});

test('치던 칸이 사라지면 키보드는 다른 터미널로 옮겨 가지 않는다 — 끝남 · 잠김 · 닫기', async () => {
  for (const how of ['gone', 'locked', 'x']) {
    const v = await screen({ split: ['a', 'b'] });
    await v.open('b');
    assert.equal(v.doc.activeElement, v.term('b').x.area);
    if (how === 'x') v.shut(1); else v.tell('live-term', { key: 'b', t: 'end', why: how });
    await settle();
    assert.equal(v.doc.activeElement, v.pane(how === 'locked' ? 1 : 0).el, how);
  }
});

test('⋯ 메뉴는 하나: 누른 칸의 머리로 옮겨 그 세션을 가리키고, 창을 닫으면 읽기 창 자리로 · 「모두 닫기」는 2칸부터', async () => {
  const v = await screen({ split: ['a', 'b'] }), menu = v.$('menu'), all = v.$('#close-all');
  const now = () => [v.run('termKey'), menu.at];
  await v.open('a');
  assert.deepEqual(now(), ['a', v.pane(0).note]);
  v.pane(1).more.fire('click');
  assert.deepEqual([...now(), all.hidden], ['b', v.pane(1).note, false]);
  v.shut(1); v.$('#more-btn').click();
  assert.deepEqual([...now(), all.hidden], ['a', v.pane(0).note, true]);
  await v.add('b'); await v.take();
  all.click();
  assert.deepEqual([...now(), v.dlg.open, v.saved(), await v.take()], [null, v.$('#rv-note'), false, ['a', 'b'], [['close', 'a'], ['close', 'b']]]);
});

test('잠긴 칸의 ⋯ 는 닫기만: 가리키는 세션이 없고(정보 · 이름 · 잠금 · 종료가 닿지 않는다), 길게 보기 · 세션 정보도 숨긴다', async () => {
  const v = await screen({ sessions: { a: {}, b: LOCKED, c: {} }, split: ['a', 'b', 'c'] }), hid = () => ['#d-info-btn', '#make-tall', '#close-one', '#close-all'].map((q) => v.$(q).hidden);
  await v.open('a');
  v.more(2);
  assert.deepEqual([v.run('menuSel().key'), hid()], ['c', [false, false, false, false]]);
  v.more(1);
  assert.deepEqual([v.$('menu').at, v.run('menuSel()'), hid()], [v.pane(1).note, null, [true, true, false, false]]);
  await v.take(); v.shut(1);
  assert.deepEqual([v.keys(), v.live(), await v.take()], [['a', 'c'], ['a', 'c'], []]);
  v.more(1); v.ctx.lock('c'); v.tell('session-shut', 'c'); // 메뉴가 와 있던 칸이 잠겼다
  assert.deepEqual([v.run('menuSel()'), v.$('menu').at], [null, v.pane(1).note]);
  v.shut(0); v.shut(0); // 잠긴 칸 하나만 남아도 닫힌다
  assert.deepEqual([v.keys(), v.dlg.open], [[], false]);
});

test('읽기 창의 ⋯ 에는 창 닫기 · 길게 보기가 없다(터미널 창 위에 떠도)', async () => {
  const v = await screen({ sessions: { a: {}, b: {}, c: {}, out: { tmux: null } }, split: ['a', 'b', 'c'] });
  await v.open('b'); await v.open('out');
  v.$('#read-view').open = true; v.run('paneOn(panes[1])'); v.$('#more-btn').fire('click');
  assert.deepEqual(['#close-one', '#close-all', '#make-tall'].map((q) => v.$(q).hidden), [true, true, true]);
});

test('가리키는 세션이 없으면 세션 정보 · 이름 칸을 비운다 — 잠기기 전 글이 화면에 남지 않게', () => {
  const src = readFront('06-history.js'), at = src.indexOf('function renderInfo()'), els = {};
  const { run } = loadFront(['01-core.js', '02-lock.js'], browserStub({ document: { ...browserStub().document, querySelector: (q) => (els[q] ??= { value: 'secret', html: 'secret', dataset: { dirty: '1' }, addEventListener() {} }) } }));
  run(`setHtml = (el, h) => { el.html = h; }; state = { sessions: [] }; ${src.slice(at, src.indexOf('\n}\n', at) + 3)}; renderInfo();`);
  assert.deepEqual([els['#d-meta-info'].html, els['#d-name'].value, els['#d-name'].dataset], ['', '', {}]);
});

test('좁은 화면은 1칸만 — 기억은 그대로 두었다가 넓어지면 되살린다', async () => {
  const split = ['a', 'b'], v = await screen({ split, narrow: true });
  await v.open('c');
  assert.deepEqual([v.keys(), v.saved()], [['c'], split]);
  v.media.matches = false; v.media.change(); await settle();
  assert.deepEqual(v.keys(), ['c', 'b']);
  const w = await screen({ split });
  await w.open('b');
  w.media.matches = true; w.media.change(); await settle();
  assert.deepEqual([w.keys(), w.saved()], [['b'], split]);
});

test('Esc 로 창이 닫히지 않는다(2칸부터) · tmux 밖 세션은 읽기 창이 위에 뜨고 칸은 그대로 — ⋯ 메뉴는 읽기 창에 두었다가 닫으면 누른 칸으로', async () => {
  const v = await screen({ sessions: { a: {}, b: {}, out: { tmux: null } }, split: ['a', 'b'] });
  await v.open('a');
  assert.equal(v.dlg.fire('cancel').defaultPrevented, true);
  const menu = v.$('#more-btn').parentElement;
  await v.take(); await v.open('out');
  assert.deepEqual([v.dlg.open, v.keys(), v.did.at(-1), await v.take()], [true, ['a', 'b'], ['read', 'out'], []]);
  v.$('#read-view').open = true; v.tell('live-state');
  v.run('paneOn(panes[0])'); // 읽는 동안 온 소식이 메뉴를 가져가지 않는다
  assert.equal(menu.at, v.$('#rv-note'));
  v.$('#read-view').open = false; v.run("modalClosed($('#read-view'))");
  assert.equal(menu.at, v.pane(0).note);
  assert.equal(v.doc.activeElement, v.term('a').x.area);
});

test('왼쪽 목록: 창이 열리면 창 안으로, 닫거나 좁아지면 제자리로 · 열린 세션 표시는 바뀔 때만 다시 그린다', async () => {
  const v = await screen({ split: ['a', 'b'] }), at = () => [v.$('#aside').parentElement, v.$('#aside-fold').parentElement], mark = () => plain(v.run('termSeen'));
  await v.open('b');
  assert.ok(at().every((p) => p === v.dlg));
  assert.deepEqual(mark(), { keys: ['a', 'b'], at: 'b' });
  const n = v.ctx.lists;
  v.tell('live-state'); v.run('paneOn(panes[1])');
  assert.equal(v.ctx.lists, n);
  v.run('paneOn(panes[0])');
  assert.deepEqual([v.ctx.lists, mark().at], [n + 1, 'a']);
  v.media.matches = true; v.media.change(); await settle();
  assert.ok(at().every((p) => p === v.doc.body));
  v.media.matches = false; v.media.change(); await settle();
  assert.ok(at().every((p) => p === v.dlg));
  v.run('closeTermView()');
  assert.ok(at().every((p) => p === v.doc.body));
  assert.deepEqual(mark(), { keys: [], at: null });
});

test('읽기 창과 목록: 터미널 창 위에 뜨면 목록도 맨 위로 갔다가 돌아온다 · 읽는 세션끼리는 창을 닫지 않고, 터미널로는 준비된 뒤 한 번에', async () => {
  const v = await screen({ sessions: { a: {}, b: {}, x: { status: 'ended', tmux: null }, y: { tmux: null } } }), at = () => v.$('#aside').parentElement, rv = v.$('#read-view');
  Object.assign(v.ctx, { shut: 0 });
  v.run("select = (k) => { selected = k; openModal($('#read-view')); panelPlace(); }; closeRead = () => { if (!selected) return; shut += 1; selected = null; $('#read-view').open = false; panelPlace(); };");
  await v.open('x');
  assert.equal(at(), rv);
  await v.open('y'); // 읽던 창 그대로 내용만
  assert.deepEqual([v.ctx.shut, v.run('selected'), rv.open], [0, 'y', true]);
  v.tell('open-session', 'a');
  assert.deepEqual([v.ctx.shut, rv.open], [0, true]); // 터미널이 준비될 때까지 빈 화면을 보이지 않는다
  await settle();
  assert.deepEqual([v.ctx.shut, rv.open, v.dlg.open, at() === v.dlg, v.run("modalOpener.has($('#read-view'))")], [1, false, true, true, false]);
  await v.open('x');
  assert.equal(at(), rv);
  v.run('closeRead()');
  assert.equal(at(), v.dlg);
  const side = v.$('#aside'); // 스크롤 자리: 닫힌 창 안에서는 0 으로 읽혀도 앞서 적어 둔 자리로
  side.scrollTop = 60; side.fire('scroll'); Object.assign(side, { clientHeight: 0, scrollTop: 0 }); side.fire('scroll');
  await v.open('x');
  assert.equal(side.scrollTop, 60);
  await v.open('a'); // 이미 열린 칸으로
  assert.deepEqual([rv.open, at() === v.dlg, v.keys()], [false, true, ['a']]);
});

test('목록 접기: 고른 대로 기억하고, 터미널 크기는 다 미끄러진 뒤 칸마다 한 번 — 그 사이 또 누르면 마지막 것만', async () => {
  const v = await screen({ split: ['a', 'b'] }), fold = v.$('#aside-fold');
  await v.open('a'); for (const k of ['a', 'b']) v.tell('live-term', { key: k, t: 'snap', cols: 80, rows: 24, d: '' });
  await settle(); v.ctx.fits = 0;
  const slide = () => { const s = {}; s.finished = new Promise((ok, no) => { s.end = ok; s.cut = no; }); v.$('#aside').slides = [s]; return s; };
  const wide = (w) => { for (const p of v.run('panes')) p.body.clientWidth = w; };
  const one = slide(); wide(900); fold.fire('click'); await settle();
  assert.deepEqual([v.run('pref.asideFolded'), v.doc.body.classList.contains('aside-folded'), v.ctx.fits], [true, true, 0]);
  const two = slide(); wide(700); fold.fire('click'); one.cut(); await settle();
  assert.deepEqual([v.run('pref.asideFolded'), v.doc.body.classList.contains('aside-folded'), v.ctx.fits], [false, false, 0]);
  two.end(); await settle();
  assert.equal(v.ctx.fits, 2);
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

test('칸이 당겨질 때 있던 자리에서 미끄러지고, 터미널 크기는 다 움직인 뒤 한 번만 · 「동작 줄이기」면 바로', async () => {
  const v = await screen({ split: ['a', 'b', 'c', 'd'] });
  await v.open('a'); v.doc.quick = false;
  v.ctx.fits = 0;
  const c = v.pane(2).el;
  v.shut(0); // c: 오른쪽 아래 → 오른쪽 위
  assert.equal(c.moves.at(-1).from, 'translate(0px, 50px) scale(1, 1)');
  v.shut(2); v.shut(0); // 움직이는 중에 또
  await settle();
  assert.deepEqual([v.keys(), v.ctx.fits, c.moves.length], [['c'], 0, 3]);
  c.moves.at(-1).end(); await settle();
  assert.equal(v.ctx.fits, 1);
  v.calm.matches = true; await v.add('b');
  assert.deepEqual([c.moves.length, v.ctx.fits], [3, 2]); // 있던 칸만 한 번 — 새 칸의 크기는 열 때 같이 간다
});

test('막 켠 터미널에는 크기를 따로 보내지 않는다 — 열 때 같이 가서 새 화면이 한 번만 온다', async () => {
  const v = await screen({ split: ['a', 'b'] });
  await v.open('a');
  assert.deepEqual([v.keys(), v.ctx.fits], [['a', 'b'], 0]);
});

test('자리: 3칸은 첫 칸이 왼쪽 두 줄, 4번째는 그 아래 — 5칸은 세 열에 다시 첫 칸이 왼쪽 두 줄(1 2 3 / 1 5 4) · ＋ 자리는 늘 있다', () => {
  const css = readFront('../css/06-dialog.css');
  for (const rule of ['.pane:first-child { grid-area: 1 / 1; }', ':is([data-n="3"], [data-n="5"]) .pane:first-child { grid-row: 1 / span 2; }', '.pane:nth-child(2) { grid-area: 1 / 2; }', '.pane:nth-child(3) { grid-area: 2 / 2; }', '.pane:nth-child(4) { grid-area: 2 / 1; }', '[data-n="5"] .pane:nth-child(3) { grid-area: 1 / 3; }', '[data-n="5"] .pane:nth-child(4) { grid-area: 2 / 3; }', '.pane:nth-child(5) { grid-area: 2 / 2; }', '\n#tv-panes { margin-right']) assert.ok(css.includes(rule), rule);
});

test('말풍선: 칸이 빠지거나 옮겨지거나 잠기거나 창이 닫히면 눌러 둔 것도 닫는다 · 칸 단추에는 브라우저 말풍선(title)이 없고 이름만', async () => {
  const v = await screen({ split: ['a', 'b', 'c'] });
  await v.open('a');
  for (const [what, act] of [['빠짐', () => v.shut(0)], ['잠김', () => v.tell('session-shut', 'b')], ['닫힘', () => v.dlg.close()]]) {
    v.ctx.tips = 0; act();
    assert.ok(v.ctx.tips > 0, what);
  }
  const html = v.run("paneMake('a')").el.html;
  assert.doesNotMatch(html, /\btitle=/);
  assert.match(html, /aria-label="더 보기" aria-haspopup="menu"/);
  assert.doesNotMatch(readFront('../index.html').match(/<button[^>]*id="more-btn"[^>]*>/)[0], /title=/);
});

// ---------- 머리를 끌어 자리 바꾸기(30-term-drag.js) ----------
// 가짜 화면의 자리: A(0,0) B(50,0) C(50,50) D(0,50). 잡는 곳은 그 칸의 머리, on 은 머리 안에서 실제로 눌린 것
function hand(v) {
  const box = v.$('#tv-panes'), send = (type, x, y, e) => box.fire(type, { pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y, ...e });
  return {
    down(key, x, y, on = null, e = {}) { const p = v.pane(v.keys().indexOf(key)), head = p.el.querySelector('.modal-h'); p.el.fire('pointerdown'); send('pointerdown', x, y, { target: { closest: (q) => (q === '.modal-h' ? head : on) }, ...e }); return p; },
    move: (x, y) => send('pointermove', x, y), up: () => send('pointerup', 0, 0), cancel: () => send('pointercancel', 0, 0),
    key(e) { const k = { key: 'Escape', repeat: false, stopped: false, preventDefault() {}, stopImmediatePropagation() { k.stopped = true; }, ...e }; v.run('window').dispatchEvent({ type: 'keydown', ...k, stopImmediatePropagation() { k.stopped = true; } }); return k.stopped; },
  };
}
const four = async (split = ['a', 'b', 'c', 'd']) => { const v = await screen({ split }); await v.open(split[0]); await v.take(); v.ctx.fits = 0; return [v, hand(v)]; };

test('끌기: 다른 칸에 놓으면 둘만 맞바꾼다 — 다시 연결하지 않고, 누른 칸 · 초점이 따라가고, 차례를 기억한다', async () => {
  const [v, h] = await four();
  const p = h.down('a', 10, 5); h.move(60, 65);
  assert.deepEqual([p.el.style.transform, p.el.classList.contains('lift'), v.pane(2).el.classList.contains('drop'), v.pane(1).el.classList.contains('drop')], ['translate(50px, 60px)', true, true, false]);
  h.up();
  assert.deepEqual([v.keys(), v.at(), v.saved(), await v.take(), v.doc.activeElement === v.term('a').x.area], [['c', 'b', 'a', 'd'], 2, ['c', 'b', 'a', 'd'], [], true]);
  assert.deepEqual([p.el.style.transform, p.el.classList.contains('lift'), v.pane(0).el.classList.contains('drop')], ['', false, false]);
  assert.equal(p.el.moves.at(-1).from, 'translate(0px, 10px) scale(1, 1)'); // 놓은 자리에서 미끄러진다
  assert.equal(v.ctx.fits, 0); // 4칸은 크기가 모두 같다
});

test('끌기: 3칸은 길이가 바뀐 두 칸만, 다 움직인 뒤 한 번 크기를 맞춘다 · 「동작 줄이기」면 미끄러짐 없이', async () => {
  const [v, h] = await four(['a', 'b', 'c']);
  v.doc.quick = false;
  const sized = []; v.ctx.fitted = (k) => sized.push(k); v.run('{ const f = termFit; termFit = (me) => { fitted(me.key); return f(me); }; }');
  const a = h.down('a', 10, 5); h.move(60, 65); h.up(); await settle();
  assert.deepEqual([v.keys(), sized], [['c', 'b', 'a'], []]);
  for (const p of [0, 1, 2]) v.pane(p).el.moves.at(-1).end(); await settle();
  assert.deepEqual(sized.splice(0).sort(), ['a', 'c']);
  v.calm.matches = true;
  const n = a.el.moves.length;
  h.down('a', 60, 55); h.move(10, 5); h.up(); await settle();
  assert.deepEqual([v.keys(), a.el.moves.length, sized.sort()], [['a', 'b', 'c'], n, ['a', 'c']]);
});

test('5칸: 다시 열어도 그 차례 · 끌면 둘만 맞바꿈 · 닫으면 뒤 칸이 당겨 4칸 · 남는 칸은 다시 연결하지 않는다', async () => {
  const [v, h] = await four(['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual([v.keys(), v.live(), v.n()], [['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e'], 5]);
  h.down('a', 10, 5); h.move(110, 65); h.up(); await settle();
  assert.deepEqual([v.keys(), v.ctx.fits, await v.take()], [['d', 'b', 'c', 'a', 'e'], 2, []]); // 길이가 바뀐 둘만 크기를 맞춘다
  v.shut(2);
  assert.deepEqual([v.keys(), v.live(), v.n(), v.saved(), await v.take()], [['d', 'b', 'a', 'e'], ['d', 'b', 'a', 'e'], 4, ['d', 'b', 'a', 'e'], [['close', 'c']]]);
});

test('5칸에서 터미널 안 claude 가 켜지고 꺼져도 그 칸 자리 그대로 — 다른 칸은 다시 연결하지 않는다', async () => {
  const sh = { tool: 'term', term: { id: 'x' } }, v = await screen({ sessions: { a: {}, b: {}, t: sh, d: {}, e: {} }, split: ['a', 'b', 't', 'd', 'e'] });
  await v.open('a'); await v.take();
  for (const [from, to] of [['t', 'claude'], ['claude', 't']]) {
    v.run(`{ const s = state.sessions.find((x) => x.key === '${from}'); s.key = '${to}'; }`); v.tell('live-state'); await settle();
    const want = ['a', 'b', to, 'd', 'e'];
    assert.deepEqual([v.keys(), v.live(), v.saved(), (await v.take()).sort()], [want, want, want, [['close', from], ['open', to]]]);
  }
});

// ---------- 페이지 넘기기(32-term-pages.js) ----------
const ELEVEN = 'abcdefghijk'.split(''), all = Object.fromEntries(ELEVEN.map((k) => [k, {}]));
const book = async (n, o = {}) => { const v = await screen({ sessions: all, split: ELEVEN.slice(0, n), ...o }); await v.open(o.at ?? 'a'); return v; };
const deckOf = (v) => plain(v.run('keysOf(deck)')).join(''), shown = (v) => [v.keys().join(''), v.$('#tv-page').textContent];
// 보이는 화살표 — 꺼진 것은 앞에 -
const arrows = (v) => [['#tv-prev', '⌃'], ['#tv-next', '⌄']].map(([q, c]) => (v.$(q).hidden ? '' : (v.$(q).disabled ? '-' : '') + c)).join('');
const turn = async (v, q) => { v.$(q).focus(); v.$(q).fire('click'); await settle(); };
// 보낸 열기 · 닫기를 서버처럼 센다: 지금 열린 것과 한때 가장 많았던 수
const count = (sent) => { const on = new Set(); let most = 0; for (const [kind, key] of sent) { if (kind === 'open') on.add(key); if (kind === 'close') on.delete(key); most = Math.max(most, on.size); } return [[...on].sort().join(''), most]; };

test('페이지: 5칸이 차고 ＋ 로 더하면 다음 페이지가 생겨 그리로 — 앞 페이지는 보기만 끊는다 · 한 페이지면 화살표 · 숫자가 없다', async () => {
  const v = await book(5);
  assert.deepEqual([arrows(v), ...shown(v)], ['', 'abcde', '']);
  await v.take(); await v.add('f');
  assert.deepEqual([...shown(v), deckOf(v), v.live(), v.n(), v.saved().join(''), v.doc.activeElement === v.term('f').x.area], ['f', '2/2', 'abcdef', ['f'], 1, 'abcdef', true]);
  const sent = await v.take();
  assert.deepEqual([sent.filter(([k]) => k === 'close').map(([, k]) => k).join(''), sent.at(-1), sent.length], ['abcde', ['open', 'f'], 6]); // 닫기가 먼저 — 탭 하나에 5개를 넘지 않는다
  assert.equal(arrows(v), '⌃-⌄');
  await turn(v, '#tv-prev'); await v.add('g'); // 앞 페이지에서 더해도 맨 뒤로
  assert.deepEqual([...shown(v), deckOf(v)], ['fg', '2/2', 'abcdefg']);
});

test('화살표: 둘 다 자리를 지키고 갈 수 없는 쪽만 꺼진다, 끝에 오면 키보드는 반대쪽으로 · 앞뒤로 빨리 넘겨도 연결은 5개를 넘지 않고 보는 페이지 것만 남는다', async () => {
  const v = await book(11);
  assert.deepEqual([...shown(v), arrows(v)], ['abcde', '1/3', '-⌃⌄']);
  await turn(v, '#tv-next');
  assert.deepEqual([...shown(v), arrows(v), v.doc.activeElement === v.$('#tv-next')], ['fghij', '2/3', '⌃⌄', true]);
  await turn(v, '#tv-next');
  assert.deepEqual([...shown(v), arrows(v), v.doc.activeElement === v.$('#tv-prev')], ['k', '3/3', '⌃-⌄', true]);
  for (const q of ['#tv-prev', '#tv-prev', '#tv-next', '#tv-next', '#tv-prev', '#tv-prev', '#tv-next']) v.$(q).fire('click'); // 기다리지 않고
  await settle();
  assert.deepEqual([...shown(v), v.live().join(''), count(await v.take())], ['fghij', '2/3', 'fghij', ['fghij', 5]]);
  assert.equal(v.run('terms.size'), 5);
});

test('넘기는 움직임: ⌄ 는 앞 페이지가 위로 물러나고 새 페이지가 아래에서, ⌃ 는 반대 · 목록에서 가도 같다 · 빨리 넘겨도 앞 페이지의 모양은 하나까지, 끝나면 없다', async () => {
  const v = await book(11);
  const old = () => v.dlg.children.filter((e) => e.className === 'tv-old'), way = () => [old().length, old()[0]?.children.length, old()[0]?.moves[0].to.match(/-?\d+%/)[0], v.pane(0).el.moves.at(-1).from];
  v.doc.quick = false;
  await turn(v, '#tv-next');
  assert.deepEqual([way(), old()[0].inert, v.dlg.children[0] === old()[0], v.live().join('')], [[1, 5, '-12%', 'translateY(320px)'], true, true, 'fghij']);
  await turn(v, '#tv-prev'); assert.deepEqual(way(), [1, 5, '12%', 'translateY(-320px)']);
  await v.open('k'); assert.deepEqual(way(), [1, 5, '-12%', 'translateY(320px)']);
  for (const q of ['#tv-prev', '#tv-prev', '#tv-next', '#tv-next', '#tv-prev']) { v.$(q).fire('click'); assert.equal(old().length, 1); }
  old()[0].moves[0].finish(); await settle();
  assert.equal(old().length, 0);
  v.shut(1); assert.equal(old().length, 0); // 같은 페이지 안의 일
  // 넘기는 중에 창을 닫거나 어느 세션을 잠그면 앞 페이지의 글자가 남지 않는다
  await turn(v, '#tv-prev'); v.ctx.lock('g'); v.tell('session-shut', 'g'); assert.equal(old().length, 0);
  await turn(v, '#tv-next'); assert.equal(old().length, 1); v.dlg.close(); assert.equal(old().length, 0);
  // 좁은 화면이 넓어져 보던 칸이 남으면 페이지째 넘기는 것이 아니다
  const n = await book(7, { at: 'g', narrow: true }); n.doc.quick = false; n.media.matches = false; n.media.change();
  assert.deepEqual([...shown(n), n.dlg.children.some((e) => e.className === 'tv-old')], ['fg', '2/2', false]);
  const w = await book(6); w.calm.matches = true; await turn(w, '#tv-next'); // 움직임 줄이기
  assert.deepEqual([shown(w), w.dlg.children.some((e) => e.className === 'tv-old'), w.pane(0).el.moves], [['f', '2/2'], false, undefined]);
});

test('마우스로 넘기면 키보드는 새 페이지의 누른 칸으로 — 이어 친 글자가 앞 페이지로 가지 않는다', async () => {
  const v = await book(7);
  const a = v.term('a'); await v.take();
  v.$('#tv-next').focus(); v.$('#tv-next').fire('click', { detail: 1 });
  assert.equal(v.doc.activeElement, v.term('f').x.area);
  a.x.type('x'); v.term('f').x.type('y'); await settle();
  assert.deepEqual((await v.take()).filter(([k]) => k === 'input'), [['input', 'f', 'y']]);
});

test('꺼진 화살표를 눌러도 치던 터미널의 초점이 돌아온다 · 켜진 화살표는 누르는 중에 초점을 옮기지 않는다', async () => {
  const v = await book(6), area = () => v.term('a').x.area;
  v.doc.activeElement = null; v.$('#tv-prev').fire('pointerup'); // 브라우저가 뺀 뒤
  assert.deepEqual([shown(v)[1], v.doc.activeElement === area()], ['1/2', true]);
  v.doc.activeElement = null; v.$('#tv-next').fire('pointerup');
  assert.equal(v.doc.activeElement, null);
});

test('목록 · 알림에서 다른 페이지의 세션을 누르면 그 페이지로 가서 그 칸을 고른다 · 고르는 창엔 다른 페이지 것도 빠진다 · 목록은 모두 열린 것으로', async () => {
  const v = await book(7);
  await v.open('g');
  assert.deepEqual([...shown(v), v.at(), v.doc.activeElement === v.term('g').x.area, deckOf(v)], ['fg', '2/2', 1, true, 'abcdefg']);
  await v.open('c');
  assert.deepEqual([...shown(v), v.at()], ['abcde', '1/2', 2]);
  v.plus();
  assert.deepEqual([v.list().join(''), plain(v.run('termSeen.keys')).join('')], ['hijk', 'abcdefg']);
});

test('닫거나 끝나면 뒤 페이지 것이 당겨 온다 — 다른 페이지에서 끝나도 · 빈 페이지는 없어진다', async () => {
  const v = await book(7);
  await v.take(); v.shut(1);
  assert.deepEqual([...shown(v), v.n(), await v.take()], ['acdef', '1/2', 5, [['close', 'b'], ['open', 'f']]]);
  v.run("state.sessions.find((s) => s.key === 'g').status = 'ended'"); v.tell('live-state');
  assert.deepEqual([...shown(v), deckOf(v), v.saved().join(''), await v.take()], ['acdef', '', 'acdef', 'acdef', []]);
  const w = await book(6, { at: 'f' });
  w.shut(0);
  assert.deepEqual([...shown(w), w.n(), w.dlg.open], ['abcde', '', 5, true]);
});

test('다시 열기: 차례와 보던 페이지 — 기억에 없는 세션은 보던 페이지의 누른 칸 자리로 · 사라진 페이지면 마지막으로', async () => {
  const v = await book(11, { at: 'h' });
  assert.deepEqual([v.saved().join(''), v.run('pref.termPage')], ['abcdefghijk', 1]);
  for (const [n, page, want] of [[10, 1, ['kghij', '2/2']], [3, 4, ['abk', '']]]) assert.deepEqual(shown(await book(n, { page, at: 'k' })), want);
});

test('다른 페이지의 터미널에서 claude 가 켜지고 꺼져도 자리 그대로, 보는 페이지는 다시 연결하지 않는다 · 그 터미널이 끝나면 뺀다', async () => {
  const v = await book(7, { sessions: { ...all, g: { tool: 'term', term: { id: 'x' } } } });
  await v.take();
  for (const [from, to] of [['g', 'n'], ['n', 'g']]) {
    v.run(`state.sessions.find((x) => x.key === '${from}').key = '${to}'`); v.tell('live-state');
    assert.deepEqual([deckOf(v), v.saved().join(''), await v.take()], [`abcdef${to}`, `abcdef${to}`, []]);
  }
  v.run("state.sessions = state.sessions.filter((s) => s.key !== 'g')"); v.tell('live-state');
  assert.deepEqual([deckOf(v), await v.take()], ['abcdef', []]);
});

test('잠긴 세션은 다른 페이지에서도 같다: 누르면 비밀번호부터, 풀리면 그 페이지로 · 2쪽에 하나뿐인 칸이 잠겨도 창은 닫지 않는다 · 「모두 닫기」가 있다', async () => {
  const v = await book(6, { sessions: { ...all, f: LOCKED } });
  await v.open('f');
  assert.deepEqual([v.did.at(-1), ...shown(v)], [['password', 'f'], 'abcde', '1/2']);
  v.run("Object.assign(state.sessions.find((s) => s.key === 'f'), { locked: false, tmux: { target: '%1' } })"); await v.open('f');
  assert.deepEqual([...shown(v), v.live()], ['f', '2/2', ['f']]);
  v.more(0); assert.equal(v.$('#close-all').hidden, false);
  v.ctx.lock('f'); v.tell('session-shut', 'f');
  assert.deepEqual([v.dlg.open, v.keys(), v.live()], [true, ['f'], [null]]);
  // 다른 탭에서 잠가 서버가 끊은 때도
  const w = await book(6, { at: 'f' });
  w.ctx.lock('f'); w.tell('live-term', { key: 'f', t: 'end', why: 'locked' }); await settle();
  assert.deepEqual([w.dlg.open, w.keys(), w.live()], [true, ['f'], [null]]);
});

test('끌기 · 길게 보기는 그 페이지 안에서만 맞바꾼다 · 좁은 화면은 한 칸에 화살표 없음, 넓어지면 그 세션의 페이지로', async () => {
  const v = await book(10, { at: 'g' });
  v.more(2); v.$('#make-tall').fire('click');
  assert.deepEqual([...shown(v), deckOf(v)], ['hgfij', '2/2', 'abcdehgfij']);
  v.media.matches = true; v.media.change();
  assert.deepEqual([...shown(v), arrows(v), v.saved().join('')], ['h', '', '', 'abcdehgfij']);
  v.media.matches = false; v.media.change();
  assert.deepEqual([...shown(v), v.at()], ['hgfij', '2/2', 0]);
});

test('화면의 칸 수와 서버가 탭 하나에 허락하는 터미널 수는 같다', async () => {
  const { MAX_TERMS } = await import('../lib/term-api.mjs');
  assert.equal((await screen()).run('TERM_MAX'), MAX_TERMS);
});

test('끌기를 그만둠: 칸 밖 · 제자리 · pointercancel · 창 초점 잃음 · Esc 면 원래대로 — 그 Esc 는 터미널로 가지 않는다', async () => {
  const [v, h] = await four();
  const ends = { outside: () => { h.move(500, 500); h.up(); }, self: () => { h.move(20, 20); h.up(); }, cancel: () => h.cancel(), blur: () => v.tell('blur'), esc: () => assert.equal(h.key(), true) };
  for (const [why, end] of Object.entries(ends)) {
    const p = h.down('a', 10, 5); h.move(60, 65); end(); h.up();
    assert.deepEqual([v.keys(), p.el.style.transform, p.el.classList.contains('lift'), v.pane(2).el.classList.contains('drop'), v.run('drag')], [['a', 'b', 'c', 'd'], '', false, false, null], why);
  }
  assert.deepEqual([h.key({ repeat: true }), h.key(), h.key({ repeat: true })], [true, false, false]); // 꾹 누른 나머지까지만 막고, 다음 Esc 는 세션으로
  assert.deepEqual(await v.take(), []);
});

test('끌기가 아닌 것: 5px 전에 놓기 · 단추 · 말풍선 자리에서 시작 · 오른쪽 단추 · 1칸', async () => {
  const [v, h] = await four();
  const still = (p) => assert.deepEqual([p.el.style.transform ?? '', p.el.classList.contains('lift'), v.keys()], ['', false, ['a', 'b', 'c', 'd']]);
  const b = h.down('b', 60, 5); h.move(63, 8); still(b); h.up(); assert.equal(v.at(), 1);
  still((() => { const p = h.down('a', 10, 5, {}); h.move(60, 65); h.up(); return p; })());
  still((() => { const p = h.down('a', 10, 5, null, { button: 2 }); h.move(60, 65); h.up(); return p; })());
  const js = readFront('30-term-drag.js');
  assert.ok(js.includes("closest('button, .info-wrap, [data-tip]')"));
  const one = await screen(); await one.open('a');
  const o = hand(one), p = o.down('a', 10, 5); o.move(60, 65);
  assert.equal(p.el.classList.contains('lift'), false);
});

test('끄는 중에 칸이 빠지거나 잠기거나 창이 닫히면 끌기를 그만둔다 · 잠긴 칸도 옮긴다', async () => {
  const [v, h] = await four();
  h.down('a', 10, 5); h.move(60, 65);
  v.tell('live-term', { key: 'c', t: 'end', why: 'gone' }); await settle(); h.up();
  assert.deepEqual([v.keys(), v.run('drag')], [['a', 'b', 'd'], null]);
  h.down('a', 10, 5); h.move(60, 5);
  v.ctx.lock('b'); v.tell('session-shut', 'b'); h.up();
  assert.deepEqual([v.keys(), v.live(), v.run('drag')], [['a', 'b', 'd'], ['a', null, 'd'], null]);
  h.down('b', 60, 5); h.move(10, 5); h.up();
  assert.deepEqual([v.keys(), v.live()], [['b', 'a', 'd'], [null, 'a', 'd']]);
  h.down('a', 60, 5); h.move(10, 5); v.dlg.close(); h.up();
  assert.deepEqual([v.keys(), v.run('drag'), v.saved()], [[], null, ['b', 'a', 'd']]);
});

test('길게 보기: 3 · 5칸일 때 긴 자리가 아닌 칸의 ⋯ 에만 — 첫 칸과 맞바꾼다', async () => {
  const [v] = await four(['a', 'b', 'c']);
  const shown = (i) => { v.pane(i).el.fire('pointerdown'); v.$('#more-btn').fire('click'); return !v.$('#make-tall').hidden; };
  assert.deepEqual([shown(0), shown(1), shown(2)], [false, true, true]);
  v.$('#make-tall').fire('click');
  assert.deepEqual([v.keys(), v.at(), v.saved(), await v.take()], [['c', 'b', 'a'], 0, ['c', 'b', 'a'], []]);
  await v.add('d');
  assert.deepEqual([shown(1), shown(0)], [false, false]);
  await v.add('e'); await v.take();
  assert.deepEqual([0, 1, 2, 3, 4].map(shown), [false, true, true, true, true]);
  v.$('#make-tall').fire('click');
  assert.deepEqual([v.keys(), v.at(), v.saved(), await v.take()], [['e', 'b', 'a', 'd', 'c'], 0, ['e', 'b', 'a', 'd', 'c'], []]);
});

test('Shift + Enter 는 Option + Enter 처럼 ESC CR 한 번 — 조합하던 글이 먼저 가고, Enter · 다른 조합 · 붙여넣은 글은 그대로', async () => {
  const v = await screen();
  await v.open('a'); await v.take();
  const { x } = v.term('a');
  // 진짜 xterm 처럼: 키마다 먼저 물어보고(key), 그 키로 나온 글을 준다(type)
  const press = async (e, ...data) => {
    x.key({ key: 'Enter', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, repeat: false, ...e });
    for (const d of data) x.type(d);
    return (await v.take()).map(([, , d]) => d).join('');
  };
  assert.equal(await press({ shiftKey: true }, '한', '\r'), '한\x1b\r');
  assert.equal(await press({ shiftKey: true, repeat: true }, '\r'), '\x1b\r');
  assert.equal(await press({}, '\r'), '\r', '바로 뒤의 그냥 Enter');
  assert.equal(await press({ altKey: true }, '\x1b\r'), '\x1b\r');
  for (const k of ['altKey', 'ctrlKey', 'metaKey']) assert.equal(await press({ shiftKey: true, [k]: true }, '\r'), '\r', k);
  assert.equal(await press({ key: 'j', ctrlKey: true }, '\n'), '\n');
});

// ---------- 일반 터미널(31-term-shell.js) ----------
const newPane = (v, kind) => { v.plus(); v.$('#pick-dlg').fire('click', { target: { closest: () => ({ dataset: { newPane: kind } }) } }); v.run("modalClosed($('#pick-dlg'))"); return v.ctx.asked.at(-1); };

test('고르는 창의 「+ 새 터미널」: 묻지 않고 바로 만들고, 만든 세션은 고르던 자리에 더한다', async () => {
  const v = await screen({ sessions: { a: { cwd: '/w/a' }, b: { cwd: '/w/b' } }, split: ['a', 'b'] });
  await v.open('b'); await v.take();
  const o = newPane(v, 'term');
  assert.deepEqual([{ ...o.body }, v.ctx.asked.length, v.$('#pick-dlg').open, v.doc.activeElement === v.$('#tv-add'), v.keys(), v.run('paneNew')], [{ kind: 'term' }, 1, false, true, ['a', 'b'], null]);
  o.made('term:x');
  v.run("state.sessions.push({ key: 'term:x', tool: 'term', title: 'x', status: 'idle', tmux: { target: '%9' }, term: { id: 'x' } })");
  await v.open('term:x'); // 상태에 보이면 17-live.js 가 연다
  assert.deepEqual([v.keys(), v.at(), await v.take()], [['a', 'b', 'term:x'], 2, [['open', 'term%3Ax']]]);
});

test('고르는 창의 「+ 새 작업」: 누른 칸의 폴더로 묻고(잠겨 있으면 비움), 그만두면 칸은 그대로', async () => {
  const v = await screen({ sessions: { a: { cwd: '/w/a' }, lock: { ...LOCKED, cwd: '/w/secret' } }, split: ['a', 'lock'] });
  await v.open('a'); await v.take();
  const o = newPane(v, 'claude');
  assert.deepEqual([o.cwd, o.opener === v.$('#tv-add'), v.keys(), v.run('paneNew'), await v.take()], ['/w/a', true, ['a', 'lock'], null, []]);
  v.pane(1).el.fire('pointerdown');
  assert.equal(newPane(v, 'claude').cwd, '');
});

test('터미널에서 claude 를 켜면 그 칸이 claude 세션으로, 끝나면 터미널로 — 칸 자리 · 키보드는 그대로, 다른 칸은 다시 연결하지 않는다', async () => {
  const shell = { tool: 'term', term: { id: 'x' } };
  const v = await screen({ sessions: { 'term:x': shell, b: {} }, split: ['term:x', 'b'] });
  await v.open('term:x'); await v.take();
  const swap = (from, to, o) => { v.run(`state.sessions = state.sessions.filter((s) => s.key !== '${from}'); state.sessions.push(${JSON.stringify({ key: to, title: to, status: 'idle', tmux: { target: '%1' }, ...o })})`); v.tell('live-state'); };
  swap('term:x', 'claude:n', { tool: 'claude', term: { id: 'x' } });
  assert.deepEqual([v.keys(), v.at(), v.saved(), v.doc.activeElement === v.term('claude:n').x.area, await v.take()], [['claude:n', 'b'], 0, ['claude:n', 'b'], true, [['close', 'term%3Ax'], ['open', 'claude%3An']]]);
  v.run("state.sessions.find((s) => s.key === 'claude:n').status = 'ended'; delete state.sessions.find((s) => s.key === 'claude:n').term");
  v.pane(1).el.fire('pointerdown'); v.term('b').x.focus();
  swap('-', 'term:x', shell);
  assert.deepEqual([v.keys(), v.at(), v.doc.activeElement === v.term('b').x.area, await v.take()], [['term:x', 'b'], 1, true, [['close', 'claude%3An'], ['open', 'term%3Ax']]]); // 다른 칸에서 치던 키보드는 빼앗지 않는다
});

// ---------- 칸 너비(33-term-width.js) ----------
const wide = async (width, o = {}) => { const v = await screen({ sessions: all, split: ELEVEN.slice(0, o.n ?? 5) }); v.run(`pref.termWidth = ${JSON.stringify(width)}`); v.doc.wide = o.wide ?? 1836; await v.open('a'); await v.take(); v.ctx.fits = 0; return v; };
const cols = (v) => plain(v.run('colsNow()')).map(Math.round), gapOf = (v, i) => v.run(`tvGaps[${i}]`);
const pullBy = (v, i, ...xs) => { const g = gapOf(v, i); g.fire('pointerdown', { button: 0, isPrimary: true, pointerId: 1, clientX: 500 }); for (const x of xs) g.fire('pointermove', { pointerId: 1, clientX: 500 + x }); return () => g.fire('pointerup', { pointerId: 1 }); };

test('처음 너비: 열마다 같다 · 바꾼 너비도 최소 너비 밑으로는 줄지 않고, 그럴 자리도 없으면 똑같이 — 어느 폭에서도 넘치지 않는다', async () => {
  const v = await wide(); assert.deepEqual(cols(v), [604, 604, 604]);
  const pulled = await wide({ 5: [0.7, 0.1, 0.2] });
  for (const [w, want] of [[1836, [1223, 240, 349]], [924, [420, 240, 240]], [636, [204, 204, 204]]]) { pulled.doc.wide = w; assert.deepEqual(cols(pulled), want); assert.equal(want.reduce((a, b) => a + b) + 24, w); }
});

test('틈: 두 열 이상이면 열 사이마다 하나 — 1칸이면 없고, 페이지가 바뀌면 그 페이지의 칸 수대로', async () => {
  const on = (v) => plain(v.run('tvGaps.filter((g) => !g.hidden).length'));
  for (const [n, want] of [[1, 0], [2, 1], [3, 1], [4, 1], [5, 2]]) assert.equal(on(await wide(undefined, { n })), want, String(n));
  const v = await book(6); await turn(v, '#tv-next'); assert.equal(on(v), 0);
});

test('끌기: 그 틈의 두 열만 주고받고, tmux 크기는 손을 뗄 때 너비가 바뀐 칸만 한 번 · 기억은 그 칸 수에만', async () => {
  const v = await wide();
  const drop = pullBy(v, 0, 20, 60, 100);
  assert.deepEqual([cols(v), v.ctx.fits, v.run('pref.termWidth')], [[704, 504, 604], 0, undefined]);
  drop(); gapOf(v, 0).fire('lostpointercapture', { pointerId: 1 });
  assert.deepEqual([cols(v), v.ctx.fits, plain(v.run('pref.termWidth'))], [[704, 504, 604], 3, { 5: [0.3885, 0.2781, 0.3333] }]); // a · b · e
  v.ctx.fits = 0; pullBy(v, 0, 0)(); assert.equal(v.ctx.fits, 0); // 누르기만
  v.shut(4); assert.deepEqual(cols(v), [912, 912]);
  await v.add('e'); assert.deepEqual(cols(v), [704, 504, 604]);
  pullBy(v, 1, -900)(); assert.deepEqual(cols(v), [704, 240, 868]); // 최소 너비에서 멈춘다
  for (const n of [2, 3, 4]) { const w = await wide(undefined, { n }); pullBy(w, 0, 88)(); assert.deepEqual([cols(w), Object.keys(w.run('pref.termWidth'))], [[1000, 824], [String(n)]]); }
  const tight = await wide(undefined, { wide: 636 }); pullBy(tight, 0, 80)(); assert.deepEqual([cols(tight), tight.ctx.fits, tight.run('pref.termWidth')], [[204, 204, 204], 0, undefined]);
});

test('두 번 누르면 처음 너비로 · 끄는 중의 Esc 는 되돌리고 터미널로 가지 않는다 · 칸이 바뀌면 거기까지', async () => {
  const v = await wide({ 5: [0.5, 0.25, 0.25], 2: [0.3, 0.7] }), key = (e = {}) => { let eaten = false; v.tell2('keydown', { key: 'Escape', preventDefault() {}, stopImmediatePropagation() { eaten = true; }, ...e }); return eaten; };
  assert.deepEqual(cols(v), [906, 453, 453]);
  pullBy(v, 0, 50); assert.equal(key(), true);
  assert.deepEqual([cols(v), v.ctx.fits, key({ repeat: true }), key()], [[906, 453, 453], 0, true, false]);
  gapOf(v, 1).fire('dblclick');
  assert.deepEqual([cols(v), v.ctx.fits, plain(v.run('pref.termWidth'))], [[604, 604, 604], 5, { 2: [0.3, 0.7] }]);
  pullBy(v, 0, 60); v.shut(4); assert.deepEqual([v.run('pull'), cols(v), plain(v.run('pref.termWidth[5]')).length], [null, [912, 912], 3]);
});

test('키보드: 틈에 초점을 두고 ← → 로 — 꾹 눌러도 크기는 뗄 때 한 번 · 왼쪽 열의 몫을 읽어 준다', async () => {
  const v = await wide(), g = gapOf(v, 0);
  assert.deepEqual([g.tabIndex, g.attrs.role, g.attrs['aria-orientation'], g.attrs['aria-valuenow']], [0, 'separator', 'vertical', 50]);
  for (let i = 0; i < 3; i += 1) g.fire('keydown', { key: 'ArrowRight' });
  assert.deepEqual([cols(v), v.ctx.fits], [[652, 556, 604], 0]);
  g.fire('keyup'); assert.deepEqual([v.ctx.fits, g.attrs['aria-valuenow']], [3, 54]);
  g.fire('keydown', { key: 'ArrowLeft' }); g.fire('blur'); assert.deepEqual([cols(v), v.ctx.fits], [[636, 572, 604], 6]);
});

// ---------- 가려졌다 돌아오기(28-term.js) ----------
async function hide(split = ['a', 'b'], sessions) {
  const v = await screen({ split, ...(sessions && { sessions }) }), real = v.ctx.setTimeout;
  v.ctx.setTimeout = (f, ms) => (ms >= 60_000 ? (v.hold = f, 0) : real(f, ms));
  await v.open(split[0]);
  v.snap = async (key, text) => { v.tell('live-term', { key, t: 'snap', cols: 80, rows: 24, d: btoa(text) }); await settle(); };
  for (const k of split) await v.snap(k, `OLD-${k}`);
  await v.take();
  v.away = (on) => { v.doc.hidden = on; v.doc.fire('visibilitychange'); };
  v.cut = async () => { v.away(true); v.hold(); await v.take(); };
  return v;
}

test('가려졌다 돌아오기: 5분 안이면 그대로 · 끊긴 뒤면 새 화면이 올 때까지 전 화면을 두고 다시 연다 · 가려진 동안 다시 연결돼도 돌아올 때 연다', async () => {
  const v = await hide(), text = () => ['a', 'b'].map((k) => v.term(k).x.text);
  v.away(true); v.away(false);
  assert.deepEqual((await v.take()).filter(([k]) => k !== 'away'), []);
  await v.cut(); v.tell('live-hello');
  assert.deepEqual([await v.take(), text()], [[], ['OLD-a', 'OLD-b']]);
  v.away(false);
  assert.deepEqual([(await v.take()).filter(([k]) => k !== 'away'), text()], [[['open', 'a'], ['open', 'b']], ['OLD-a', 'OLD-b']]);
  await v.snap('a', 'NEW');
  assert.deepEqual(text(), ['NEW', 'OLD-b']);
});

test('여는 사이 칸 크기가 바뀌면: 열리기 전에는 보내지 않고(409), 열린 뒤 바뀐 크기를 한 번', async () => {
  const v = await hide(['a']), real = v.ctx.fakeFetch;
  let go; const gate = new Promise((r) => { go = r; });
  v.ctx.opening = async (p, o) => { if (p.includes('/open')) await gate; return real(p, o); };
  await v.cut(); v.run('apiFetch = opening'); v.away(false); await settle();
  v.ctx.fits = 0; v.term('a').body.clientWidth = 500; v.run("termFit(terms.get('a'))");
  assert.equal(v.ctx.fits, 0);
  go(); await settle();
  assert.equal(v.ctx.fits, 1);
});

test('일반 터미널: 끊겨 있는 동안 끝나면 그 칸을 뺀다 · 셸에서 claude 를 켰으면 새 주인을 따라간다', async () => {
  const shell = { tool: 'term', term: { id: 'x' } };
  for (const heir of [false, true]) {
    const v = await hide(['term:x', 'b'], { 'term:x': shell, b: {} }), list = v.run('state').sessions;
    await v.cut();
    const [old] = list.splice(list.findIndex((s) => s.key === 'term:x'), 1);
    if (heir) list.push({ ...old, key: 'n', tool: 'claude' });
    v.tell('live-state');
    assert.deepEqual(v.keys(), heir ? ['n', 'b'] : ['b']);
  }
});

test('자리를 내준 칸: 빠지지 않고 전 화면을 둔 채, 돌아오면 다시 연다', async () => {
  const v = await hide();
  v.away(true); v.tell('live-term', { key: 'b', t: 'end', why: 'away' });
  assert.deepEqual([(await v.take()).filter(([k]) => k !== 'away'), v.keys(), v.term('b').x.text], [[], ['a', 'b'], 'OLD-b']);
  v.away(false);
  assert.deepEqual((await v.take()).filter(([k]) => k !== 'away'), [['open', 'b']]);
});

test('가려진 동안: 잠김 · 끝남은 연결이 있든 끊겼든 글자까지 바로 지운다 · 로그인이 끝나면 모두', async () => {
  for (const linked of [true, false]) {
    const v = await hide(['a', 'b', 'c']), [a, b] = [v.term('a').x, v.term('b').x], list = v.run('state').sessions;
    if (linked) v.away(true); else await v.cut();
    if (linked) v.tell('live-term', { key: 'a', t: 'end', why: 'locked' }); else { Object.assign(list.find((s) => s.key === 'a'), LOCKED); v.tell('live-state'); }
    assert.deepEqual([a.gone, v.live(), v.keys()], [true, [null, 'b', 'c'], ['a', 'b', 'c']], String(linked));
    if (linked) v.tell('live-term', { key: 'b', t: 'end', why: 'gone' }); else { list.splice(list.findIndex((s) => s.key === 'b'), 1); v.tell('live-state'); }
    assert.deepEqual([b.gone, v.keys()], [true, ['a', 'c']], String(linked));
  }
  const v = await hide(), xs = ['a', 'b'].map((k) => v.term(k).x);
  v.away(true); v.tell('live-term', { key: 'a', t: 'end', why: 'login' });
  assert.deepEqual([xs.map((x) => x.gone), v.run('terms.size')], [[true, true], 0]);
});

test('가려진 채 출력이 쏟아지면: 512KB 넘게 밀린 칸만 끊어 쌓이지 않게 하고, 보이는 동안에는 끊지 않는다', async () => {
  const v = await hide(), d = btoa('x'.repeat(300 * 1024));
  v.term('a').x.write = () => {}; // 느려진 타이머: 아직 하나도 못 그렸다
  for (let i = 0; i < 3; i += 1) v.tell('live-term', { key: 'a', t: 'out', d });
  assert.deepEqual(await v.take(), []);
  v.away(true); v.tell('live-term', { key: 'a', t: 'out', d }); v.tell('live-term', { key: 'b', t: 'out', d });
  assert.deepEqual((await v.take()).filter(([k]) => k !== 'away'), [['close', 'a']]);
  assert.equal(v.run("terms.get('b').live"), true);
});

test('돌아오자마자 친 글자: 다시 열린 뒤 그 세션에만 · 그 사이 잠금 · 로그인 끊김 · 끝 · 다른 세션으로 바뀜 · 열기 실패면 버리고 나중에도 들어가지 않는다', async () => {
  const typed = async (status, act = () => {}) => {
    const v = await hide(), real = v.ctx.fakeFetch, me = v.term('a');
    let go; const gate = new Promise((r) => { go = r; });
    v.ctx.opening = async (p, o) => {
      const kind = p.split(/[/?]/)[3];
      if (kind === 'open' && p.endsWith('key=a')) { await gate; if (status !== 200) return { ok: false, status, text: async () => 'x' }; }
      if (kind === 'input' && v.term('a')?.live !== true) return { ok: false, status: 409, text: async () => 'x' };
      return real(p, o);
    };
    await v.cut(); v.run('apiFetch = opening'); v.away(false);
    for (const c of 'rm') me.x.type(c);
    await settle();
    assert.deepEqual(v.sent.filter(([k]) => k === 'input'), []);
    act(v); go(); await settle(); await settle();
    const first = v.sent.filter(([k]) => k === 'input');
    v.run('apiFetch = fakeFetch'); v.tell('live-hello'); await settle(); await settle(); // 나중에 다시 열려도
    return [first, v.sent.filter(([k]) => k === 'input').length - first.length];
  };
  assert.deepEqual(await typed(200), [[['input', 'a', 'rm']], 0]);
  const end = (why) => (v) => v.tell('live-term', { key: 'a', t: 'end', why });
  for (const act of [end('locked'), end('login'), end('gone'), (v) => { v.pane(0).el.fire('pointerdown'); v.tell('open-session', 'c'); }]) assert.deepEqual(await typed(200, act), [[], 0]);
  for (const status of [423, 410, 404, 429, 500]) assert.deepEqual(await typed(status), [[], 0], String(status));
});
