// 다시 그리기 줄이기(화면 파일을 node:vm 으로): 같은 HTML 이면 DOM 을 건드리지 않음(01-core.js 의 setHtml)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

test('setHtml: 같은 HTML 이면 innerHTML 을 다시 넣지 않고(false), DOM 속성에 HTML 을 남기지 않는다 · forget 뒤엔 다시', () => {
  const { run } = loadFront(['01-core.js'], browserStub());
  let writes = 0;
  const el = { dataset: {}, set innerHTML(v) { writes++; this._h = v; }, get innerHTML() { return this._h; } };
  const setHtml = run('setHtml'), forget = run('forget');
  assert.equal(setHtml(el, '<b>a</b>'), true);
  for (let i = 0; i < 5; i++) assert.equal(setHtml(el, '<b>a</b>'), false);
  assert.equal(writes, 1);
  assert.deepEqual(el.dataset, {});
  forget(el);
  assert.equal(setHtml(el, '<b>a</b>'), true);
  assert.equal(setHtml(el, '<b>b</b>'), true);
  assert.equal(writes, 3);
});

test('홈 줄이기 · esc · 검색 강조: 맥 · 리눅스 홈, 옆 폴더는 그대로, \' 도 바꾸고, 강조는 원문 길이 그대로', () => {
  const els = {};
  const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, style: {}, dataset: {} });
  const { run } = loadFront(['00-md.js', '01-core.js', '18-search.js'], browserStub({ document: { querySelector: (s) => (els[s] ??= el()), addEventListener() {} } }));
  const tilde = run('tilde'), esc = run('esc'), mark = run('mark');
  assert.equal(tilde('/Users/me/work/a.ts', '/Users/me'), '~/work/a.ts');
  assert.equal(tilde('/home/me/work/a.ts', '/home/me'), '~/work/a.ts'); // 리눅스
  assert.equal(tilde('/Users/me', '/Users/me'), '~');
  assert.equal(tilde('/Users/me-other/a.ts', '/Users/me'), '/Users/me-other/a.ts'); // 옆 폴더
  assert.equal(tilde('/Users/me/a.ts', undefined), '/Users/me/a.ts'); // 홈을 모르면 그대로
  assert.equal(esc(`<a href='x'>"&"</a>`), '&lt;a href=&#39;x&#39;&gt;&quot;&amp;&quot;&lt;/a&gt;');
  assert.equal(mark('Tom & JERRY', 'jerry'), 'Tom &amp; <mark>JERRY</mark>');
  assert.equal(mark('a & b', '& b'), 'a <mark>&amp; b</mark>');
  assert.equal(mark('İstanbul 여행', '여행'), 'İstanbul <mark>여행</mark>'); // 소문자로 바꾸면 길이가 바뀌는 글자 뒤에서도 정확히
  assert.equal(mark('<b>x</b>', 'zz'), '&lt;b&gt;x&lt;/b&gt;');
  assert.equal(mark('a.b', '.'), 'a<mark>.</mark>b'); // 정규식 글자도 글자 그대로
});

test('빈 상태: 한 줄 안내 + 할 일 하나(「+ 새 작업」 단추는 data-new-session · 이름은 aria-label 「새 작업 — 에이전트 실행」 으로 머리 단추와 같은 창) · 할 일이 없으면 안내만', () => {
  const { run } = loadFront(['00-md.js', '01-core.js'], browserStub());
  assert.equal(run('emptyLine')('없음'), '<div class="empty-line"><span>없음</span></div>');
  const html = run('emptyLine')('떠 있는 세션이 없어요', run('newSessionBtn')());
  assert.match(html, /^<div class="empty-line"><span>떠 있는 세션이 없어요<\/span><button type="button" class="primary" data-new-session aria-label="새 작업 — 에이전트 실행" title="새 작업 — 에이전트 실행">\+ 새 작업<\/button><\/div>$/);
});
