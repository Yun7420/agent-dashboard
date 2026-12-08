// 「내 문장」 몫: 한 세션 기록에서 내가 친 요청만(사람 요청 판단은 prompts.mjs 의 promptText — 기록 탭 · 지금 탭과 같은 기준).
// 다른 세션이 보낸 메시지 · 끼워 넣은 블록 · 요약 · 작업 알림 · 중단 줄은 빠진다. 새로 붙은 줄만 읽고(lib/history-core.mjs), 「"type":"user"」 가 없는 줄은 풀지 않는다
import { createIncremental } from '../../lib/history-core.mjs';
import { parse } from '../../lib/util.mjs';
import { promptText } from './prompts.mjs';

const PEER = /^<(cross-session-message|teammate-message)\b/; // 메타 표시 없이 글로 들어온 옛 세션 메시지
const reader = createIncremental({
  name: 'mine',
  max: 400, // 30일 동안 연 세션 수만큼 — 요청 글만 들고 있어 가볍다(실측 4천 개 몇 MB)
  ttlMs: 24 * 3600_000, // 처음 읽기가 길어(실측 1.3GB 8초) 반나절 안 열었다고 버리지 않는다
  init: () => ({ cwd: null, items: [] }),
  onLine(st, line) {
    // 도구 결과 줄도 type user 라 거대한 출력까지 풀게 된다(실측 첫 열기 12초) — 구조의 「"type":"tool_result"」 는 사람 글 안에선 따옴표가 이스케이프돼 나오지 않는다
    if (!line.includes('"type":"user"') || line.includes('"type":"tool_result"')) return;
    const d = parse(line);
    if (!d) return;
    if (d.cwd) st.cwd = d.cwd;
    const text = promptText(d);
    const at = Date.parse(d.timestamp ?? '');
    if (text == null || !at || PEER.test(text) || text.startsWith('[Request interrupted')) return;
    st.items.push({ at, text, cwd: st.cwd }); // 요청마다 그때 폴더(홈 폴더 세션도 중간에 다른 폴더로 옮겨 간다)
  },
});
// { cwd, items: [{ at(ms), text, cwd }] } — 오래된 순
export const myPrompts = (s) => reader.read(s);
