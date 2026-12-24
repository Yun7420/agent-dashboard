// ⋯ → 세션 정보(public/js/06-history.js 의 renderInfo): 다른 곳에 이미 나오는 것은 넣지 않는다. 대화 창은 조직도 카드의 막대 하나로 보여 준다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadFront } from './_helpers/vm.mjs';

test('세션 정보: 폴더 · 세션 번호 · PID · 실행 시간 · 기록 크기만 — 도구 · 모델 · 상태 · CPU · 대화 창은 없음', () => {
  const els = {};
  const el = (q) => (els[q] ??= { hidden: false, innerHTML: '', dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {} });
  const { run } = loadFront(['00-md.js', '01-core.js', '02-load.js', '02-lock.js', '06-history.js'], { window: { addEventListener() {} }, document: { querySelector: el, hidden: true, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout: (fn) => fn(), clearTimeout() {} });
  const s = { key: 'a', id: '0123456789ab', tool: 'claude', title: 'T', cwd: '/w/<a>', status: 'working', waitingFor: '질문', model: 'claude-opus-5-6', tmux: { target: '%1', session: 'dash-t-ab12' }, pid: 42, startedAt: new Date(Date.now() - 65 * 60000).toISOString(), ide: true, sizeMB: 3.2, load: { cpu: 6, mem: 317 * 2 ** 20, kids: 0 }, context: { used: 300000, window: 1000000, percent: 30 } };
  run(`state = { sessions: [${JSON.stringify(s)}] }; selected = 'a'; renderInfo();`);
  assert.equal(els['#d-meta-info'].innerHTML.replace(/<[^>]*>/g, '|').replace(/\|+/g, '|'), '|/w/&lt;a&gt;|세션 01234567|PID 42|실행 1h 5m|기록 3.2MB|다른 터미널에서 보기|tmux attach -t dash-t-ab12|');
  assert.equal(els['#rv-load'].innerHTML.replace(/<[^>]*>/g, ''), 'CPU 6% · 메모리 317MB'); // CPU · 메모리는 창 머리에
  run(`state = { sessions: [${JSON.stringify({ ...s, key: 'term:x', tool: 'term' })}] }; selected = 'term:x'; renderInfo();`); // 일반 터미널은 세션 번호 · 기록이 없다
  assert.equal(els['#d-meta-info'].innerHTML.replace(/<[^>]*>/g, '|').replace(/\|+/g, '|'), '|/w/&lt;a&gt;|PID 42|실행 1h 5m|다른 터미널에서 보기|tmux attach -t dash-t-ab12|');
  for (const tmux of [null, { locked: true }]) { // tmux 밖 · 잠긴 세션(서버가 이름을 뺀다)에는 줄 자체가 없다
    run(`state = { sessions: [${JSON.stringify({ ...s, tmux })}] }; selected = 'a'; renderInfo();`);
    assert.doesNotMatch(els['#d-meta-info'].innerHTML, /attach/);
  }
});

test('다른 터미널에서 보기: 붙여 넣으면 그대로 되는 명령 — 따로 정한 tmux 서버 · 셸이 풀어 읽는 글자 · tmux 가 이름으로 안 읽는 첫 글자', () => {
  const { run } = loadFront(['00-md.js', '06-history.js'], { document: { addEventListener() {} } });
  const cmd = (session, target = '%5') => run(`attachCommand(${JSON.stringify({ target, session })})`);
  assert.equal(cmd('dash-web-ab12'), 'tmux attach -t dash-web-ab12');
  assert.equal(cmd('web', '/tmp/tmux-501/work\t%5'), 'tmux -S /tmp/tmux-501/work attach -t web');
  assert.equal(cmd('웹 화면', "/tmp/my dir/it's\t%5"), "tmux -S '/tmp/my dir/it'\\''s' attach -t '웹 화면'");
  for (const [name, to] of [['a$HOME `id` "b" \\\\ !x', null], ["it's; rm", null], ['a*b', null], ['=eq', '==eq'], ['~', '=~'], ['-dash', '=-dash'], ['%pc', '=%pc'], ['$x', '%5']]) {
    const args = execFileSync('/bin/sh', ['-c', cmd(name).replace(/^tmux/, "printf '%s\\n'")], { encoding: 'utf8' }); // 셸이 푼 결과가 그대로여야 한다
    assert.equal(args, `attach\n-t\n${to ?? name}\n`);
  }
});

test('대화 창 줄은 없다 — 화면 · 모양 · 좁을 때 규칙 어디에도(추이 띠 · /api/trend 도 없음)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(!/ctx-line|cl-bar|cl-pct|ctx-strip/.test(html));
  const dir = (d) => fs.readdirSync(new URL(d, import.meta.url)).map((f) => fs.readFileSync(new URL(`${d}${f}`, import.meta.url), 'utf8')).join('\n');
  const js = dir('../public/js/'), css = dir('../public/css/');
  assert.ok(!/renderCtxLine|#ctx-line|\/api\/trend/.test(js));
  assert.ok(!/\.ctx-line|\.cl-bar/.test(css));
});
