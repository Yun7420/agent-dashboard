// 함께 보기 · 본체 쪽(public/js/24-together.js): 켜진 대시보드 보기 공유에서만 2초마다 /api/share/presence { s: 고른 세션 key, cs } ·
// 받은 위치는 목록 카드 · 조직도 노드에 이름 동그라미(글자로만 · +N) · 채팅 창(글자로만 · 꺼지면 입력 칸 대신 안내) · 실패하면 멈춤 ·
// 공유 창: 내보내기 목록 · 함께 보기 켜기 · 채팅 끄기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const mk = (tag) => {
  const kids = {};
  return { tag, hidden: false, innerHTML: '', _t: '', get textContent() { return this._t; }, set textContent(v) { this._t = v; if (v === '') this.children.length = 0; }, className: '', title: '', dataset: {}, style: {}, children: [], on: {}, checked: false, disabled: false, attrs: {},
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
const bodyCls = new Set(), bodyVars = {};
const { run } = loadFront(['00-md.js', '01-core.js', '22-share.js', '24-together.js', '25-chat.js'], {
  window: {}, document: { querySelector: el, querySelectorAll: () => [], createElement: mk, addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: (c) => bodyCls.has(c), toggle: (c, on) => (on ? bodyCls.add(c) : bodyCls.delete(c)) }, style: { setProperty: (k, v) => { bodyVars[k] = v; } } }, hidden: true },
  getComputedStyle: () => ({ display: 'flex' }), innerHeight: 1000, addEventListener() {},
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
  assert.deepEqual([li.children[0].textContent, li.children[2].textContent], ['<img>', '<script>']);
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

test('함께 보기 섹션(본체): 처음부터 펼침 · 글 줄(보낸 사람 · 시각 · 본문 · 주인 ✓) · 빈 상태 한 줄 · 읽지 않은 수는 섹션이 보이고 맨 아래일 때만 0 · 머리줄 알약(새 글 · 누르면 펼침 · 다 읽으면 숨김) · 접기 기억 · 높이 끌기 기억 · 남은 글자 · Enter', async () => {
  live();
  run(`document.hidden = false; delete pref.chatFolded; delete pref.chatH; chatReset(); globalThis.__reply = { views: [], chat: [], chatOn: true };`);
  const ul = el('#tg-chat-list');
  await run('tgTick()');
  assert.deepEqual([el('#tg-chat').hidden, el('#tg-chat').classList ? true : true, el('#tg-chat-head').getAttribute('aria-expanded'), el('#tg-chat-empty').hidden], [false, true, 'true', false]); // 기본 열림 · 빈 상태 한 줄
  assert.equal(bodyCls.has('tg-on'), true);
  assert.equal(bodyVars['--tgh'], '376px'); // 칸(1000 - 60)의 40%
  // 맨 아래에서 받은 글은 바로 읽음
  Object.assign(ul, { scrollHeight: 900, scrollTop: 600, clientHeight: 300 });
  run(`globalThis.__reply = { views: [], chat: [{ n: 1, who: { name: 'B' }, text: '하나', at: new Date(2026, 11, 2, 14, 7).getTime() }], chatOn: true };`);
  await run('tgTick()');
  assert.deepEqual([ul.scrollTop, el('#tg-chat-n').hidden, el('#tg-pill').hidden], [900, true, true]);
  // 위로 올려 읽는 중에 내 글 · 보는 사람 글 2개 → 읽지 않은 2(내 글은 안 셈) · 알약 · 「새 글 2개 ↓」 · 붙잡지 않음
  Object.assign(ul, { scrollTop: 50 });
  run(`globalThis.__reply = { views: [], chat: [{ n: 2, who: 'owner', text: '내 글', at: 1 }, { n: 3, who: { name: 'B' }, text: '셋', at: 1 }, { n: 4, who: { name: 'B' }, text: '둘이에요', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  assert.deepEqual(ul.children[0].children.map((c) => c.textContent), ['B', '14:07', '하나']);
  assert.deepEqual([ul.children[1].children[0].className, ul.children[1].children[0].textContent], ['own', '공유한 사람 ✓']);
  assert.equal(ul.scrollTop, 50);
  assert.deepEqual([el('#tg-chat-n').hidden, el('#tg-chat-n').textContent, el('#tg-chat-new').textContent], [false, '2', '새 글 2개 ↓']);
  assert.deepEqual([el('#tg-pill').hidden, el('#tg-pill-t').textContent, el('#tg-pill-n').textContent], [false, 'B: 둘이에요', '2']);
  assert.equal(el('#tg-chat-empty').hidden, true);
  // 맨 아래까지 내리면 읽음 → 숫자 · 알약 사라짐
  Object.assign(ul, { scrollTop: 600 });
  ul.on.scroll();
  assert.deepEqual([el('#tg-chat-n').hidden, el('#tg-pill').hidden], [true, true]);
  // 접기(기억) → 새 글은 읽지 않은 채 · 알약 누르면 펼치고 입력 칸 초점 · 읽음
  el('#tg-chat-head').on.click();
  assert.equal(run('pref.chatFolded'), true);
  assert.equal(bodyCls.has('tg-folded'), true);
  run(`globalThis.__reply = { views: [], chat: [{ n: 5, who: { name: 'C' }, text: '접힌 동안', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  assert.deepEqual([el('#tg-chat-n').textContent, el('#tg-pill').hidden, el('#tg-pill-t').textContent], ['1', false, 'C: 접힌 동안']);
  let focused = false;
  el('#tg-chat-in').focus = () => { focused = true; };
  Object.assign(ul, { scrollHeight: 900, clientHeight: 300 });
  el('#tg-pill').on.click();
  assert.deepEqual([run('pref.chatFolded'), focused, el('#tg-pill').hidden, el('#tg-chat-n').hidden], [false, true, true, true]);
  // 다른 탭에 있으면 맨 아래여도 읽지 않음
  run('document.hidden = true;');
  run(`globalThis.__reply = { views: [], chat: [{ n: 6, who: { name: 'C' }, text: '탭 밖', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  assert.equal(el('#tg-chat-n').textContent, '1');
  run('document.hidden = false;');
  // 높이: 위 경계 끌기(위로 100) → 저장 · ↓ 키 24
  let mv, up;
  run('addEventListener = (k, f) => { globalThis.__h = globalThis.__h || {}; globalThis.__h[k] = f; }; removeEventListener = () => {};');
  el('#tg-chat-grip').on.pointerdown({ clientY: 500, preventDefault() {} });
  mv = run('globalThis.__h.pointermove'); up = run('globalThis.__h.pointerup');
  mv({ clientY: 400 }); up({ clientY: 400 });
  assert.deepEqual([run('pref.chatH'), bodyVars['--tgh']], [476, '476px']);
  el('#tg-chat-grip').on.keydown({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(run('pref.chatH'), 452);
  el('#tg-chat-grip').on.pointerdown({ clientY: 500, preventDefault() {} });
  run('globalThis.__h.pointerup')({ clientY: -2000 });
  assert.equal(run('pref.chatH'), 780); // 칸 높이 - 160 까지
  // 남은 글자 · Enter(폼 submit)
  el('#tg-chat-in').value = 'abc';
  el('#tg-chat-in').on.input();
  assert.equal(el('#tg-chat-left').textContent, '117');
  await el('#tg-chat-form').on.submit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(globalThis.__posts.find((p) => p.path === '/api/share/chat'))`)).body, { text: 'abc' });
  assert.deepEqual([el('#tg-chat-in').value, el('#tg-chat-left').textContent], ['', '120']);
});

test('공유가 바뀌면(앞 공유의 글이 남던 버그) 글 · cs · 읽지 않은 수 · 알약을 모두 비우고 새 공유는 cs 0 부터 묻는다 · 공유가 꺼져도 비움', async () => {
  live();
  run(`document.hidden = false; pref.chatFolded = true; share.startedAt = 1000; globalThis.__reply = { views: [{ who: { name: 'B' }, s: 'claude:a' }], chat: [{ n: 1, who: { name: 'B' }, text: '앞 공유 글', at: 1 }, { n: 2, who: { name: 'B' }, text: '또', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  await run('tgTick()');
  assert.equal(JSON.parse(run('JSON.stringify(globalThis.__posts.at(-1).body)')).cs, 2);
  assert.equal(el('#tg-chat-list').children.length, 2);
  // 새 공유(startedAt 다름) — 서버는 새 표라 글 번호가 1 부터
  run(`share.startedAt = 2000; globalThis.__reply = { views: [], chat: [], chatOn: true }; globalThis.__posts = [];`);
  await run('tgTick()');
  await run('tgTick()');
  assert.equal(el('#tg-chat-list').children.length, 0);
  assert.deepEqual([el('#tg-chat-n').hidden, el('#tg-pill').hidden, el('#tg-chat-empty').hidden], [true, true, false]);
  assert.equal(JSON.parse(run('JSON.stringify(globalThis.__posts.at(-1).body)')).cs, 0); // 앞 공유의 cs(2)를 들고 가지 않음
  // 공유가 꺼지면 섹션 · 글 · 알약 거둠
  run(`globalThis.__reply = { views: [], chat: [{ n: 1, who: { name: 'D' }, text: '새 공유 첫 글', at: 1 }], chatOn: true };`);
  await run('tgTick()');
  assert.equal(el('#tg-chat-list').children.length, 1);
  run(`share = { on: false };`);
  await run('tgTick()');
  assert.deepEqual([el('#tg-chat').hidden, el('#tg-chat-list').children.length, el('#tg-pill').hidden, run('tgChatCs()')], [true, 0, true, 0]);
  assert.equal(bodyCls.has('tg-on'), false);
});
