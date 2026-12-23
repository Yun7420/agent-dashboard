// 읽기 창 다시 그리기(12-panel.js renderHistory): 새 요청 · 이전 기록 더 보기마다 통째로 다시 그린다. 화면 밖 항목은 어림 높이(04-read.css content-visibility)라
// 그 전 높이를 넘겨주지 않으면 긴 답에서 보던 자리가 수십 개 밖으로 튀었다(실측 #194 → #141)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const el = (sel) => (els[sel] ??= { innerHTML: '', dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, querySelectorAll: () => [] });
const { run } = loadFront(['00-md.js', '01-core.js', '06-history.js', '12-panel.js'], {
  window: { addEventListener() {} }, document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, hidden: true },
  localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout: () => 0, clearTimeout() {}, asideW: () => 0,
});
const LONG = Array.from({ length: 60 }, (_, i) => `줄 ${i}`).join('\n');
run(`selected = 'claude:a'; Object.assign(hist, { key: 'claude:a', q: '', items: ${JSON.stringify([{ n: 2, at: 0, prompt: LONG, reply: LONG }, { n: 1, at: 0, prompt: '짧게', reply: '네' }])}, total: 2, next: null })`);

test('긴 요청 · 답을 접지 않고 전체로 · 도구 수 꼬리표 없음', () => {
  run('renderHistory()');
  const html = el('#log-list').innerHTML;
  assert.equal(html.split('줄 59').length - 1, 2);
  assert.ok(!/<button|class="tools"|fold/.test(html));
});

test('다시 그릴 때 이미 그린 항목은 그 전 높이를 넘겨받고, 처음 그리는 항목은 어림값', () => {
  el('#log-list').querySelectorAll = () => [{ dataset: { n: '2' }, offsetHeight: 5230 }];
  run('renderHistory()');
  const html = el('#log-list').innerHTML;
  assert.match(html, /data-n="2" style="--h:5230px"/);
  assert.match(html, /data-n="1">/);
});
