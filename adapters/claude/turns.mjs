// 기록 탭(lib/history-core.mjs 의 턴 묶기)에 넘길 이벤트: 줄 하나 → 새 턴 · 답변 덩어리 · 도구 호출. 하위 에이전트(sidechain) 줄은 빼고
import { turnStart } from './prompts.mjs';

export function historyEvents(d) {
  const t = turnStart(d);
  if (t) return [{ type: 'turn', at: d.timestamp, prompt: t.prompt, from: t.from }];
  if (d.isSidechain) return [];
  if (d.type !== 'assistant') return [];
  const content = Array.isArray(d.message?.content) ? d.message.content : [];
  const out = [];
  for (const c of content) {
    if (c.type === 'tool_use') out.push({ type: 'tool' });
    if (c.type === 'text' && c.text?.trim()) out.push({ type: 'reply', text: c.text });
  }
  return out;
}
