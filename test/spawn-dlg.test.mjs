// 「새 작업」 창(public/js/12-panel.js): 닫히면(취소 · × · Esc · 실행 뒤) 칸을 다 비운다 — 다시 열면 지난 값이 남던 것(12-11)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront } from './_helpers/vm.mjs';

const FIELDS = ['#sp-cwd', '#sp-name', '#sp-model', '#sp-prompt'];
function load() {
  const els = {};
  const el = (sel) => (els[sel] ??= { sel, value: '', innerHTML: '', on: {}, addEventListener(type, fn) { this.on[type] = fn; }, close() { this.on.close?.(); }, reset() { for (const f of FIELDS) el(f).value = ''; } });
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
