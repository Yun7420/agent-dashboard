// 새 세션에 넣지 못한 첫 메시지(서버 state.firstPrompts → 12-panel.js restoreFirstPrompts): 세션이 떠 있든 닫혔든 「새 작업」 창 첫 메시지 칸으로 · 한 번만 · 받았다고 알림
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront, browserStub, readFront } from './_helpers/vm.mjs';

test('restoreFirstPrompts: 새 작업 칸에 글 · 알림은 길게 · 한 번만 · ack 보냄', async () => {
  const sp = { value: '' }, sent = [];
  const { run } = loadFront(['00-md.js', '01-core.js'], browserStub({ document: { querySelector: (s) => (s === '#sp-prompt' ? sp : null), addEventListener() {} }, fetch: async (p, o) => { sent.push([p, JSON.parse(o.body).key]); return { status: 200, ok: true, text: async () => 'ok' }; } }));
  run('var log = []; toast = (text, ms) => log.push([text, ms]);');
  run(readFront('12-panel.js').match(/const fpSeen[\s\S]*?\n}\n/)[0]); // 12-panel 의 그 함수만
  const restore = run('restoreFirstPrompts'), list = [{ key: 'claude:a', title: '일', text: '첫 메시지' }];
  restore(list);
  restore(list); // 다음 틱에 또 와도 한 번만
  await new Promise((r) => setImmediate(r));
  assert.equal(sp.value, '첫 메시지');
  assert.deepEqual(JSON.parse(run('JSON.stringify(log)')), [['[일] 첫 메시지를 넣지 못했어요 — 쓴 글은 「새 작업」 창에 돌려놨어요', 10000]]);
  assert.deepEqual(sent, [['/api/cmd/first-prompt-ack', 'claude:a']]);
});

test('음성 입력은 없앴다(간추리기 B3) · 0.1.37 이 남긴 저장값도 지운다', () => {
  assert.doesNotMatch(fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'), /id="mic|SpeechRecognition/);
  const { run } = loadFront(['00-prefs.js'], { localStorage: { getItem: () => JSON.stringify({ micNoticeOk: true, opened: { 'claude:a': 1 } }), setItem() {} } });
  assert.equal(run('JSON.stringify(pref)'), '{}');
});
