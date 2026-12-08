// 새 에이전트를 붙이려면 같은 모양의 어댑터 파일을 만들고 여기에 한 줄 추가한다.
// 어댑터 하나 = adapters/<id>.mjs 파일 하나(입구). 커지면 그 도구만 아는 조각을 adapters/<id>/ 폴더로 떼어 입구가 불러 쓴다
// (예: claude/ 의 prompts · changes · live · day). 서버 · lib 는 입구만 부르고, 여러 도구가 같이 쓸 일은 lib/ 에 둔다
// (기록 읽기 공용 lib/history-core.mjs · 커밋 제목 lib/git-commits.mjs). test/conventions.test.mjs 가 이 경계를 본다.
// 모양이 맞는지는 test/adapters.test.mjs 가 어댑터마다 확인한다(필수 함수 · describe/history 결과의 키와 종류).
//
// ── 필수 ──────────────────────────────────────────────────────────────
//   id                         'claude' 처럼 영문 소문자. 세션 열쇠가 `<id>:<세션ID>` 가 된다
//   label                      화면에 보이는 이름
//   matchProcess(exeBase, command) → boolean
//                              `ps` 로 본 프로세스가 이 도구의 세션인가(잠깐 도는 하위 명령은 빼기)
//   scan() → Promise<[{ id, file, mtimeMs, size, birthtimeMs?, ino?, cwdKey? }]>
//                              세션 기록 파일 목록. ino 를 주면 같은 경로에 다른 파일이 들어온 것을 캐시가 알아본다.
//                              cwdKey 를 여기서 못 주면 describe 결과의 cwdKey 로 채운다(Codex)
//   cwdKey(cwd) → string       프로세스 작업 폴더를 scan 의 cwdKey 와 같은 형식으로(프로세스 ↔ 기록 짝짓기)
//   describe(s) → Promise<{     세션 카드 한 장. 2초 틱마다 불리니 새로 붙은 줄만 읽는 등 가볍게
//       cwd: string|null, title: string, named: boolean,
//       lastPrompt: string|null, lastPromptAt: string|null(ISO), lastText: string|null, lastTool: string|null,
//       turnState: 'idle'|'working', lastAt: string|null(ISO), subagents: [],
//     ── 있으면 쓰는 칸 ──
//       cwdKey, currentDir, lastPromptFrom({ kind: 'peer', name }), pendingTool(lib/approval.mjs 의 summarizeTool 입력),
//       model, contextUsed(토큰), contextWindow(토큰), changes({ edits, commands }), turnClipped(boolean)
//     }>
//   history(s) → Promise<[{ at, prompt, tools, reply, from? }]>
//                              요청 · 답변 기록(오래된 순). reply 는 한 턴의 글 덩어리를 이어 붙인 것(lib/util.mjs 의 joinReply)
//
// ── 선택(없으면 그 기능만 꺼짐) ──────────────────────────────────────
//   liveSessions() → Promise<[{ pid, sessionId, status, waitingFor, name, background, startedAt }] | null>
//                              도구가 알려 주는 「떠 있는 세션」 공식 목록. 없으면 ps · lsof 로 추정
//   peers(s) → Promise<{ msgs: [{ at, fromAddr, fromName, fromPid, text }], names: [] }>   세션 사이 메시지(보라 화살표)
//   lastCompact(s) → Promise<시각ms | null>   마지막 자동 요약 시각(패널 대화 창 줄의 설명, 없으면 「없음」)
//   daySummary(s, fromMs, toMs)  오늘 한 일 { prompts, files, commands, commits, firstAt, lastAt, tokens, subTokens, filesTracked? }
//                              — 고친 파일을 못 세는 도구는 filesTracked: false(화면이 「지원 안 함」), 없는 토큰 갈래는 null
//   formatIssues() → { records: [], sessions?: [] }   기록 · 세션 파일 형식 이상(환경 점검 「기록 형식」 줄)
//   rules(s) → Promise<{ files: [{ path, type, chars }] | null, nested: [], at }>   「읽는 규칙」 — 도구가 기록에 남긴 읽은 규칙 파일(lib/rules-api.mjs). 없으면 문서 규칙으로 어림
//   myPrompts(s) → Promise<{ cwd, items: [{ at(ms), text }] }>   「내 문장」 — 내가 친 요청만(다른 세션 메시지 · 요약 · 알림 빼고, lib/phrases-api.mjs)
//
// 지금 Codex 는 오늘 한 일(고친 파일 빼고) · 기록 형식은 있고, 자동 요약 시각 · 세션 간 메시지 · 공식 상태 · 「내 문장」이 없다(README 「지원 환경과 한계」)

import claude from './claude.mjs';
import codex from './codex.mjs';

export const adapters = [claude, codex];
// 도구별 형식 이상 { claude: { records, sessions }, codex: { records } } — 환경 점검(lib/env.mjs)
export const formatIssues = () => Object.fromEntries(adapters.filter((a) => a.formatIssues).map((a) => [a.id, a.formatIssues()]));
