// 펼친 글이 다시 그려도 열린 채로(사용자 제보 12-17): 기록 탭은 새 요청 · 답 끝남마다 통째로 다시 그린다(17-live → reloadLog → renderHistory).
// 펼침을 DOM class 에만 두면 그때 처음(닫힘)으로 돌아갔다 → 펼친 것의 id(요청 번호)를 기억했다가 그릴 때 되살린다(06-history.js openFolds, 화면이 떠 있는 동안만)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, readFront } from './_helpers/vm.mjs';

const els = {}, docOn = [];
const el = (sel) => (els[sel] ??= { sel, innerHTML: '', dataset: {}, style: {}, on: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener(ev, fn) { if (ev === 'click') this.on.push(fn); }, querySelectorAll: () => [] });
const { run } = loadFront(['00-md.js', '01-core.js', '06-history.js', '12-panel.js'], {
  window: { addEventListener() {} }, document: { querySelector: el, querySelectorAll: () => [], addEventListener: (ev, fn) => ev === 'click' && docOn.push(fn), hidden: true },
  localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout: () => 0, clearTimeout() {}, asideW: () => 0,
});
const LONG = Array.from({ length: 9 }, (_, i) => `줄 ${i}`).join('\n');
run(`drawerTab = 'log'; selected = 'claude:a'; Object.assign(hist, { key: 'claude:a', q: '', items: ${JSON.stringify([{ n: 2, at: 0, tools: 1, prompt: LONG, reply: LONG }, { n: 1, at: 0, tools: 0, prompt: LONG, reply: LONG }])}, total: 2, next: null })`);
const html = () => el('#log-list').innerHTML;
// 누른 단추 · 그 글 상자를 흉내(펼치기 처리기는 DOM 에서 상자를 찾아 class 를 바꾼다)
const box = (id) => { const cls = new Set(html().match(new RegExp(`class="([^"]*)" data-fold="${id}"`))[1].split(' ')); return { dataset: { fold: id }, classList: { toggle: (c) => (cls.has(c) ? (cls.delete(c), false) : (cls.add(c), true)) } }; };
const press = (id) => {
  const b = { textContent: '', previousElementSibling: box(id) }, ask = { querySelector: () => b.previousElementSibling };
  const hit = id.startsWith('p') ? { '.ask-more': b, '.ask': ask } : { '.more:not(#hist-more):not(.ask-more)': b };
  b.closest = (q) => hit[q] ?? null;
  for (const f of [...docOn, ...el('#log-list').on]) f({ target: { id: '', closest: b.closest } });
};
const opened = (id) => !new RegExp(`class="[^"]*closed[^"]*" data-fold="${id}"`).test(html()) && html().includes(`data-fold="${id}"`);

test('기록 탭: 펼친 요청 · 답은 다시 그려도 열린 채(단추 글도 「접기」) · 안 펼친 것은 닫힌 채', () => {
  run('renderHistory()');
  assert.ok(!opened('p2') && !opened('r1'));
  press('p2'); press('r1');
  run('renderHistory()'); // 새 요청 · 답 끝남 때와 같은 다시 그리기
  assert.ok(opened('p2'), '펼친 요청');
  assert.ok(opened('r1'), '펼친 답');
  assert.ok(!opened('r2') && !opened('p1'), '안 펼친 것');
  assert.match(html(), new RegExp(`data-fold="r1">[\\s\\S]*?</div><button class="more" type="button">접기 ▴`));
  press('p2'); run('renderHistory()');
  assert.ok(!opened('p2'), '다시 접으면 접힌 채');
});

test('세션을 바꾸면 비운다(요청 번호는 세션마다 따로) · id 없는 말풍선(지금 탭)은 전처럼 닫혀서 시작', () => {
  assert.match(readFront('06-history.js'), /if \(key !== lastSelected\) \{[^}]*openFolds\.clear\(\);/);
  assert.match(run('askBubble')(LONG, null), /class="ask-p md fold closed">/);
});
