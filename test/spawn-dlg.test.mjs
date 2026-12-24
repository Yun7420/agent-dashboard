// 「새 작업」 창(public/js/12-panel.js): 닫히면(취소 · × · Esc · 실행 뒤) 칸을 다 비운다 — 다시 열면 지난 값이 남던 것(12-11)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront } from './_helpers/vm.mjs';

const FIELDS = ['#sp-cwd', '#sp-name', '#sp-model', '#sp-prompt'];
function load() {
  const els = {};
  const el = (sel) => (els[sel] ??= { sel, value: '', innerHTML: '', on: {}, addEventListener(type, fn) { this.on[type] = fn; }, close() { this.on.close?.(); }, focus() {}, setAttribute() {}, querySelectorAll: () => [], reset() { for (const f of FIELDS) el(f).value = ''; } });
  const sent = [];
  const { run } = loadFront(['00-md.js', '01-core.js'], {
    window: {}, document: { querySelector: el, hidden: true, addEventListener() {} },
    localStorage: { getItem: () => JSON.stringify({ lang: 'ko' }), setItem() {} }, setInterval() {}, setTimeout() {}, clearTimeout() {},
    fetch: (path, opts) => { sent.push([path, JSON.parse(opts.body)]); return Promise.resolve({ status: 200, ok: true, text: async () => JSON.stringify({ key: 'claude:new' }) }); },
  });
  run('function toast() {}; function fillModels() {}; function openModal() {}; state = { sessions: [] };');
  run(fs.readFileSync(new URL('../public/js/12-panel.js', import.meta.url), 'utf8').match(/\/\/ 새 세션\n[\s\S]*?let pendingSelect = null;\n/)[0]); // 12-panel 의 새 세션 구역만
  const fill = () => { for (const f of FIELDS) el(f).value = `값 ${f}`; };
  const values = () => FIELDS.map((f) => el(f).value);
  return { el, run, sent, fill, values };
}

test('취소 · × · Esc(모두 close)로 닫으면 칸이 빈다', () => {
  const { el, fill, values } = load();
  fill();
  el('#spawn-dlg').close();
  assert.deepEqual(values(), ['', '', '', '']);
});

test('실행 뒤에도 폴더 · 모델까지 다 빈다(보낸 값은 그대로)', async () => {
  const { el, fill, values, sent } = load();
  fill();
  await el('#spawn-form').on.submit({ submitter: { value: 'ok' }, preventDefault() {} });
  assert.deepEqual(sent[0], ['/api/cmd/spawn', { cwd: '값 #sp-cwd', name: '값 #sp-name', model: '값 #sp-model', prompt: '값 #sp-prompt' }]);
  assert.deepEqual(values(), ['', '', '', '']);
});

test('터미널을 고르면 폴더만 보낸다 — 앞서 쓴 이름 · 모델 · 첫 프롬프트는 숨기고 보내지 않는다 · 만든 key 를 알려 준다', async () => {
  const { el, run, fill, sent } = load();
  run("var got = []; openSpawn({ kind: 'term', cwd: '/w/a', made: (k) => got.push(k) })");
  assert.deepEqual([el('#sp-cwd').value, el('#sp-agent').hidden, el('#sp-t').textContent], ['/w/a', true, '새 터미널']);
  fill();
  await el('#spawn-form').on.submit({ submitter: { value: 'ok' }, preventDefault() {} });
  assert.deepEqual(sent[0], ['/api/cmd/spawn', { kind: 'term', cwd: '값 #sp-cwd' }]);
  assert.deepEqual([run('got.join()'), run('pendingSelect')], ['claude:new', 'claude:new']);
  run('openSpawn()'); // 다시 열면 늘 Claude Code 부터
  assert.deepEqual([el('#sp-cwd').value, el('#sp-agent').hidden, el('#sp-t').textContent], ['', false, '새 작업']);
});

test('종료 확인: 터미널은 돌던 명령도 꺼진다고, 터미널 안의 claude 는 claude 만 끝난다고 알린다', () => {
  const { el, run } = load();
  const src = fs.readFileSync(new URL('../public/js/12-panel.js', import.meta.url), 'utf8');
  run(fs.readFileSync(new URL('../public/js/02-kinds.js', import.meta.url), 'utf8'));
  run(`var closing = null; ${src.match(/function askClose\(key\) \{[\s\S]*?\n\}\n/)[0]}`);
  const body = (s) => { run(`state = { tools: [{ id: 'claude', label: 'Claude Code' }], sessions: [${JSON.stringify({ key: 'k', id: 'abc', title: 'T', tmux: {}, ...s })}] }; askClose('k')`); return el('#cl-body').innerHTML; };
  const shell = body({ tool: 'term', status: 'working', term: { id: 'x' } });
  assert.match(shell, /안에서 명령이 돌고 있어요.*돌던 명령도 함께 꺼지고/s);
  assert.doesNotMatch(shell, /\/exit|--resume/);
  assert.doesNotMatch(body({ tool: 'term', status: 'idle', term: { id: 'x' } }), /돌고 있어요/);
  assert.match(body({ tool: 'claude', status: 'idle', term: { id: 'x' } }), /^<b>Claude Code 만 끝나요.*터미널은 그대로 남아요.*\/exit/s);
  assert.doesNotMatch(body({ tool: 'claude', status: 'idle' }), /그대로 남아요/);
});
