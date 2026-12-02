// 함께 보기 · 본체 쪽(public/js/24-together.js): 켜진 대시보드 보기 공유에서만 2초마다 /api/share/presence { s: 고른 세션 key, cs } ·
// 받은 위치는 목록 카드 · 조직도 노드에 이름 동그라미(글자로만 · +N) · 채팅 창(글자로만 · 꺼지면 입력 칸 대신 안내) · 실패하면 멈춤 ·
// 공유 창: 내보내기 목록 · 함께 보기 켜기 · 채팅 끄기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const mk = (tag) => {
  const kids = {};
  return { tag, hidden: false, innerHTML: '', textContent: '', className: '', title: '', dataset: {}, style: {}, children: [], on: {}, checked: false, disabled: false, attrs: {},
    addEventListener(k, fn) { this.on[k] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    querySelector(q) { return q === '.tg-vws' ? this.children.find((c) => c.className === 'tg-vws') ?? null : (kids[q] ??= mk(q)); }, querySelectorAll: () => [],
    append(...cs) { this.children.push(...cs); }, remove() { this.removed = true; }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } };
};
const el = (sel) => (els[sel] ??= mk(sel));
const timeouts = [];
const card = mk('card'); card.dataset.key = 'claude:a'; card.className = 'card';
card.querySelector = (q) => (q === '.tg-vws' ? card.children.find((c) => c.className === 'tg-vws' && !c.removed) ?? null : null);
el('#list').querySelectorAll = () => [card];
const nodeG = { dataset: { key: 'claude:a' }, getAttribute: () => 'translate(100,200)', querySelector: () => ({ getAttribute: () => '152' }) };
el('#viewport').querySelectorAll = () => [nodeG];
const { run } = loadFront(['00-md.js', '01-core.js', '22-share.js', '24-together.js'], {
  window: {}, document: { querySelector: el, querySelectorAll: () => [], createElement: mk, addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true },
  localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout: (fn, ms) => timeouts.push({ fn, ms }), clearTimeout() {}, MutationObserver: class { observe() {} disconnect() {} },
  fetch: () => new Promise(() => {}),
});
run(`api = async (path, body) => { globalThis.__posts.push({ path, body }); return JSON.stringify(globalThis.__reply ?? { views: [], chat: [], chatOn: true }); }; toast = () => {}; globalThis.__posts = [];`);
const live = () => run(`share = { on: true, kind: 'dash', together: true, mode: 'pin', expiresAt: Date.now() + 60000, now: Date.now(), fetchedAt: Date.now(), viewerList: [] }; selected = 'claude:a'; globalThis.__posts = [];`);

test('꺼져 있거나 세션 공유면 안 물음 · 켜지면 고른 세션 key 와 cs 를 보내고 · 위치 동그라미(카드 · 노드, 글자로만 · +N) · 채팅(글자로만) · cs 이어 받기', async () => {
  run(`share = { on: true, kind: 'session', together: true, expiresAt: Date.now() + 60000, now: Date.now(), fetchedAt: Date.now() }; globalThis.__posts = [];`);
  await run('tgTick()');
  assert.equal(run('globalThis.__posts.length'), 0);
  live();
  run(`globalThis.__reply = { views: [{ who: 'owner', s: 'claude:a', me: true }, { who: { name: '<b>민지</b>' }, s: 'claude:a' }, { who: { anon: 1 }, s: 'claude:a' }, { who: { anon: 2 }, s: 'claude:a' }], chat: [{ n: 4, who: { name: '<img>' }, text: '<script>', at: 1 }, { n: 5, who: 'owner', text: '주인', at: 2 }], chatOn: true };`);
  await run('tgTick()');
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts.at(-1))')), { path: '/api/share/presence', body: { s: 'claude:a', cs: 0 } });
  const box = card.children.find((c) => c.className === 'tg-vws');
  assert.equal(box.children.length, 4); // 3 + 「+1」
  assert.equal(box.children[1].title, '<b>민지</b>'); // 글자로만(title · textContent)
  assert.equal(box.children[3].textContent, '+1');
  assert.match(el('#views-g').innerHTML, /&lt;b&gt;민지&lt;\/b&gt;/);
  assert.doesNotMatch(el('#views-g').innerHTML, /<b>/);
  const li = el('#tg-chat-list').children[0];
  assert.deepEqual([li.children[0].textContent, li.children[1].textContent], ['<img>', '<script>']);
  assert.equal(li.children[0].className, ''); // 보는 사람 글은 주인 모양 아님
  assert.deepEqual([el('#tg-chat-list').children[1].children[0].className, el('#tg-chat-list').children[1].children[0].textContent], ['own', '공유한 사람 ✓']); // 주인 글만
  assert.equal(box.children[0].className.includes('own'), true); // 주인 동그라미(owner)만 own · ✓
  assert.equal(box.children[0].textContent, '✓');
  assert.equal(box.children[1].className.includes('own'), false);
  assert.equal(el('#tg-chat').hidden, false);
  await run('tgTick()');
  assert.equal(JSON.parse(run('JSON.stringify(globalThis.__posts.at(-1).body)')).cs, 5); // 이어 받기
});

test('채팅 끄면 입력 칸 대신 안내 · 보내기는 /api/share/chat · 실패(409)면 멈추고 거둠 · 공유 창 켜기 · 채팅 끄기 · 내보내기', async () => {
  live();
  run(`globalThis.__reply = { views: [], chat: [], chatOn: false };`);
  await run('tgTick()');
  assert.deepEqual([el('#tg-chat-form').hidden, el('#tg-chat-note').hidden], [true, false]);
  run(`globalThis.__reply = { views: [], chat: [], chatOn: true };`);
  el('#tg-chat-in').value = '안녕';
  await el('#tg-chat-form').on.submit({ preventDefault() {} });
  assert.ok(JSON.parse(run('JSON.stringify(globalThis.__posts)')).some((x) => x.path === '/api/share/chat' && x.body.text === '안녕'));
  run(`api = async () => { globalThis.__posts.push('x'); throw new Error('409'); }; globalThis.__posts = [];`);
  await run('tgTick()');
  await run('tgTick()');
  assert.equal(run('globalThis.__posts.length'), 1); // 멈춤
  assert.equal(el('#tg-chat').hidden, true);
  run(`api = async (path, body) => { globalThis.__posts.push({ path, body }); return JSON.stringify(globalThis.__reply ?? { on: true }); }; globalThis.__posts = []; share = { on: true, kind: 'dash', together: false, mode: 'pin', viewerList: [{ name: 'A', kind: 'typed', h: 'aaaaaaaaaaaaaaaa' }] }; renderTgCtl();`);
  assert.equal(el('#shd-tg').hidden, false);
  assert.equal(el('#shd-chat-off').disabled, true); // 함께 보기가 꺼져 있으면 채팅 끄기는 못 누름
  run(`globalThis.__reply = { on: true, kind: 'dash', together: true, chatOn: true, viewerList: [] };`);
  await el('#shd-tg-on').on.change({ target: { checked: true } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts[0])')), { path: '/api/share/together', body: { on: true } });
  run('globalThis.__posts = [];');
  await el('#shd-chat-off').on.change({ target: { checked: true } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts[0])')), { path: '/api/share/chat-off', body: { off: true } });
  run(`globalThis.__posts = []; share = { on: true, kind: 'dash', mode: 'pin', viewerList: [{ name: 'A', kind: 'typed', h: 'aaaaaaaaaaaaaaaa' }] };`);
  el('#shd-kick-pin').checked = true;
  await el('#shd-kick').on.click({ target: { closest: () => ({ dataset: { h: 'aaaaaaaaaaaaaaaa' } }) } });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__posts[0])')), { path: '/api/share/kick', body: { h: 'aaaaaaaaaaaaaaaa', newPin: true } });
});
