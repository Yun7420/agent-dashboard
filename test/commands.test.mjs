import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCommands } from '../lib/commands.mjs';
import { createLock } from '../lib/lock.mjs';
import { createSpawned, findCommand, NO_CLAUDE } from '../lib/spawn.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const UP = tmpDir('ad-cmd-up-'); // 첨부는 실제로 있는 파일만 받는다(링크를 풀어 본다)
fs.mkdirSync(path.join(UP, 'd'));
fs.writeFileSync(path.join(UP, 'd', 'a.png'), 'x');

// 가짜 tmux · 가짜 상태로 실제 모드 명령을 시험한다(실제 세션 · tmux 는 건드리지 않음)
function setup({ sessions = [], hasState = true, screen = '────────\n❯ ', claudeBin = '/fake/bin/claude' } = {}) {
  const calls = [];
  const spawned = createSpawned();
  const tmux = {
    sendText: async (t, x) => calls.push(['text', t, x]),
    sendKey: async (t, k) => calls.push(['key', t, k]),
    capture: async () => { if (screen instanceof Error) throw screen; return screen; },
    newSession: async (o) => { calls.push(['new', o.name, o.command]); return '%9'; },
  };
  const recent = { launchedIds: () => new Set(), noteLaunched: (id) => calls.push(['noted', id]), pick: () => [], markClosed: (id) => calls.push(['closed', id]) };
  const restoreLock = createLock();
  let changed = 0;
  const run = createCommands({
    demo: false, demoRecentRestore: () => '', tmux, claudeBin: () => claudeBin,
    findSession: (k) => sessions.find((s) => s.key === k) ?? null, sessions: () => sessions,
    hasState: () => hasState, liveIdSet: () => new Set(), uploadDir: UP,
    readDefaultModel: () => ({ exists: false, value: null }), restoreDefaultModel: () => calls.push(['restoreModel']),
    enableUsage: () => '켰어요', disableUsage: () => '껐어요', openDir: async () => {},
    recent, restoreLock, restoreSessions: async (e) => e.map((x) => ({ id: x.id, title: 'x', tmuxSession: 't' })), restoreCandidates: () => [],
    spawned, onChanged: () => (changed += 1), lockRenamed: (x, n) => calls.push(['lockRenamed', x.key, n]),
  });
  return { run, calls, restoreLock, spawned, changed: () => changed };
}
const S = (status, tmux = { target: '%1' }) => ({ key: 'claude:a', id: 'a', status, tmux, cwd: os.homedir() });

test('명령 표: 모르는 이름(표 밖 함수 이름 포함)은 404', async () => {
  const { run } = setup();
  for (const a of ['nope', 'constructor', 'toString', '__proto__']) assert.deepEqual(await run(a, {}), [404, '알 수 없는 명령이에요'], a);
});

test('tmux 가 필요한 명령: 세션이 없거나 tmux 밖이면 명령마다 예전 문장으로 409', async () => {
  const { run } = setup({ sessions: [S('idle', null)] });
  assert.deepEqual(await run('send', { key: 'claude:a', text: 'x' }), [409, 'tmux 로 띄운 세션에만 보낼 수 있어요']);
  assert.deepEqual(await run('approve', { key: 'claude:a' }), [409, 'tmux 로 띄운 세션만 여기서 승인할 수 있어요']);
  assert.deepEqual(await run('stop', { key: 'claude:a' }), [409, 'tmux 로 띄운 세션만 여기서 멈출 수 있어요']);
  assert.deepEqual(await run('close', { key: 'claude:a' }), [409, 'tmux 로 띄운 세션만 여기서 닫을 수 있어요']);
  assert.deepEqual(await run('model', { key: 'claude:a', model: 'opus' }), [409, 'tmux 로 띄운 세션만 여기서 모델을 바꿀 수 있어요']);
  // model 은 예전처럼 모델 이름 검사가 tmux 검사보다 먼저
  assert.deepEqual(await run('model', { key: 'claude:a', model: 'gpt' }), [400, '알 수 없는 모델']);
});

test('tmux 가 필요한 명령: 첫 상태를 만들기 전이면 409(tmux 밖) 대신 503(읽는 중), tmux 를 부르지 않는다', async () => {
  const { run, calls } = setup({ sessions: [], hasState: false });
  for (const a of ['send', 'approve', 'stop', 'close']) assert.deepEqual(await run(a, { key: 'claude:a', text: 'x', choice: '1' }), [503, '세션 목록을 읽는 중이에요. 잠시 뒤에 다시 눌러 주세요'], a);
  assert.deepEqual(calls, []);
});

test('send · approve · stop · close · model: 상태 검사 뒤 tmux 에 보낸다', async () => {
  const w = setup({ sessions: [S('waiting')] });
  assert.deepEqual(await w.run('send', { key: 'claude:a', text: 'x' }), [409, '승인을 기다리는 중이라 보내지 않았어요. 먼저 승인/거절하세요']);
  assert.deepEqual(await w.run('approve', { key: 'claude:a', choice: 'esc' }), [200, 'ok']);
  assert.deepEqual(await w.run('approve', { key: 'claude:a', choice: 'x' }), [400, '알 수 없는 선택']);
  assert.deepEqual(w.calls, [['key', '%1', 'Escape']]);
  const i = setup({ sessions: [S('idle')] });
  assert.deepEqual(await i.run('send', { key: 'claude:a', text: '  ' }), [400, '빈 메시지']);
  assert.deepEqual(await i.run('send', { key: 'claude:a', text: 'x', files: [`${UP}-x/a`] }), [400, '잘못된 첨부 경로']);
  assert.deepEqual(await i.run('send', { key: 'claude:a', text: 'x', files: [path.join(UP, 'd', '없는.png')] }), [400, '잘못된 첨부 경로']);
  assert.deepEqual(await i.run('send', { key: 'claude:a', text: 'y'.repeat(20001) }), [400, '메시지가 너무 길어요']);
  assert.deepEqual(await i.run('send', { key: 'claude:a', text: ' 안녕 ', files: [path.join(UP, 'd', 'a.png')] }), [200, 'ok']);
  assert.deepEqual(await i.run('stop', { key: 'claude:a' }), [409, '지금 작업 중이 아니에요']);
  assert.deepEqual(await i.run('close', { key: 'claude:a' }), [200, 'ok']);
  assert.deepEqual(await i.run('model', { key: 'claude:a', model: 'sonnet' }), [200, 'ok']);
  assert.deepEqual(i.calls, [['text', '%1', '안녕'], ['key', '%1', 'Escape'], ['text', '%1', '/exit'], ['closed', 'a'], ['key', '%1', 'Escape'], ['text', '%1', '/model claude-sonnet-5-6'], ['restoreModel']]);
});

test('rename: 줄바꿈 · 제어 · 보이지 않는 서식 문자 · 빈 이름 · 61자는 세션을 찾기 전에 400, tmux 에 아무것도 보내지 않는다', async () => {
  const c = setup({ sessions: [{ ...S('idle'), tool: 'claude' }] });
  const bad = ['', '   ', 'a\nb', 'a\r/exit', 'x\n', '\t탭', 'a\u001b[2J', 'a\u0000', 'a\u007f', 'a\u0085b', 'a\u200bb', 'a\u202eb', 'a\u2028b', 'a\u2029b', 'a\ufeff', 'ㄱ'.repeat(61), 42, null, ['a']];
  for (const name of bad) assert.deepEqual(await c.run('rename', { key: 'claude:a', name }), [400, '쓸 수 없는 이름이에요(빈 이름 · 줄바꿈 · 제어 문자 · 60자 넘음)'], JSON.stringify(name));
  assert.deepEqual(c.calls, []);
});

test('rename: 앞뒤 공백을 자른 이름으로 잠금 항목을 먼저 옮긴 뒤 /rename 을 보낸다 · 60자 · 이모지 · 슬래시는 그대로', async () => {
  const c = setup({ sessions: [{ ...S('working'), tool: 'claude' }] });
  assert.deepEqual(await c.run('rename', { key: 'claude:a', name: '  PV-IMS 매니저  ' }), [200, 'ok']); // 작업 중이어도 보낸다(Claude Code 가 바로 바꿈 — 2.1.323 실측)
  assert.deepEqual(await c.run('rename', { key: 'claude:a', name: '가'.repeat(59) + '🙂' }), [200, 'ok']);
  assert.deepEqual(await c.run('rename', { key: 'claude:a', name: 'a/b /exit' }), [200, 'ok']); // 한 줄 안이라 이름 글자일 뿐
  assert.deepEqual(c.calls.slice(0, 2), [['lockRenamed', 'claude:a', 'PV-IMS 매니저'], ['text', '%1', '/rename PV-IMS 매니저']]);
  assert.equal(c.calls[5][2], '/rename a/b /exit');
  assert.deepEqual(await setup({ sessions: [{ ...S('idle', null), tool: 'claude' }] }).run('rename', { key: 'claude:a', name: 'x' }), [409, 'tmux 로 띄운 세션만 여기서 이름을 바꿀 수 있어요']);
  for (const [st, msg] of [['waiting', '선택 창이 떠 있어요. 먼저 승인/거절하세요'], ['ended', '끝난 세션이에요']]) {
    const w = setup({ sessions: [{ ...S(st), tool: 'claude' }] });
    assert.deepEqual(await w.run('rename', { key: 'claude:a', name: 'x' }), [409, msg]);
    assert.deepEqual(w.calls, []);
  }
  const x = setup({ sessions: [{ ...S('idle'), tool: 'codex' }] });
  assert.deepEqual(await x.run('rename', { key: 'claude:a', name: 'x' }), [409, 'Claude Code 세션만 이름을 바꿀 수 있어요']);
  // 잠긴(이 브라우저가 안 푼) 세션은 이름 검사보다도 먼저 423
  assert.deepEqual(await c.run('rename', { key: 'claude:a', name: 'y' }, { denied: () => true }), [423, '잠긴 세션이에요 — 잠금을 풀어 주세요']);
  assert.equal(c.calls.length, 6);
});

test('복구 · 폴더 열기 · 새 세션 · 사용 한도: 예전 응답 그대로', async () => {
  assert.deepEqual(await setup({ hasState: false }).run('restore', {}), [503, '세션 목록을 읽는 중이에요. 잠시 뒤에 다시 눌러 주세요']);
  assert.deepEqual(await setup({ hasState: false }).run('recent-restore', { ids: [] }), [503, '세션 목록을 읽는 중이에요. 잠시 뒤에 다시 눌러 주세요']);
  const t = setup();
  assert.deepEqual(await t.run('restore', {}), [200, '다시 열 세션이 없어요']);
  assert.equal(t.changed(), 1);
  assert.deepEqual(await t.run('recent-restore', { ids: [] }), [400, '다시 열 세션이 없어요(이미 떠 있거나 목록에 없는 세션)']);
  let release;
  t.restoreLock.run(() => new Promise((r) => (release = r)));
  assert.deepEqual(await t.run('restore', {}), [409, '다시 여는 중이에요. 잠시 뒤에 다시 눌러 주세요']);
  assert.deepEqual(await t.run('recent-restore', { ids: [] }), [409, '다시 여는 중이에요. 잠시 뒤에 다시 눌러 주세요']);
  release();
  assert.deepEqual(await t.run('open-dir', { dir: '/etc' }), [400, '목록에 있는 세션의 폴더만 열 수 있어요']);
  assert.deepEqual(await setup({ sessions: [S('idle')] }).run('open-dir', { dir: os.homedir() }), [200, '~ 를 열었어요']);
  assert.deepEqual(await t.run('spawn', { cwd: '/etc' }), [400, '홈 폴더 아래에 있는 폴더만 열 수 있어요']);
  const [code, json] = await t.run('spawn', { cwd: '~', name: '이름', prompt: '--x' });
  assert.equal(code, 200);
  assert.match(JSON.parse(json).key, /^claude:[0-9a-f-]{36}$/);
  const made = t.calls.findLast((c) => c[0] === 'new');
  assert.ok(!made[2].includes('--x') && !made[2].includes('--')); // 프롬프트는 인자에 없음(ps 에 안 보이게)
  assert.equal(made[2][0], '/fake/bin/claude'); // 대시보드가 찾은 절대 경로(tmux 서버의 PATH 가 달라도 — 호환성 C9)
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(t.calls.findLast((c) => c[0] === 'text'), ['text', '%9', '--x']); // 입력칸이 보여 새 창(%9)에 붙여 넣음
  assert.deepEqual(await t.run('usage-on', {}), [200, '켰어요']);
  assert.deepEqual(await t.run('usage-off', {}), [200, '껐어요']);
});

// 첫 프롬프트를 넣지 못하면(창이 닫힘) 글을 상태용 목록에 돌려주고, 화면이 받았다고 하면(first-prompt-ack) 지운다
test('spawn 첫 프롬프트: 넣으면 기록 없음 · 창이 닫혀 못 넣으면 firstPrompts 로 · ack 로 지움, 로그에 글 없음', async () => {
  const ok = setup();
  const key = JSON.parse((await ok.run('spawn', { cwd: '~', name: '일', prompt: '할 일' }))[1]).key;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([ok.spawned.isPending(key), ok.spawned.failedList()], [false, []]);
  const gone = setup({ screen: new Error("can't find pane") });
  const logs = [];
  const orig = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const k2 = JSON.parse((await gone.run('spawn', { cwd: '~', name: '일2', prompt: '비밀 계획' }))[1]).key;
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(gone.spawned.failedList(), [{ key: k2, title: '일2', text: '비밀 계획' }]);
    assert.ok(gone.changed() >= 1); // 화면을 바로 다시 그리게
    assert.deepEqual(await gone.run('first-prompt-ack', { key: k2 }), [200, '받았어요']);
    assert.deepEqual(gone.spawned.failedList(), []);
  } finally {
    console.error = orig;
  }
  assert.ok(logs.length && !logs.some((l) => l.includes('비밀 계획')));
});

// claude 가 없으면 새 세션 · 복구 창이 바로 닫혀 아무 말 없이 실패했다 → 띄우기 전에 이유를 알린다(호환성 검토 C9)
test('claude 를 찾지 못하면 새 작업 · 복구 · 복구 단추는 띄우지 않고 409 안내', async () => {
  const t = setup({ claudeBin: null });
  for (const [cmd, body] of [['spawn', { cwd: '~' }], ['restore', {}], ['recent-restore', { ids: ['x'] }]]) {
    assert.deepEqual(await t.run(cmd, body), [409, NO_CLAUDE], cmd);
  }
  assert.equal(t.calls.filter((c) => c[0] === 'new').length, 0);
  assert.equal(findCommand('claude', path.join(os.tmpdir(), 'no-such-dir')), null);
  assert.equal(findCommand('node', path.dirname(process.execPath)), process.execPath);
});
