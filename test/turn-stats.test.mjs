// 턴마다 고친 파일 · 마지막 시각(옆 칸 「이 세션 요청」): adapters/claude/turns.mjs 의 이벤트 → lib/history-core.mjs 턴 묶기 — 모두 지어낸 줄
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyEvents } from '../adapters/claude/turns.mjs';
import { newTurns, addTurnEvent } from '../lib/history-core.mjs';

const T = (s) => `2026-12-08T01:00:${String(s).padStart(2, '0')}.000Z`;
const user = (s, content, extra = {}) => ({ type: 'user', timestamp: T(s), message: { role: 'user', content }, ...extra });
const tool = (s, id, name, input = {}, extra = {}) => ({ type: 'assistant', timestamp: T(s), message: { content: [{ type: 'tool_use', id, name, input }] }, ...extra });
const result = (s, id, isError = false) => user(s, [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'x' }]);

test('턴 통계: 고친 파일은 같은 파일 한 번 · 마지막 시각 · 하위 에이전트 줄은 빼고 · 새 턴이면 새로', () => {
  const h = newTurns();
  const lines = [
    user(0, '고쳐 줘'),
    tool(1, 'e1', 'Edit', { file_path: '/w/a.js' }), result(2, 'e1'),
    tool(3, 'e2', 'Write', { file_path: '/w/a.js' }), result(4, 'e2', true), // 같은 파일
    tool(5, 'e3', 'Edit', { file_path: '/w/b.js' }),
    tool(6, 'b1', 'Bash', { command: 'npm test' }), result(7, 'b1', true),
    tool(8, 'b2', 'Bash', { command: 'ls' }), result(9, 'b2'),
    tool(10, 's1', 'Edit', { file_path: '/w/c.js' }, { isSidechain: true }), // 하위 에이전트 — 세지 않음
    { type: 'assistant', timestamp: T(12), message: { content: [{ type: 'text', text: '끝났어요' }] } },
    user(20, '다음 요청'),
    tool(21, 'b3', 'Bash'),
  ];
  for (const d of lines) for (const ev of historyEvents(d)) addTurnEvent(h, ev);
  const [a, b] = h.items;
  assert.deepEqual([a.edits, a.tools, a.end, a.reply], [2, 5, T(12), '끝났어요']);
  assert.deepEqual([b.edits, b.at, b.end], [0, T(20), T(21)], '새 턴은 새로 센다');
  assert.ok(!('cmds' in a) && !('fails' in a), '명령 · 실패 수는 세지 않는다(지금 탭에 있음)');
});
