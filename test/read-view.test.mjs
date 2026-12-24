// 읽기 창(#read-view): 터미널로 열 수 없는 세션 · 검색 결과의 대화 기록. 입력 칸 없음 — 열고 닫는 차례(public/js/06-history.js select · 12-panel.js closeRead)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront } from './_helpers/vm.mjs';

const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));

function load(sessions) {
  const els = {}, did = [], body = {};
  const el = (q) => (els[q] ??= { q, hidden: true, open: false, value: '', innerHTML: '', textContent: '', dataset: {}, style: {}, on: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener(ev, f) { this.on[ev] = f; }, close() { this.open = false; did.push('close'); }, focus() {}, setAttribute() {}, append() {}, prepend(...v) { for (const c of v) c.parentElement = this; }, before(...v) { for (const c of v) c.parentElement = body; }, parentElement: null });
  const document = { querySelector: (q) => (q.startsWith('.card') || q.includes('.show') || q.includes('data-key') ? null : el(q)), querySelectorAll: () => [], addEventListener() {}, hidden: true, body };
  const front = loadFront(['00-md.js', '01-core.js', '02-lock.js', '04-list.js', '06-history.js', '12-panel.js'], { window: { addEventListener() {}, dispatchEvent: (e) => did.push(['open-session', e.detail]) }, CustomEvent: class { constructor(n, o) { this.detail = o.detail; } }, document, asideW: () => 0, setInterval() {}, setTimeout: () => 0, clearTimeout() {}, localStorage: { getItem: () => null, setItem() {} } });
  Object.assign(front.ctx, { __s: sessions });
  front.run(`state = { sessions: __s }; renderList = renderGraph = renderInfo = renderHistory = () => {}; asked = []; fetch = async (u) => { asked.push(String(u)); const r = { items: [], total: 0, nextOffset: null }; return { ok: true, status: 200, json: async () => r, text: async () => JSON.stringify(r) }; }; openModal = (d) => { d.open = true; };`);
  return { ...front, els, did, body };
}

test('창 안에는 글을 쓰는 칸이 이름 바꾸기뿐 — 채팅 입력 · 첨부 · 승인 단추 없음, ⋯ 메뉴는 문서에 하나', () => {
  const html = read('index.html'), dlg = html.match(/<dialog id="read-view"[\s\S]*?<\/dialog>/)[0];
  assert.deepEqual([...dlg.matchAll(/<(?:input|textarea|select)[^>]*id="([^"]+)"/g)].map((m) => m[1]).sort(), ['d-name']);
  assert.doesNotMatch(dlg, /composer|approve|attach/);
  assert.equal(html.match(/id="more-menu"/g).length, 1);
  assert.match(dlg, /id="more-menu"[\s\S]*data-close-modal/); // ✕ 는 맨 뒤
});

test('열기: 그 세션 제목 · 상태 · 까닭, 검색 결과면 상태 자리에 검색어 — 다시 카드로 열면 전체 기록(앞 검색어가 남지 않음)', async () => {
  const { run, els } = load([{ key: 'c:a', id: 'a', tool: 'claude', title: 'A', status: 'ended', reopen: true, tmux: null }]);
  await run("select('c:a', '찾는 말')");
  assert.deepEqual([els['#read-view'].open, els['#rv-t'].textContent, els['#rv-note'].textContent, els['#view-note'].hidden, run('selected')], [true, 'A', '“찾는 말” 검색 결과', false, 'c:a']);
  assert.match(run('asked.at(-1)'), /&q=%EC/);
  run('closeRead()');
  await run("select('c:a')");
  assert.equal(els['#rv-note'].textContent, '종료');
  assert.doesNotMatch(run('asked.at(-1)'), /&q=/);
});

test('닫기: 고른 세션을 비운다 · 늦게 온 닫힘 소식은 그 사이 다시 연 창을 닫지 않는다', async () => {
  const { run, els } = load([{ key: 'c:a', id: 'a', tool: 'claude', title: 'A', status: 'idle', tmux: null }]);
  await run("select('c:a')");
  els['#read-view'].on.close(); // 아직 열려 있음(다시 연 뒤 온 소식)
  assert.equal(run('selected'), 'c:a');
  els['#read-view'].open = false; els['#read-view'].on.close();
  assert.equal(run('selected'), null);
});

test('읽던 끝난 세션이 tmux 로 다시 열리면 터미널로 바꾼다 — 검색 결과로 연 떠 있는 세션은 읽기 창 그대로', async () => {
  const { run, did, ctx } = load([{ key: 'c:a', id: 'a', tool: 'claude', title: 'A', status: 'ended', reopen: true, tmux: null }]);
  await run("select('c:a')");
  Object.assign(ctx.__s[0], { status: 'idle', tmux: { target: '%1' } });
  run('renderRead(state.sessions[0])');
  assert.deepEqual(plain(did), [['open-session', 'c:a']]);
  const live = load([{ key: 'c:b', id: 'b', tool: 'claude', title: 'B', status: 'idle', tmux: { target: '%2' } }]);
  await live.run("select('c:b', '말')"); live.run('renderRead(state.sessions[0])');
  assert.deepEqual(plain(live.did), []);
});

test('왼쪽 목록: 읽기 창이 열리면(카드 · 검색 결과 모두 select) 그 안으로, 닫으면 초점이 가기 전에 제자리로 — 좁은 화면은 그대로', async () => {
  const { run, els, body } = load([{ key: 'c:a', id: 'a', tool: 'claude', title: 'A', status: 'ended', tmux: null }, { key: 'c:b', id: 'b', tool: 'claude', title: 'B', status: 'idle', tmux: null }]);
  const at = () => [els['#aside'].parentElement, els['#aside-fold'].parentElement], inside = () => at().every((p) => p === els['#read-view']), home = () => at().every((p) => p === body);
  await run("select('c:a')");
  assert.ok(inside());
  await run("select('c:b', '말')");
  assert.ok(inside());
  run('closeRead()');
  assert.ok(home());
  await run("select('c:a')");
  els['#read-view'].open = false; els['#read-view'].on.close(); // ✕ · Esc · 바깥 누름
  assert.ok(home());
  assert.match(read('js/12-panel.js'), /\$\('#read-view'\)\.addEventListener\('close', .*, true\);/); // 잡기 단계 — 01-core.js 가 초점을 옮기기 전
  run('narrowScreen.matches = true');
  await run("select('c:a')");
  assert.ok(home());
});
