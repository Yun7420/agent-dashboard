// 서로의 커서 · 본체 쪽(public/js/24-cursor.js): 「커서 함께 보기」가 켜진 대시보드 보기 공유에서만 0.5초마다 /api/share/presence ·
// 보는 사람 커서는 노드 기준으로 그리고 이름표는 글자로만 · 「내 화면에서 숨기기」 · 공유 창의 내보내기 목록(손잡이 h · 이름은 글자로만) · 대시보드 보기에서만 커서 칸
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const mk = (tag) => {
  const kids = {};
  return { tag, hidden: false, innerHTML: '', textContent: '', className: '', dataset: {}, style: {}, children: [], on: {}, checked: false, attrs: {},
    addEventListener(k, fn) { this.on[k] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    querySelector(q) { return (kids[q] ??= mk(q)); }, querySelectorAll: () => [], append(c) { this.children.push(c); }, remove() { this.removed = true; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }), classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, toggle() {}, contains(c) { return this.set.has(c); } } };
};
const el = (sel) => (els[sel] ??= mk(sel));
const intervals = [], posts = [];
const nodeG = { dataset: { key: 'claude:a' }, getAttribute: () => 'translate(100,200)', querySelector: () => ({ getAttribute: (k) => (k === 'width' ? '152' : '82') }) };
el('#viewport').querySelectorAll = () => [nodeG];
let docMove = () => {};
const { run } = loadFront(['00-md.js', '01-core.js', '22-share.js', '24-cursor.js'], {
  window: {}, document: { querySelector: el, querySelectorAll: () => [], createElement: mk, addEventListener(k, fn) { if (k === 'pointermove') docMove = fn; }, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true },
  localStorage: { getItem: () => null, setItem() {} }, setInterval: (fn) => intervals.push(fn), setTimeout() {}, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  fetch: () => new Promise(() => {}),
});
run(`api = async (path, body) => { globalThis.__posts.push({ path, body }); return JSON.stringify(globalThis.__reply ?? { cursors: [] }); }; toast = () => {};`);
run('globalThis.__posts = [];');
const tickAll = async () => { for (const fn of intervals) await fn(); };

test('보내는 자리: 노드 위 → 그 노드 기준 · 노드에서 먼 빈 곳(0.75배 둘레 밖) → null · 조직도 밖(패널 · 목록) → null', async () => {
  run(`share = { on: true, kind: 'dash', cursors: true, expiresAt: Date.now() + 60000, now: Date.now(), fetchedAt: Date.now() }; view.x = 0; view.y = 0; view.k = 1; globalThis.__posts = []; globalThis.__reply = { cursors: [] };`);
  const last = async () => { await tickAll(); return JSON.parse(run('JSON.stringify(globalThis.__posts.at(-1).body)')).c; };
  el('#graph').on.pointermove({ clientX: 176, clientY: 241, target: { closest: () => ({}) } }); // 노드(100,200 · 152×82) 한가운데
  assert.deepEqual(await last(), ['claude:a', 0.5, 0.5]);
  el('#graph').on.pointermove({ clientX: 100 + 152 * 1.8, clientY: 241, target: { closest: () => ({}) } }); // 오른쪽으로 1.8배 — 멂
  assert.equal(await last(), null);
  el('#graph').on.pointermove({ clientX: 176, clientY: 241 });
  docMove({ target: { closest: () => null } }); // 패널 입력 칸 위(조직도 밖)
  assert.equal(await last(), null);
});

test('꺼져 있거나 세션 공유면 보내지 않음 · 대시보드 보기 + 켜짐이면 0.5초마다 내 커서(가장 가까운 노드 기준 key)를 보내고 보는 사람 커서를 이름표(글자로만)와 그림 · 숨기기', async () => {
  run('globalThis.__posts = [];');
  run(`share = { on: true, kind: 'session', cursors: true, expiresAt: Date.now() + 60000, now: Date.now(), fetchedAt: Date.now() }; view.x = 0; view.y = 0; view.k = 1;`);
  await tickAll();
  assert.equal(run('globalThis.__posts.length'), 0);
  run(`share = { on: true, kind: 'dash', cursors: false, expiresAt: Date.now() + 60000, now: Date.now(), fetchedAt: Date.now() };`);
  await tickAll();
  assert.equal(run('globalThis.__posts.length'), 0);
  run(`share = { on: true, kind: 'dash', cursors: true, expiresAt: Date.now() - 1, now: Date.now(), fetchedAt: Date.now() };`);
  await tickAll();
  assert.equal(run('globalThis.__posts.length'), 0); // 만료 지남 — 묻지 않음
  run(`share = { on: true, kind: 'dash', cursors: true, expiresAt: Date.now() + 60000, now: Date.now(), fetchedAt: Date.now() }; globalThis.__reply = { cursors: [{ name: '<img src=x>', key: 'claude:a', fx: 0.5, fy: 0.5 }, { anon: 2, key: 'claude:gone', fx: 0, fy: 0 }] };`);
  el('#graph').on.pointermove({ clientX: 176, clientY: 241 });
  await tickAll();
  const p = run('JSON.stringify(globalThis.__posts.at(-1))');
  assert.deepEqual(JSON.parse(p), { path: '/api/share/presence', body: { c: ['claude:a', 0.5, 0.5] } });
  const drawn = el('#cursors').children;
  assert.equal(drawn.length, 1); // 그린 노드가 없는 key(claude:gone)는 그리지 않음
  assert.equal(drawn[0].querySelector('span').textContent, '<img src=x>'); // 글자로만
  assert.doesNotMatch(drawn[0].innerHTML, /img/);
  el('#shd-cur-hide').on.change({ target: { checked: true } });
  assert.equal(drawn[0].classList.contains('gone'), true); // 서서히 투명하게 지움  // 공유가 끝나 서버가 거절하면(409) 묻기를 멈춘다
  run(`api = async () => { globalThis.__posts.push('x'); throw new Error('409'); };`);
  run('globalThis.__posts = [];');
  await tickAll();
  await tickAll();
  assert.equal(run('globalThis.__posts.length'), 1);
  run(`api = async (path, body) => { globalThis.__posts.push({ path, body }); return JSON.stringify(globalThis.__reply ?? { cursors: [] }); };`);
});

test('공유 창: 내보내기 목록은 손잡이 h 와 이름(글자로만) · 커서 칸은 대시보드 보기에서만 · 켜기는 /api/share/cursors · 내보내기는 /api/share/kick', async () => {
  run(`share = { on: true, kind: 'session', viewerList: [{ name: '<b>민지</b>', kind: 'typed', h: 'aaaaaaaaaaaaaaaa' }, { anon: 3, kind: 'anon', h: 'bbbbbbbbbbbbbbbb' }] }; renderCurCtl();`);
  const lis = el('#shd-kick').children;
  assert.equal(lis.length, 2);
  assert.equal(lis[0].querySelector('span').textContent, '<b>민지</b>');
  assert.equal(lis[1].querySelector('span').textContent, '익명 3');
  assert.equal(lis[0].querySelector('button').dataset.h, 'aaaaaaaaaaaaaaaa');
  assert.equal(el('#shd-cur').hidden, true);
  run(`share = { on: true, kind: 'dash', cursors: false, viewerList: [] }; renderCurCtl();`);
  assert.equal(el('#shd-cur').hidden, false);
  run('globalThis.__posts = []; globalThis.__reply = { on: true, kind: "dash", cursors: true, viewerList: [] };');
  await el('#shd-cur-on').on.change({ target: { checked: true } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts)')), [{ path: '/api/share/cursors', body: { on: true } }]);
  assert.equal(el('#shd-cur-on').checked, true);
  run('globalThis.__posts = [];');
  await el('#shd-kick').on.click({ target: { closest: () => ({ dataset: { h: 'aaaaaaaaaaaaaaaa' } }) } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts)')), [{ path: '/api/share/kick', body: { h: 'aaaaaaaaaaaaaaaa', newPin: false } }]); // 대시보드 + PIN 아님
  // 링크 + PIN: 「새 PIN 도」 줄이 보이고, 켜져 있으면 newPin: true
  run(`share = { on: true, kind: 'dash', mode: 'pin', viewerList: [{ anon: 1, kind: 'anon', h: 'cccccccccccccccc' }] }; renderCurCtl();`);
  assert.equal(el('#shd-kick-pin-row').hidden, false);
  el('#shd-kick-pin').checked = true;
  run('globalThis.__posts = [];');
  await el('#shd-kick').on.click({ target: { closest: () => ({ dataset: { h: 'cccccccccccccccc' } }) } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts)')), [{ path: '/api/share/kick', body: { h: 'cccccccccccccccc', newPin: true } }]);
  run(`share = { on: true, kind: 'dash', mode: 'invite', viewerList: [{ name: 'a@x.com', kind: 'email', h: 'dddddddddddddddd' }] }; renderCurCtl();`);
  assert.equal(el('#shd-kick-pin-row').hidden, true); // 이메일 초대엔 PIN 이 없음
  run(`globalThis.__toasts = []; toast = (m) => globalThis.__toasts.push(m); globalThis.__reply = { on: true, kind: 'dash', mode: 'invite', viewerList: [] };`);
  await el('#shd-kick').on.click({ target: { closest: () => ({ dataset: { h: 'dddddddddddddddd' } }) } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__toasts)')), ['내보냈어요 — 이 공유가 끝날 때까지 그 이메일은 못 들어와요']); // 이메일 초대는 이메일 단위
});
