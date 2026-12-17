// 가장자리 접기: 오른쪽 패널 폭 손잡이(public/js/14-collapse.js — 끌면 폭 · 최소보다 더 끌면 접힘 · 두 번 누르면 기본 폭 · ← → · Enter)
// 와 왼쪽 목록 접기 탭(같은 파일 — 누르면 얇은 띠, 다시 누르면 펼침 · agent-deck 의 asideFolded 그대로)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, readFront } from './_helpers/vm.mjs';

// 가짜 요소: 이벤트 듣기 · class · 속성만
const fakeEl = (extra = {}) => {
  const cls = new Set();
  return {
    listeners: {}, attrs: {}, cls, style: {}, title: '', dataset: {},
    addEventListener(t, fn) { this.listeners[t] = fn; },
    setAttribute(k, v) { this.attrs[k] = v; },
    setPointerCapture() {},
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), toggle: (c, on) => ((on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) },
    ...extra,
  };
};

// 14-collapse.js 의 손잡이 부분만 떼어 불러온다(패널 전체는 세션 · 서버 요청에 많이 기대므로)
function loadHandle(startW = 620) {
  const els = { '#resize': fakeEl(), '#drawer': fakeEl({ getBoundingClientRect: () => ({ width: startW }) }) };
  const log = [];
  const { run } = loadFront(['00-md.js', '01-core.js'], {
    window: {}, document: { querySelector: (s) => els[s] ?? null, addEventListener() {} }, setInterval() {},
    localStorage: { getItem: () => null, setItem: (k, v) => log.push(['save', JSON.parse(v).drawerW]) },
  });
  run('var DRAWER_DEFAULT = 620; var applyDrawerWidth = () => {}; var renderGraph = () => {}; var revealSel = () => {};');
  run('var closeDrawer = () => (globalThis.__closed = (globalThis.__closed ?? 0) + 1);');
  run(readFront('14-collapse.js').match(/const FOLD_PX[\s\S]*?\n\}\)\(\);\n/)[0]);
  const h = els['#resize'].listeners;
  return { h, run, log, handle: els['#resize'], closed: () => run('globalThis.__closed ?? 0'), w: () => run('pref.drawerW') };
}
const ev = (clientX, key) => ({ clientX, pointerId: 1, key, preventDefault() {} });

test('dragVerdict: 최소 폭(380)보다 80px 넘게 더 좁히면 접힘, 그 전까지는 폭만', () => {
  const { run } = loadHandle();
  const v = run('dragVerdict');
  assert.equal(v(620, 100), 'resize'); // 520
  assert.equal(v(620, 240), 'resize'); // 380 = 최소
  assert.equal(v(620, 320), 'resize'); // 300 = 최소 - 80 (딱 경계는 아직 폭)
  assert.equal(v(620, 321), 'fold');
  assert.equal(v(620, -200), 'resize'); // 넓히기
});

test('손잡이를 끌면 폭이 바뀌고, 최소보다 더 끌어 놓으면 패널을 접는다(접기 전 폭은 남김) — 놓기 전엔 접힘 표시', () => {
  const a = loadHandle(620);
  a.h.pointerdown(ev(800));
  a.h.pointermove(ev(700));
  assert.equal(a.w(), 720);
  assert.equal(a.handle.cls.has('fold'), false);
  a.h.pointerup(ev(700));
  assert.equal(a.closed(), 0);
  const b = loadHandle(620);
  b.h.pointerdown(ev(800));
  b.h.pointermove(ev(1200));
  assert.equal(b.handle.cls.has('fold'), true);
  assert.equal(b.w(), undefined); // 접힘 구간에선 폭을 바꾸지 않는다
  b.h.pointerup(ev(1200));
  assert.equal(b.closed(), 1);
  assert.equal(b.w(), 620);
  assert.equal(b.handle.cls.has('fold'), false);
  assert.deepEqual(b.log.at(-1), ['save', 620]);
});

test('두 번 누르면 기본 폭, 키보드 ← 넓게 · → 좁게 · Enter 접기', () => {
  const a = loadHandle(500);
  a.h.dblclick();
  assert.equal(a.w(), 620);
  a.h.keydown(ev(0, 'ArrowLeft'));
  assert.equal(a.w(), 540);
  a.h.keydown(ev(0, 'ArrowRight'));
  assert.equal(a.w(), 460);
  a.h.keydown(ev(0, 'Enter'));
  assert.equal(a.closed(), 1);
  a.h.keydown(ev(0, 'x'));
  assert.equal(a.w(), 460);
});

test('목록 접기 탭: 저장값이 없으면 접힌 채 시작(12-17) · 누르면 펼침 · 이름 · aria-expanded 가 바뀌고 agent-deck 의 asideFolded 에 남는다, 펼쳐 둔 저장값이면 펼친 채 시작', () => {
  const start = (saved) => {
    const tab = fakeEl(), body = fakeEl(), others = {}, stored = { 'agent-deck': JSON.stringify({ welcomed: true, ...saved }) };
    const { run } = loadFront(['00-md.js', '01-core.js', '14-collapse.js'], {
      window: {}, setInterval() {}, setTimeout() {},
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      document: { querySelector: (s) => (s === '#aside-fold' ? tab : (others[s] ??= fakeEl())), addEventListener() {}, body },
      localStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => (stored[k] = v) },
    });
    return { tab, body, stored, run };
  };
  const fresh = start({});
  assert.equal(fresh.body.cls.has('aside-folded'), true);
  assert.equal(fresh.tab.attrs['aria-expanded'], 'false');
  fresh.tab.listeners.click();
  assert.equal(fresh.body.cls.has('aside-folded'), false);
  assert.equal(JSON.parse(fresh.stored['agent-deck']).asideFolded, false);
  const open = start({ asideFolded: false });
  assert.equal(open.body.cls.has('aside-folded'), false, '펼쳐 둔 저장값이면 그대로');
  const stored = { 'agent-deck': JSON.stringify({ welcomed: true, asideFolded: false }) };
  const tab = fakeEl();
  const body = fakeEl();
  const others = {};
  const { run } = loadFront(['00-md.js', '01-core.js', '14-collapse.js'], {
    window: {}, setInterval() {}, setTimeout() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    document: { querySelector: (s) => (s === '#aside-fold' ? tab : (others[s] ??= fakeEl())), addEventListener() {}, body }, // 손잡이 등 나머지는 빈 가짜
    localStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => (stored[k] = v) },
  });
  assert.equal(body.cls.has('aside-folded'), false);
  assert.equal(tab.attrs['aria-expanded'], 'true');
  tab.listeners.click();
  assert.equal(body.cls.has('aside-folded'), true);
  assert.equal(tab.attrs['aria-expanded'], 'false');
  assert.equal(tab.attrs['aria-label'], '목록 펼치기');
  assert.equal(JSON.parse(stored['agent-deck']).asideFolded, true);
  tab.listeners.click();
  assert.equal(body.cls.has('aside-folded'), false);
  assert.equal(run('pref.asideFolded'), false);
});

test('패널 ⋯ 메뉴에 「넓게 보기」는 없다(간추리기 B8) — 넓히기는 손잡이로만', async () => {
  const html = (await import('node:fs')).readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const menu = html.slice(html.indexOf('id="more-menu"'), html.indexOf('</div>', html.indexOf('id="more-menu"')));
  assert.doesNotMatch(menu, /id="wide"/);
  assert.match(menu, /id="d-info-btn"/);
});

// G5: 접기 탭(‹)이 목록 판 안으로 12px 들어와 카드 오른쪽 끝(목록 여백 8px)을 덮었다 — 판 안으로 들어오는 만큼은 목록 여백보다 작게
test('접기 탭: 목록 판 안으로 들어오는 폭 < 목록 오른쪽 여백(카드를 덮지 않음)', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../public/css/02-list.css', import.meta.url), 'utf8');
  const inside = Number(css.match(/\.edge-tab \{[^}]*left: calc\(var\(--aw\) - (\d+)px\)/)[1]);
  const sp = Object.fromEntries([...fs.readFileSync(new URL('../public/css/00-base.css', import.meta.url), 'utf8').matchAll(/--sp-(\d):\s*(\d+)px/g)].map((m) => [m[1], Number(m[2])]));
  const pad = css.match(/^#list \{ padding: 0 (?:var\(--sp-(\d)\)|(\d+)px)/m); // 여백은 --sp 토큰(test/scale.test.mjs)
  const listPad = pad[1] ? sp[pad[1]] : Number(pad[2]);
  assert.ok(inside < listPad, `탭 ${inside}px · 여백 ${listPad}px`);
});
