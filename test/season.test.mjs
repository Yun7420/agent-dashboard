// 계절 배경(34-season.js): 끄면 아무것도 없고, 켜도 canvas · 타이머는 하나뿐이며 안 보이거나 「동작 줄이기」면 멈춘다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront, readFront } from './_helpers/vm.mjs';

const css = (f) => fs.readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8');

// canvas 를 만들고 옮기고 지우는 것 · 타이머 · 지켜보기를 세는 가짜 화면
function page({ season, reduce = false, hidden = false } = {}) {
  const live = { canvas: new Set(), made: 0, timers: new Map(), watching: new Set() }, on = {}, store = { v: JSON.stringify(season === undefined ? {} : { season }) };
  const host = (id) => ({ id, open: false, prepend(el) { el.parentElement = this; live.canvas.add(el); } });
  const main = host('main'), term = host('term-view'), pick = { value: null, addEventListener: (_, f) => { on.pick = f; } };
  const g = new Proxy({}, { get: (o, k) => o[k] ?? (() => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const canvas = () => { live.made++; return { clientWidth: 800, clientHeight: 600, getContext: () => g, setAttribute() {}, remove() { live.canvas.delete(this); this.parentElement = null; } }; };
  class Watch { constructor(f) { this.f = f; } observe() { live.watching.add(this); } disconnect() { live.watching.delete(this); } }
  const doc = { hidden, other: null, body: {}, documentElement: {}, createElement: canvas, addEventListener: (k, f) => { on[k] = f; }, querySelector: () => doc.other };
  const motion = { matches: reduce, addEventListener: (_, f) => { on.motion = f; } };
  let id = 0;
  const { run } = loadFront(['34-season.js'], {
    $: (s) => ({ '#term-view': term, main, '#season-pick': pick })[s], document: doc, reduceMotion: motion, devicePixelRatio: 2, ResizeObserver: Watch, MutationObserver: Watch,
    getComputedStyle: () => ({ getPropertyValue: () => ' #111111 #222222' }), setInterval: (f, ms) => { live.timers.set(++id, { f, ms }); return id; }, clearInterval: (n) => live.timers.delete(n),
    localStorage: { getItem: () => store.v, setItem: (_, v) => { store.v = v; } },
  });
  return { live, doc, term, motion, on, pick, run, saved: () => JSON.parse(store.v), choose: (v) => on.pick({ target: { value: v } }), moved: () => [...live.watching].forEach((w) => w.f()), at: () => [...live.canvas].map((c) => c.parentElement.id) };
}
const count = ({ live }) => [live.canvas.size, live.timers.size, live.watching.size];

test('저장값: 아는 계절 넷만 — 모르는 값 · 모양이 다른 값은 지워서 끔', () => {
  for (const v of ['spring', 'summer', 'autumn', 'winter']) assert.equal(page({ season: v }).run('pref.season'), v);
  for (const v of ['snow', '', 'constructor', 3, null, ['winter'], true]) { const p = page({ season: v }); assert.equal(p.run('pref.season'), undefined); assert.deepEqual([count(p), p.live.made], [[0, 0, 0], 0], String(v)); }
});

test('끔(기본): canvas 도 타이머도 지켜보기도 없다. 창을 여닫고 탭을 오가도 그대로 · 켰다가 끄면 다 치운다', () => {
  const p = page();
  p.term.open = true; p.on.visibilitychange(); p.on.motion();
  assert.deepEqual([count(p), p.live.made, p.pick.value], [[0, 0, 0], 0, '']);
  p.choose('winter'); assert.deepEqual([count(p), p.saved()], [[1, 1, 2], { season: 'winter' }]);
  p.choose(''); assert.deepEqual([count(p), p.saved()], [[0, 0, 0], {}]);
});

test('계절을 바꾸고 터미널 창을 여닫아도 하나만 — 보이는 자리로 옮긴다 · 초당 15번(더 잦으면 CPU 가 오른다)', () => {
  const p = page({ season: 'spring' });
  for (const s of ['summer', 'autumn', 'winter', 'spring']) { p.choose(s); assert.deepEqual([count(p), p.at()], [[1, 1, 2], ['main']], s); }
  for (const open of [true, false, true]) { p.term.open = open; p.moved(); assert.deepEqual([count(p), p.at()], [[1, 1, 2], [open ? 'term-view' : 'main']]); }
  for (const { f, ms } of p.live.timers.values()) { assert.ok(ms >= 66, `${ms}ms`); f(); }
});

test('탭이 숨거나 · 다른 창이 덮거나 · 「동작 줄이기」면 타이머가 없고, 돌아오면 다시 하나', () => {
  const p = page({ season: 'winter' });
  for (const [set, fire] of [[(v) => { p.doc.hidden = v; }, () => p.on.visibilitychange()], [(v) => { p.motion.matches = v; }, () => p.on.motion()], [(v) => { p.doc.other = v ? {} : null; }, p.moved]]) {
    set(true); fire(); assert.deepEqual(count(p), [1, 0, 2]);
    set(false); fire(); fire(); assert.deepEqual(count(p), [1, 1, 2]);
  }
  assert.equal(page({ season: 'winter', reduce: true }).live.timers.size, 0);
  assert.equal(page({ season: 'winter', hidden: true }).live.timers.size, 0);
});

test('누르기를 막지 않고 카드 · 칸 뒤에: pointer-events 없음 · 조직도 바로 앞 형제 · 터미널 창에서는 칸들 아래 층', () => {
  const s = css('03-graph.css');
  assert.match(s, /^#season \{[^}]*pointer-events: none/m);
  assert.match(s, /#season \+ #graph \{ position: relative; \}/);
  assert.match(s, /#term-view:has\(> #season\) \{ isolation: isolate; \} #term-view > #season \{ position: fixed; z-index: var\(--z-behind\); \}/);
  assert.match(css('00-base.css'), /--z-behind: -1;/);
  assert.match(fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'), /<main>\s*<svg id="graph">/); // 맨 앞에 끼우면 바로 다음이 조직도
  assert.doesNotMatch(readFront('34-season.js'), /\.filter\b/); // 매 프레임 흐리게 하지 않는다 — 미리 그린 조각만
});
