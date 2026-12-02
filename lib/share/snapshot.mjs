// 공유 링크가 보여 줄 「고른 세션 하나」의 스냅샷 — 본체(lib/share-api.mjs)가 세션 · 기록을 넘기면 여기서 필요한 것만 골라 가린다.
// 다른 세션 · 조직도 · CPU · 토큰 수 · 폴더 경로는 넣지 않는다(고른 대화 · 상태 · 이름만). 모든 글자는 redact 를 거친다
import { redact } from './redact.mjs';

export const SNAPSHOT_TURNS = 30; // 최근 요청 30개 — 2초마다 묻는 응답이 커지지 않게(더 옛것은 대시보드에서)
const CLIP = 20_000; // 한 덩어리 글자 상한(아주 긴 붙여 넣기 · 답변)
const CMD_MAX = 20; // 이번 턴 명령 요약 개수
export const SNAPSHOT_MAX_BYTES = 300_000; // 피드 응답 하나의 상한 — 넘으면 오래된 요청부터 뺀다(2초마다 여러 사람에게 나가서)
const STATUSES = new Set(['working', 'waiting', 'idle', 'ended']);



/**
 * session  지금 목록의 세션(title · status · tool · changes.commands) — 없으면(목록에서 사라짐) 끝난 것으로
 * items    promptHistory 결과(오래된 것부터 { at, prompt, reply, tools, from })
 * names    더 가릴 낱말(이 Mac 의 사용자 · 호스트 이름 — 본체가 os 에서 읽어 넘긴다. 이 구역은 os 를 부르지 않는다)
 */
export function buildSnapshot({ session, items, names = [] }) {
  const s = session ?? {};
  const clip = (v, n = CLIP) => { const t = redact(v, names); return t.length > n ? `${t.slice(0, n)}…` : t; };
  const snap = {
    title: clip(s.title ?? '', 200),
    status: STATUSES.has(s.status) ? s.status : 'ended',
    tool: s.tool === 'codex' ? 'codex' : 'claude',
    turns: (items ?? []).slice(-SNAPSHOT_TURNS).map((h) => ({
      at: h.at,
      prompt: clip(h.prompt),
      reply: clip(h.reply ?? ''),
      tools: Number(h.tools) || 0,
      from: h.from?.name ? clip(h.from.name, 100) : null, // 다른 세션이 보낸 요청이면 보낸 이 이름만
    })),
    // 이번 턴에 실행한 명령: 명령 줄 · 설명 · 끝남 · 실패만(출력은 싣지 않는다 — 비밀이 섞이기 쉬워서)
    commands: (s.changes?.commands ?? []).slice(-CMD_MAX).map((c) => ({ command: clip(c.command, 600), description: clip(c.description ?? '', 200), done: Boolean(c.done), error: Boolean(c.error) })),
  };
  // 크기 상한: 요청마다 크기를 한 번만 재고, 넘치는 만큼 오래된 것부터 뺀다(가장 최근 하나는 남김 — 그 하나도 CLIP 으로 이미 잘림)
  const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
  let total = bytes(snap);
  const sizes = snap.turns.map(bytes);
  let drop = 0;
  while (total > SNAPSHOT_MAX_BYTES && drop < sizes.length - 1) total -= sizes[drop++] + 1;
  if (drop) snap.turns = snap.turns.slice(drop);
  return snap;
}
