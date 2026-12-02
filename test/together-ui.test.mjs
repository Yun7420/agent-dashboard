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

test('채팅 창(본체): 처음부터 펼침 · 글마다 보낸 사람 · 본문 · 시각 · 접기는 pref.chatFolded(이 브라우저) · 접힌 동안 새 글 개수 · 읽는 중이면 붙잡지 않음 · 남은 글자 수 · Enter', async () => {
  live();
  Object.assign(el('#tg-chat-list'), { scrollHeight: 900, scrollTop: 600, clientHeight: 300 }); // 맨 아래(앞 시험의 흉내 값 지움)
  el('#tg-chat-new').on.click();
  run(`delete pref.chatFolded; globalThis.__reply = { views: [], chat: [{ n: 50, who: { name: 'B' }, text: '하나', at: new Date(2026, 11, 2, 14, 7).getTime() }], chatOn: true };`);
  await run('tgTick()');
  assert.deepEqual([el('#tg-chat-panel').hidden, el('#tg-chat-btn').hidden], [false, true]); // 기본 열림
  const last = () => el('#tg-chat-list').children.at(-1);
  assert.deepEqual(last().children.map((c) => c.textContent), ['B', '하나', '14:07']);
  // 위로 올려 읽는 중 → 붙잡지 않고 「새 글 N개 ↓」
  Object.assign(el('#tg-chat-list'), { scrollHeight: 900, scrollTop: 50, clientHeight: 300 });
  run(`globalThis.__reply = { views: [], chat: [{ n: 51, who: { name: 'B' }, text: '둘', at: 1 }, { n: 52, who: { name: 'B' }, text: '셋', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  assert.equal(el('#tg-chat-list').scrollTop, 50);
  assert.deepEqual([el('#tg-chat-new').hidden, el('#tg-chat-new').textContent], [false, '새 글 2개 ↓']);
  // 접기 → pref 에 기억 · 접힌 동안 새 글 개수
  el('#tg-chat-fold').on.click();
  assert.equal(run('pref.chatFolded'), true);
  run(`globalThis.__reply = { views: [], chat: [{ n: 53, who: { name: 'B' }, text: '넷', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  assert.deepEqual([el('#tg-chat-panel').hidden, el('#tg-chat-btn').hidden, el('#tg-chat-dot').hidden, el('#tg-chat-dot').textContent], [true, false, false, '1']);
  el('#tg-chat-btn').on.click();
  assert.deepEqual([run('pref.chatFolded'), el('#tg-chat-panel').hidden, el('#tg-chat-dot').hidden], [false, false, true]);
  // 남은 글자 수 · Enter(폼 submit)
  el('#tg-chat-in').value = 'abc';
  el('#tg-chat-in').on.input();
  assert.equal(el('#tg-chat-left').textContent, '117');
  await el('#tg-chat-form').on.submit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(globalThis.__posts.find((p) => p.path === '/api/share/chat'))`)).body, { text: 'abc' });
  assert.deepEqual([el('#tg-chat-in').value, el('#tg-chat-left').textContent], ['', '120']);
});
