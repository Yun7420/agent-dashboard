// 세션 잠금 × 명령(lib/commands.mjs): 「터미널에서 열기」는 같은 tmux 세션(서버 · 세션 이름)에 잠긴 세션이 하나라도 있으면 423 —
// 터미널로 붙으면 tmux 안에서 다른 창 · 칸(prefix w · s)으로 옮겨 갈 수 있어서(보안 검토 3). 다른 tmux 세션 · 풀린 브라우저는 그대로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCommands } from '../lib/commands.mjs';

const A = { key: 'claude:a', title: '잠긴 A', status: 'idle', tmux: { target: '%1', session: 'work' } };
const B = { key: 'claude:b', title: 'B', status: 'idle', tmux: { target: '%2', session: 'work' } };
const C = { key: 'claude:c', title: 'C', status: 'idle', tmux: { target: '%3', session: 'other' } };
const D = { key: 'claude:d', title: 'D', status: 'idle', tmux: { target: 'sock2:%4', session: 'work', socket: 'sock2' } }; // 다른 tmux 서버의 같은 이름 세션
const all = [A, B, C, D];
const opened = [];
const run = createCommands({ demo: false, sessions: () => all, findSession: (k) => all.find((s) => s.key === k) ?? null, hasState: () => true, terminals: () => [{ id: 'terminal', label: 'Terminal' }], openTerminal: async (target) => { opened.push(target); return 'Terminal'; } });
const lockedA = (s) => s.key === 'claude:a';

test('같은 tmux 세션에 잠긴 세션이 있으면 터미널로 열지 않는다 — 이유를 문구에', async () => {
  const [code, msg] = await run('open-terminal', { key: 'claude:b', app: 'terminal' }, { denied: lockedA });
  assert.equal(code, 423);
  assert.match(msg, /같은 tmux 세션에 잠긴 세션이 있어/);
  assert.deepEqual(opened, []);
});

test('다른 tmux 세션 · 다른 tmux 서버의 같은 이름 세션 · 잠금을 푼 브라우저는 그대로 열림', async () => {
  assert.equal((await run('open-terminal', { key: 'claude:c', app: 'terminal' }, { denied: lockedA }))[0], 200);
  assert.equal((await run('open-terminal', { key: 'claude:d', app: 'terminal' }, { denied: lockedA }))[0], 200);
  assert.equal((await run('open-terminal', { key: 'claude:b', app: 'terminal' }, { denied: () => false }))[0], 200);
  assert.deepEqual(opened, ['%3', 'sock2:%4', '%2']);
  assert.equal((await run('open-terminal', { key: 'claude:a', app: 'terminal' }, { denied: lockedA }))[0], 423); // 잠긴 세션 자체
});
