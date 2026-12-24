// 종료 탭의 오래된 세션(public/js/04-list.js): 24시간 카드 아래에 겹치지 않게 잇기 · 숨기기 · 잠긴 이름 · 언제 묻나 — 와 다시 뜨면 숨김 풀기(16-restore.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

function load({ older = [], tab = 'ended', fail = false } = {}) {
  const els = {}, asked = [], body = new Set(), store = {};
  const el = (q) => (els[q] ??= { innerHTML: '', on: {}, addEventListener(ev, f) { this.on[ev] = f; }, setAttribute() {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, dataset: {}, style: {}, querySelectorAll: () => [] });
  const { run, ctx } = loadFront(['00-md.js', '01-core.js', '02-kinds.js', '02-lock.js', '02-load.js', '04-list.js', '12-panel.js', '13-controls.js', '16-restore.js'], {
    window: { addEventListener() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), setInterval() {}, setTimeout() {},
    localStorage: { getItem: () => JSON.stringify({ listTab: tab }), setItem(k, v) { store[k] = v; } }, asideW: () => 296, foldLabel() {}, renderGraph() {},
    document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: (c) => body.has(c) } } },
  });
  ctx.ask = async (p) => { asked.push(p); if (fail) throw new Error('<x>'); return JSON.stringify(older); };
  run("api = ask; toast = () => {}; render = renderList; view.init = true; state = { sessions: [{ key: 'claude:a', id: 'a', tool: 'claude', title: 'A', project: 'p', status: 'ended', reopen: true }, { key: 'codex:x', id: 'x', tool: 'codex', title: 'X', project: 'p', status: 'ended' }], tools: [] }");
  return { run, els, asked, body, store, list: () => els['#list'].innerHTML, show: async () => { run('renderList()'); await new Promise((r) => setImmediate(r)); return els['#list'].innerHTML; } };
}
const old = (id, more) => ({ id, title: id.toUpperCase(), cwd: `/w/${id}`, lastSeen: 1, ...more });
const cards = (html) => [...html.matchAll(/<div class="card [^"]*"[^>]*data-(key|older)="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);

test('이어 붙이기: 24시간 카드(Codex 포함) 먼저, 그 아래 더 오래된 것 — 겹치는 세션 · 숨긴 세션은 빼고, 탭 숫자는 24시간 것만', async () => {
  const { run, els, show } = load({ older: [old('a'), old('b', { title: '<b>B' }), old('c')] });
  run("pref.hidden = ['claude:c']");
  const html = await show();
  assert.deepEqual(cards(html).sort((x, y) => x.startsWith('older') - y.startsWith('older')), cards(html)); // 오래된 것은 모두 아래
  assert.deepEqual(cards(html).sort(), ['key claude:a', 'key codex:x', 'older claude:b']);
  assert.match(html, /data-reopen="b"/);
  assert.match(html, /&lt;b&gt;B/);
  assert.equal(els['#tab-ended-n'].textContent, 2);
  const row = html.slice(html.indexOf('data-older='));
  assert.doesNotMatch(row, /data-key|tabindex|role="button"/); // 열 기록이 없어 누르는 카드가 아니다
});

test('잠긴 오래된 세션은 「잠긴 세션」 — 이름 · 폴더 없음', async () => {
  const html = await load({ older: [{ id: 'z', lastSeen: 1, locked: true }] }).show(), row = html.slice(html.indexOf('data-older='));
  assert.match(row, /잠긴 세션/);
  assert.doesNotMatch(row, /undefined|null|class="proj"/);
});

test('✕: 이 브라우저의 숨긴 목록에 넣고 그 줄만 사라진다', async () => {
  const { els, show, list, store } = load({ older: [old('b'), old('c')] });
  await show();
  els['#list'].on.click({ target: { closest: (q) => (q === '[data-older-hide]' ? {} : q === '.card' ? { dataset: { older: 'claude:b' } } : null) } });
  assert.deepEqual(cards(list()).filter((c) => c.startsWith('older')), ['older claude:c']);
  assert.deepEqual(JSON.parse(store['agent-deck']).hidden, ['claude:b']);
});

test('묻는 때: 종료 탭이 보일 때 한 번 — 다시 그려도(2초 틱) 묻지 않고, 활성 탭 · 접힌 띠에서는 묻지 않는다 · 다시 연 뒤 · 탭을 다시 열면 한 번 더', async () => {
  const live = load({ tab: 'live' });
  await live.show();
  assert.equal(live.asked.length, 0);
  live.run("setListTab('ended')"); await live.show();
  assert.deepEqual(live.asked, ['/api/recent/list']);
  const v = load(); v.body.add('aside-folded');
  await v.show();
  assert.equal(v.asked.length, 0);
  v.body.delete('aside-folded');
  for (let i = 0; i < 3; i++) await v.show();
  assert.equal(v.asked.length, 1);
  v.run('olderAgain()'); await v.show();
  assert.equal(v.asked.length, 2);
});

test('비면 한 줄(목록을 받은 뒤에), 못 읽으면 까닭 — 24시간 카드는 그대로', async () => {
  const v = load();
  v.run('state.sessions = []; renderList()');
  assert.doesNotMatch(v.list(), /종료된 세션이 없어요/); // 묻는 중
  assert.match(await v.show(), /종료된 세션이 없어요/);
  const bad = await load({ fail: true }).show();
  assert.match(bad, /&lt;x&gt;/);
  assert.equal(cards(bad).length, 2);
});

test('숨긴 세션이 다시 뜨면 숨김을 풀어, 또 닫으면 목록에 보인다(종료 상태인 것은 그대로)', () => {
  const { run } = load();
  run("p = { hidden: ['a', 'b', 'c'] }");
  assert.equal(run("unhideLive(p, [{ key: 'a', status: 'idle' }, { key: 'b', status: 'ended' }])"), true);
  assert.equal(run('p.hidden.join()'), 'b,c');
  assert.equal(run("unhideLive(p, [{ key: 'b', status: 'ended' }])"), false);
});
