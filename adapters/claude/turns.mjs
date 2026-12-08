// 기록 탭(lib/history-core.mjs 의 턴 묶기)에 넘길 이벤트: 줄 하나 → 새 턴 · 답변 덩어리 · 도구 호출 · 도구 결과.
// 고친 파일 · 시각은 옆 칸 「이 세션 요청」(public/js/27-requests.js) 몫 — 하위 에이전트(sidechain) 줄은 빼고
import { turnStart } from './prompts.mjs';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export function historyEvents(d) {
  const t = turnStart(d);
  if (t) return [{ type: 'turn', at: d.timestamp, prompt: t.prompt, from: t.from }];
  if (d.isSidechain) return [];
  if (d.type !== 'assistant') return [];
  const at = d.timestamp, content = Array.isArray(d.message?.content) ? d.message.content : [];
  const out = [];
  for (const c of content) {
    if (c.type === 'tool_use') out.push({ type: 'tool', at, ...(EDIT_TOOLS.has(c.name) ? { kind: 'edit', file: c.input?.file_path ?? c.input?.notebook_path } : {}) });
    if (c.type === 'text' && c.text?.trim()) out.push({ type: 'reply', text: c.text, at });
  }
  return out;
}
