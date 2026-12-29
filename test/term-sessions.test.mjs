// 대시보드에서 연 일반 터미널(lib/term-sessions.mjs): 표식 읽기 · 이름 · 셸 고르기 · 카드(에이전트가 돌면 접기) · 새로 열기 · 닫기 · 이름 바꾸기 명령.
// 진짜 tmux 는 이 시험만의 소켓 폴더(TMUX_TMPDIR)에서만 띄운다 — 사용자의 tmux 서버에는 닿지 않는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HOME } from '../lib/paths.mjs';
import { packInfo, readMark, loginShell, newTerm, createTermSessions } from '../lib/term-sessions.mjs';
import { createCommands } from '../lib/commands.mjs';
import { createSpawned } from '../lib/spawn.mjs';
import { createNotifier } from '../lib/notify.mjs';
import { listPanes, newSession, closeTerm, renameTerm, findPane, sendText } from '../lib/tmux.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const ID = 'abcdef012345', ID2 = 'abcdef012346';
const info = (o = {}) => ({ name: 'api', cwd: HOME, sh: 'zsh', at: 1000, ...o });
const pane = (o = {}, i = info()) => ({ target: '%5', pid: 50, session: 'dash-api', command: 'zsh', termId: ID, termInfo: packInfo(i), ...o });

test('표식: 우리가 적은 것만 읽는다 — 표식 없는 셸 · 다른 tmux 서버 · 깨진 값 · 홈 밖 폴더는 모른 척', () => {
  assert.deepEqual(readMark(pane()), { id: ID, ...info() });
  for (const bad of [{ target: '%1', pid: 1, session: 's' }, pane({ socket: '/tmp/x' }), pane({ termId: 'x' }), pane({ termInfo: '!!' }), pane({ termInfo: undefined }),
    pane({}, info({ cwd: '/etc' })), pane({}, info({ cwd: 'proj' })), pane({}, info({ name: 'a\nb' })), pane({}, info({ at: null }))]) assert.equal(readMark(bad), null, JSON.stringify(bad));
});

test('이름의 tmux 형식 문자: 적는 값에는 # · { · ( 가 없고, 읽으면 글자 그대로', () => {
  const name = '#{pid} #(id) %1; x';
  assert.match(packInfo(info({ name })), /^[A-Za-z0-9_-]+$/);
  assert.equal(readMark(pane({}, info({ name }))).name, name);
});

test('로그인 셸: 절대 경로 · 실행할 수 있는 파일만, 아니면 /bin/zsh. -l 은 아는 셸에만', () => {
  const dir = tmpDir('ad-shell-');
  const file = (n, mode) => { fs.writeFileSync(path.join(dir, n), '#!/bin/sh\n', { mode }); return path.join(dir, n); };
  assert.deepEqual(loginShell(file('fish', 0o755)), { command: [path.join(dir, 'fish'), '-l'], sh: 'fish' });
  assert.deepEqual(loginShell(file('nu', 0o755)).command, [path.join(dir, 'nu')]);
  for (const bad of ['zsh', file('bash', 0o644), dir, '/no/such/zsh', null, '']) assert.deepEqual(loginShell(bad).command, ['/bin/zsh', '-l'], String(bad));
});

test('새 터미널: 늘 홈 폴더, 이름은 terminal — 이미 있으면 「terminal 2」 · 「terminal 3」(예전 이름과는 안 겹친다)', () => {
  const shell = { command: ['/bin/zsh', '-l'], sh: 'zsh' };
  const named = (name, termId = ID) => pane({ termId }, info({ name }));
  assert.deepEqual([newTerm({ panes: [], shell }).info.name, newTerm({ panes: [], shell }).info.cwd], ['terminal', HOME]);
  assert.equal(newTerm({ panes: [pane()], shell }).info.name, 'terminal');
  assert.equal(newTerm({ panes: [named('terminal')], shell }).info.name, 'terminal 2');
  assert.equal(newTerm({ panes: [named('terminal'), named('terminal 2', ID2)], shell }).info.name, 'terminal 3');
});

test('카드: 셸이 앞이면 대기 · 명령이 앞이면 작업 중 · 안에서 에이전트가 돌면 카드를 접고, 끝나면 다시', () => {
  const attach = createTermSessions(), opt = (now) => ({ now, projectName: () => 'p' });
  const one = attach([], [pane(), { target: '%9', pid: 9, session: 'mine' }], opt(5000));
  assert.deepEqual(one.map((s) => [s.key, s.tool, s.title, s.status, s.lastAt]), [[`term:${ID}`, 'term', 'api', 'idle', new Date(1000).toISOString()]]);
  assert.deepEqual(attach([], [pane({ command: 'node' })], opt(6000)).map((s) => [s.status, s.lastAt]), [['working', new Date(6000).toISOString()]]);
  assert.equal(attach([], [pane({ command: '-zsh' })], opt(7000))[0].status, 'idle');
  assert.equal(attach([], [pane({ command: 'bash' }, info({ sh: 'sh' }))], opt(7000))[0].status, 'idle');
  const agent = { key: 'claude:a', tmux: { target: '%5' } }, other = { key: 'claude:b', tmux: { target: '%9' } };
  assert.deepEqual(attach([agent, other], [pane({ command: 'claude' })], opt(8000)), []);
  assert.deepEqual([agent.term, other.term], [{ id: ID, name: 'api' }, undefined]);
  assert.equal(attach([], [pane()], opt(9000)).length, 1);
});

test('완료 알림: 터미널은 긴 명령이 끝나도 알리지 않는다(같은 흐름의 claude 는 알린다)', () => {
  let t = 0;
  const n = createNotifier({ now: () => t });
  const both = (status) => [{ key: `term:${ID}`, tool: 'term', title: 'api', status }, { key: 'claude:a', tool: 'claude', title: 'A', status }];
  n.observe(both('idle')); n.observe(both('working')); t += 10 * 60_000; n.observe(both('idle'));
  assert.deepEqual([n.take()].map((x) => [x.title, x.count]), [['A', 1]]);
});

function setup({ panes = [], sessions = [], gone = false } = {}) {
  const calls = [];
  const tmux = {
    listPanes: async () => panes,
    newSession: async (o) => { calls.push(['new', o]); return '%9'; },
    closeTerm: async (...a) => { calls.push(['closeTerm', ...a]); return !gone; },
    renameTerm: async (...a) => { calls.push(['renameTerm', ...a]); return !gone; },
    sendText: async (...a) => calls.push(['text', ...a]), sendKey: async (...a) => calls.push(['key', ...a]),
  };
  const run = createCommands({
    demo: false, tmux, claudeBin: () => null, findSession: (k) => sessions.find((s) => s.key === k) ?? null, sessions: () => sessions, hasState: () => true, liveIdSet: () => new Set(),
    recent: { markClosed: (id) => calls.push(['closed', id]) }, spawned: createSpawned(), onChanged() {}, lockRenamed: (s, n) => calls.push(['lockRenamed', s.key, n]),
  });
  return { run, calls };
}

test('새 터미널: 늘 홈 폴더 — 브라우저가 보낸 폴더 · 명령 · 셸 · 이름 · 표식은 무시, claude 가 없어도 열린다', async () => {
  const { run, calls } = setup();
  const [code, body] = await run('spawn', { kind: 'term', cwd: '/etc/evil', command: ['rm', '-rf'], shell: '/tmp/evil', sh: 'evil', name: 'evil', model: 'opus', prompt: 'evil', mark: { id: 'evil' }, id: 'evil' });
  assert.equal(code, 200);
  const o = calls[0][1];
  assert.deepEqual(o.command, loginShell().command);
  assert.equal(JSON.parse(body).key, `term:${o.mark.id}`);
  assert.equal(o.cwd, HOME);
  assert.match(o.name, /^dash-terminal-/);
  assert.ok(!JSON.stringify(o).includes('evil') && !Buffer.from(o.mark.info, 'base64url').toString().includes('evil'));
});

test('새 세션: 홈 밖 · 모르는 종류는 거절하고 tmux 를 부르지 않는다', async () => {
  const { run, calls } = setup();
  assert.equal((await run('spawn', { kind: 'claude', cwd: '/etc' }))[0], 400);
  assert.equal((await run('spawn', { kind: 'shell', cwd: '~' }))[0], 400);
  assert.deepEqual(calls, []);
});

test('종료 · 이름 바꾸기: 표식을 확인하는 tmux 명령으로만 — 글자 · 키를 보내지 않고, 이미 끝났으면 409', async () => {
  const s = { key: `term:${ID}`, tool: 'term', id: ID, title: 'api', status: 'idle', tmux: { target: '%5' }, cwd: HOME };
  const { run, calls } = setup({ panes: [pane()], sessions: [s] });
  assert.equal((await run('close', { key: s.key }))[0], 200);
  assert.equal((await run('rename', { key: s.key, name: ' 서버 #{pid} ' }))[0], 200);
  assert.deepEqual(calls, [['closeTerm', '%5', ID], ['renameTerm', '%5', ID, packInfo(info({ name: '서버 #{pid}' }))], ['lockRenamed', s.key, '서버 #{pid}']]);
  const g = setup({ panes: [pane()], sessions: [s], gone: true });
  assert.deepEqual(await g.run('close', { key: s.key }), [409, '이미 끝난 터미널이에요']);
  assert.deepEqual(await g.run('rename', { key: s.key, name: 'x' }), [409, '이미 끝난 터미널이에요']);
  assert.ok(!g.calls.some((c) => c[0] === 'lockRenamed'));
  assert.equal((await setup({ panes: [], sessions: [s] }).run('rename', { key: s.key, name: 'x' }))[0], 409);
});

const hasTmux = (() => { try { execFileSync('tmux', ['-V'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('진짜 tmux(따로 만든 소켓): 표식 달기 · 탭과 한글이 있어도 읽기 · 이름 바꾸기 · 표식이 다르면 안 닫기 · 그 창만 닫기', { skip: hasTmux ? false : 'tmux 없음' }, async (t) => {
  const saved = Object.fromEntries(['TMUX', 'TMUX_TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE'].map((k) => [k, process.env[k]]));
  for (const k of Object.keys(saved)) delete process.env[k]; // LANG 없음 = launchd 가 켠 서버와 같게
  process.env.TMUX_TMPDIR = tmpDir('ad-tt-');
  t.after(() => {
    try { execFileSync('tmux', ['kill-server'], { stdio: 'ignore' }); } catch { /* 이미 끝남 */ }
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  assert.deepEqual(await listPanes([]), []);
  const name = '한글 #{pid} #(id)';
  await newSession({ name: 'mine', cwd: HOME, command: ['/bin/sh', '-c', 'cat'] });
  const target = await newSession({ name: 'dash-한글', cwd: HOME, command: ['/bin/sh', '-c', 'cat'], mark: { id: ID, info: packInfo(info({ name })) } });
  let panes = await listPanes([]);
  assert.equal(panes.length, 2);
  const mine = panes.find((p) => p.session === 'mine'), ours = panes.find((p) => p.target === target);
  assert.deepEqual([readMark(mine), readMark(ours).name, ours.session], [null, name, 'dash-한글']);
  assert.equal(findPane(ours.pid, panes, new Map()).target, target);
  assert.equal(await renameTerm(target, ID, packInfo(info({ name: `${name} 2` }))), true);
  assert.equal(await closeTerm(mine.target, ID), false); // 표식 없는 창
  assert.equal(await closeTerm(target, ID2), false); // 다른 터미널의 번호
  assert.equal(await renameTerm('%99', ID, 'x'), false);
  panes = await listPanes([]);
  assert.deepEqual([panes.length, readMark(panes.find((p) => p.target === target)).name], [2, `${name} 2`]);
  assert.equal(await closeTerm(target, ID), true);
  assert.deepEqual((await listPanes([])).map((p) => p.session), ['mine']);
  // 끝이 ; 인 글: tmux 가 명령 구분자로 읽어 글자가 빠지거나 뒤가 다른 명령이 되지 않게 — 새 창의 폴더 · 명령 인자, 쳐 넣는 슬래시 줄
  const cwd = path.join(tmpDir('ad-semi-'), '폴더;'), out = path.join(cwd, 'out');
  fs.mkdirSync(cwd);
  const semi = await newSession({ name: 'semi', cwd, command: ['/bin/sh', '-c', 'pwd -P > out; printf "%s\\n" "$@" >> out; cat >> out', 'sh', '--name=a;', 'b ; kill-server;', ';', 'c\\;'] });
  const typed = ['/rename a;', '/rename b ; kill-server;', '/rename c\\;', '/rename d;;'];
  for (const line of typed) await sendText(semi, line);
  const want = [fs.realpathSync(cwd), '--name=a;', 'b ; kill-server;', ';', 'c\\;', ...typed];
  for (let i = 0; i < 40 && fs.readFileSync(out, 'utf8').trim().split('\n').length < want.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(fs.readFileSync(out, 'utf8').trim().split('\n'), want);
  assert.deepEqual((await listPanes([])).map((p) => p.session).sort(), ['mine', 'semi']);
});
