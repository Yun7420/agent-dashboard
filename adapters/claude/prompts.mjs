// Claude Code 기록 한 줄이 새 턴의 시작인가: 사람이 친 요청(promptText) · 다른 세션이 보낸 메시지(peerPrompt).
// 이번 턴 상태 · 기록 탭 · 승인 카드 · 오늘 한 일이 모두 이 판단을 같이 써서 따로 둔다

// 기록의 필드로 먼저 가른다: 요약(isCompactSummary) · 화면 전용(isVisibleInTranscriptOnly) · 백그라운드 작업 알림(origin.kind · turnOrigin).
// 아래 문구 비교는 이 필드가 없던 옛 기록용 예비다(2026-11 실제 기록: 요약 48줄 · 작업 알림 120줄 모두 필드 있음).
// 예약 실행(turnOrigin scheduled)은 사람이 친 글은 아니어도 새 턴이라 그대로 둔다(빼면 그 답이 앞 턴 답에 붙는다)
const NOTIFY_ORIGIN = new Set(['task-notification', 'task_notification']);
const INJECTED = /^<(ide_opened_file|ide_selection|browser_instruction|system-reminder)\b/; // 에디터 · 브라우저 확장이 요청 앞에 끼워 넣는 블록
// 사람이 친 프롬프트만 고른다 (도구 결과·시스템 주입·슬래시 명령 출력 제외).
export function promptText(d) {
  if (d.type !== 'user' || d.isMeta || d.isSidechain || d.isCompactSummary || d.isVisibleInTranscriptOnly) return null;
  if (NOTIFY_ORIGIN.has(d.origin?.kind) || NOTIFY_ORIGIN.has(d.turnOrigin)) return null;
  let c = d.message?.content;
  // 에디터 확장(Cursor·VS Code)은 프롬프트를 [{type:'text'}] 배열로 남긴다. 도구 결과·끼워 넣은 블록은 빼고 사람 글만.
  // (예전엔 「<」로 시작하는 블록을 모두 뺐다 → 붙여 넣은 글(<pasted_content>)만 있는 요청이 통째로 빠졌다)
  if (Array.isArray(c)) {
    if (c.some((x) => x.type === 'tool_result')) return null;
    c = c.filter((x) => x.type === 'text' && x.text && !INJECTED.test(x.text.trim())).map((x) => x.text).join('\n');
  }
  if (typeof c !== 'string') return null;
  const t = c.trim();
  if (!t || /^<(local-command|system-reminder|task-notification)/.test(t) || t.startsWith('This session is being continued from a previous conversation')) return null;
  return unpaste(slashCommand(t) ?? t); // 위 검사가 끝난 뒤에 뗀다 — 붙여 넣은 글이 <system-reminder 로 시작해도 요청은 요청이다
}

// Claude Code 가 붙여 넣은 글의 앞뒤에 두는 꼬리표 줄을 뺀다(안의 글은 그대로). 실제 기록 813쌍 모두 한 줄을 다 쓰고 여닫는 쪽 id 가 같다
// → 그런 짝만 뺀다. 문장 속에 쓴 것 · 짝이 없는 것 · 붙여 넣은 글 안에 든 다른 짝은 사용자의 글이라 남긴다. 뒤에서 한 번 훑어 긴 글에도 느려지지 않게
const PASTE = /^<(\/?)pasted_content id="([^"]{1,40})">$/;
function unpaste(t) {
  if (!t.includes('</pasted_content id=')) return t;
  const lines = t.split('\n'), close = new Map(), pair = new Map(); // 여는 줄 → 닫는 줄
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const m = PASTE.exec(lines[i]);
    if (m?.[1]) close.set(m[2], i);
    else if (m && close.has(m[2])) pair.set(i, close.get(m[2]));
  }
  let end = -1;
  const kept = lines.filter((_, i) => {
    if (i <= end) return i < end;
    end = pair.get(i) ?? -1;
    return end < 0;
  });
  return kept.join('\n').trim() || t;
}

// 슬래시 명령 줄(<command-name>/x</command-name> … <command-args>인자</command-args>)을 「/x 인자」로.
// 예전 정규식은 줄바꿈 없는 긴 글에 태그가 여러 번 나오면 되짚기가 커져 70KB 에 14초 서버가 멈췄다 →
// 찾는 자리(닫는 태그 · 줄바꿈)를 앞으로만 옮겨 글 길이에 비례하게. 결과는 예전 정규식과 같다(이름은 한 줄, 첫 번째로 맞는 것)
const NAME = '<command-name>', NAME_END = '</command-name>', ARGS = '<command-args>', ARGS_END = '</command-args>';
const NL = /[\n\r\u2028\u2029]/g; // 정규식의 「.」이 넘지 못하는 글자
function slashCommand(t) {
  let close = -1, nl = -1;
  for (let a = t.indexOf(NAME); a >= 0; a = t.indexOf(NAME, a + 1)) {
    const from = a + NAME.length;
    if (close < from) close = t.indexOf(NAME_END, from);
    if (close < 0) return null; // 뒤에 닫는 태그가 없으면 어느 자리에서도 없다
    if (nl < from && nl !== Infinity) {
      NL.lastIndex = from;
      nl = NL.exec(t)?.index ?? Infinity;
    }
    if (nl < close) continue; // 이름이 줄을 넘는다 → 다음 <command-name> 에서
    const c = t.indexOf(ARGS, close);
    const d = c < 0 ? -1 : t.indexOf(ARGS_END, c);
    return d < 0 ? null : `${t.slice(from, close)} ${t.slice(c + ARGS.length, d)}`.trim(); // 뒤 자리는 c · d 가 더 뒤라 마찬가지로 없다
  }
  return null;
}

// 보낸 세션이 남의 Artifact 글을 다룬 적이 있으면 Claude Code 가 메시지 본문 맨 끝에 붙이는 안내(태그 한 줄 + 문장 한 줄, 2026-12 실제 기록 54줄 모두 이 꼴).
// 그 꼴로 끝날 때만 뗀다 — 본문 가운데에 태그 글자를 직접 쓴 것은 남긴다. 정규식 대신 뒤에서 한 번 찾아 긴 글에도 느려지지 않게
const NOTICE = '<artifact-content-authored-by-others/>';
export function peerBody(text) {
  const t = text.trim(), at = t.lastIndexOf(NOTICE);
  return at >= 0 && /^\s*The session that sent this message [^\n]*$/.test(t.slice(at + NOTICE.length)) ? t.slice(0, at).trimEnd() : t;
}

// 새 턴의 시작: 사람이 친 요청, 또는 다른 세션이 SendMessage 로 보낸 메시지.
// peer 메시지는 isMeta 로 남아 promptText 에서 빠지지만 실제로는 새 턴을 연다 → 따로 나누지 않으면 그 답변이 앞 턴 답변에 붙는다.
// from = null(사람) 또는 { kind: 'peer', name }
// 다른 세션의 메시지로 돌던 턴에서 압축되면 요약 줄에도 turnOrigin 'peer' 가 붙는다 → 요약은 여기서도 뺀다(요약이 요청으로 보였다)
function peerPrompt(d) {
  if (d.type !== 'user' || d.isSidechain || d.isCompactSummary || d.isVisibleInTranscriptOnly || (d.origin?.kind !== 'peer' && d.turnOrigin !== 'peer')) return null;
  const c = d.message?.content;
  const raw = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : '';
  const wrap = raw.match(/<cross-session-message\b[^>]*>([\s\S]*?)<\/cross-session-message>/);
  const body = peerBody(d.origin?.body ?? wrap?.[1] ?? raw);
  if (!body) return null;
  const name = d.origin?.name ?? raw.match(/from-name="([^"]*)"/)?.[1] ?? '다른 세션';
  return { prompt: body, from: { kind: 'peer', name } };
}
export function turnStart(d) {
  const p = promptText(d);
  return p ? { prompt: p, from: null } : peerPrompt(d);
}
