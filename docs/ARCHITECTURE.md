# 코드 지도 (주말에 같이 읽기)

이 문서는 Agent Dashboard 코드를 처음부터 읽을 때 길을 잃지 않게 돕는 지도예요. 읽는 데 30~40분쯤 걸려요.

- 파일 이름은 `lib/state.mjs`, 함수는 `lib/state.mjs:buildState` 처럼 「파일:함수」로 적었어요. 에디터에서 그 이름으로 찾으면 바로 나와요.
- 줄 번호는 적지 않았어요(코드를 고치면 바뀌니까).
- 2026-12-23 기준이에요. 파일이 늘거나 이름이 바뀌면 이 문서도 같이 고쳐 주세요.
- 코드를 고칠 때 지키는 규칙은 [코드 규칙(CONVENTIONS.md)](CONVENTIONS.md)에 따로 있어요.

## 목차

1. [한눈에](#1-한눈에)
2. [파일마다 하는 일](#2-파일마다-하는-일)
3. [파일끼리 주고받는 것](#3-파일끼리-주고받는-것)
4. [요청 하나가 지나가는 길](#4-요청-하나가-지나가는-길)
5. [보안 검사는 어디서 일어나나](#5-보안-검사는-어디서-일어나나)
6. [테스트 지도](#6-테스트-지도)
7. [겪은 일에서 배운 점](#7-겪은-일에서-배운-점)
8. [주말에 같이 볼 것](#8-주말에-같이-볼-것)

---

## 1. 한눈에

이 도구가 하는 일은 세 가지예요.

1. **보기** — 내 Mac 에 떠 있는 AI 코딩 세션(Claude Code · Codex)의 상태를 2초마다 모아 한 화면에 보여 줘요.
2. **터미널로 쓰기** — tmux(터미널 하나를 여러 창으로 나눠 관리하는 프로그램)로 띄운 세션은 그 tmux 화면을 창으로 열어, 친 키를 그대로 보내요. 승인 · 멈추기 · `/` 명령도 거기서 해요. 나머지 세션은 읽기만 돼요.
3. **지키기** — 이 Mac 의 내 브라우저만 쓸 수 있게 여러 겹으로 막아요.

큰 그림:

```
 ┌─────────────── 브라우저 (public/) ───────────────┐
 │ index.html + css/00~12 + js/00-dict ~ 29-…       │
 └───────┬──────────────────────────────▲───────────┘
         │ ① fetch /api/… (쿠키 + 머리글) │ ② SSE /events (2초마다 바뀐 상태 · 터미널 화면)
         ▼                              │
 ┌──────────────────────── server.mjs ─────────────────────────┐
 │ handle(): Host → 출처 · 로그인 검사 → ROUTES 표 → 처리 함수     │
 │ feed(lib/live-feed): 2초마다 buildState → 바뀌었으면 SSE 로    │
 └──┬──────────────┬───────────────┬──────────────┬─────────────┘
    │              │               │              │
    ▼              ▼               ▼              ▼
 lib/commands   lib/state      adapters/       lib/token · paths
 · term-api
 (명령 처리)    (상태 조립)    claude · codex   perms · uploads …
    │              │               │              │
    ▼              ▼               ▼              ▼
  tmux         ps · lsof ·      ~/.claude/…     ~/.agent-dashboard/
 (send-keys ·  tmux list-panes  ~/.codex/…      (token · 로그 · 올린 파일 · 복구 목록)
 tmux -C)
```

외워 둘 것 세 가지:

- **서버는 거의 읽기만 해요.** 세션 기록 파일 · 프로세스 목록을 읽어서 상태를 만들어요. 쓰는 곳은 tmux 입력과 `~/.agent-dashboard/` 뿐이에요(사용 한도를 켜면 `~/.claude/settings.json` 의 상태줄 한 줄도).
- **도구마다 다른 점은 `adapters/` 에만 있어요.** 새 에이전트를 붙일 땐 어댑터 파일 하나만 만들면 돼요.
- **설치할 외부 패키지가 0개예요.** Node 에 들어 있는 것만 쓰고 빌드 단계도 없어요. 예외는 터미널 글자를 그리는 xterm.js 하나 — 파일을 `public/vendor/xterm/` 에 그대로 넣어 두고 터미널 창을 처음 열 때만 불러요. 화면 js 도 `<script>` 로 그대로 불러요.

---

## 2. 파일마다 하는 일

### 처음 읽을 때 추천 순서 (7개)

| 순서 | 파일 | 왜 이 순서 |
|---|---|---|
| 1 | `server.mjs` | 머리 주석이 전체 지도예요. `handle` · `ROUTES` · `createLiveFeed`(틱) 세 곳만 먼저 보세요 |
| 2 | `lib/paths.mjs` | 짧고, 「폴더 안인가」 검사(`isInside`)를 여기서 처음 만나요 |
| 3 | `adapters/index.mjs` → `adapters/codex.mjs` | 어댑터가 어떤 모양인지. codex 는 120줄쯤이라 claude(입구 260줄쯤 + `adapters/claude/` 조각 여섯)보다 먼저. 둘 다 「줄 하나가 무슨 일인가」만 해석하고, 증분 읽기 · 턴 묶기는 `lib/history-core.mjs` 가 같이 해요 |
| 4 | `lib/state.mjs` | 2초마다 상태 한 장을 만드는 곳. 머리 주석에 순서가 적혀 있어요 |
| 5 | `lib/commands.mjs` | 「이름 → 처리 함수」 표. 종료 · 이름 바꾸기 · 새 세션이 여기서 tmux 로 가요(터미널 창에서 친 키는 `lib/term-api.mjs`) |
| 6 | `public/js/01-core.js` → `17-live.js` → `13-controls.js` | 화면 쪽: 서버 요청(`api`) → 실시간 연결(`connect`) → 다시 그리기(`render`) |
| 7 | `test/live-server.test.mjs` | 가짜 tmux 로 서버를 통째로 시험하는 법. 위에서 읽은 것이 한꺼번에 움직여요 |

### 서버 입구

| 파일 | 하는 일 |
|---|---|
| `server.mjs` | 서버 켜기 · 요청 입구의 보안 검사(`handle` · `authorized` · 보안 헤더) · 토큰 · 경로 표(`ROUTES`) · 화면 파일(`serveStatic`) · 틱 뒤에 할 일(`afterBuild`: 알림 · 한도 기록 · 복구 목록) · 각 구역을 잇는 일. 바뀌는 값을 가진 구역의 처리 함수는 그 모듈에, 남은 처리 함수(복구 · 업로드 · 명령)는 여기 |
| `lib/live-feed.mjs` | 2초 틱과 SSE(`createLiveFeed`): 마지막 상태(`latest`) · 열린 탭을 들고, 바뀐 세션만 보냄(첫 연결 · 다시 보내기는 전체). 경로 `/events` · `/api/perf` |
| `adapters/index.mjs` | 쓸 어댑터 목록(`adapters`). 새 도구는 여기에 한 줄 |
| `adapters/claude.mjs` | Claude Code 어댑터의 입구: 세션 찾기(`scan`) · 요약(`describe`) · 읽기 창 기록(`history`) · 세션 간 메시지(`peers`) · 서브에이전트. 서버 · lib 는 이 파일만 불러요 |
| `adapters/claude/prompts.mjs` | 줄 하나가 새 턴의 시작인가: 사람이 친 요청(`promptText`) · 다른 세션 메시지(`turnStart`) — 요약 · 읽기 창 · 오늘 한 일이 같이 써요 |
| `adapters/claude/turns.mjs` | 읽기 창에 넘길 이벤트(`historyEvents`): 줄 하나 → 새 턴 · 답변 덩어리 |
| `adapters/claude/live.mjs` | 떠 있는 세션 공식 목록(`createLiveSessions` — `~/.claude/sessions/<PID>.json`, 옛 버전은 `claude agents --json`) · 모르는 상태 값(`unknownStatuses`) |
| `adapters/claude/day.mjs` | 오늘 한 일(`daySummary`): 요청 수 · 고친 파일 · 명령 수 · 커밋 · 토큰 |
| `adapters/claude/rules.mjs` | 「읽는 규칙」 몫 기록 읽기(`readRules`): 마지막 `instructions`(끝에서 1MB 씩 거꾸로, 64MB 까지) + 그 뒤 `nested_memory`, 그다음은 새 줄만 · 내용 없이 글자 수만, 모양이 다르면 환경 점검 「기록 형식」 |
| `adapters/codex.mjs` | Codex 기록의 줄 해석: `scan` · `describe` · `history` 만 있어요(그래서 Codex 는 일부 기능만) |

### lib — 상태 만들기 (2초 틱)

| 파일 | 하는 일 |
|---|---|
| `lib/state.mjs` | 상태 한 장 조립(`createStateBuilder` → `buildState`). 기록 + 프로세스 짝짓기 → 세션 카드 → 선택창 확인 → 세션 간 메시지 |
| `lib/dialog-watch.mjs` | 선택창 감시(`createDialogWatch`): tmux 화면을 두 틱에 한 번(뜬 세션은 매번) 보고 「승인 필요」로, 공식 상태와 엇갈리면 두 번 연속일 때 한 번 기록(`dialogIssues`) |
| `lib/peer-links.mjs` | 세션 사이 메시지(`createPeerLinks` → `buildLinks`): 받는 쪽 기록의 메시지를 보낸 세션에 잇기 — 이름(예전 이름 포함) · 한 번 본 PID |
| `lib/procs.mjs` | `ps` · `lsof` · `tmux list-panes` 결과. 무거워서 6초 동안 재사용(`createProcesses`) |
| `lib/tmux.mjs` | tmux 다루기: 창 목록(`listPanes`) · 프로세스의 창 찾기(`findPane`) · 화면 읽기(`capture`) · 입력(`sendText` · `sendKey`) · 새 세션(`newSession`) |

### lib — 기록 · 사용 한도 (화면 요청에 답하기)

| 파일 | 하는 일 |
|---|---|
| `lib/history-api.mjs` | 세션 열쇠로 어댑터 · 기록 파일을 찾아 읽기 창 기록(`promptHistory`) · 전체 기록 검색(`searchHistory` — 한 번에 하나, 새 검색이 오면 하던 것은 멈춤(409) · 검색어 200자 상한, 점검 G1) · 오늘 한 일(`daySummary`). 크기가 같으면 다시 읽지 않는 캐시. 경로 처리 함수 `getHistory` · `getDay` · `getSearch` |
| `lib/usage-bridge.mjs` | 상태줄 다리 켜기 · 끄기 · 켜질 때 맞추기(`enableUsage` · `sync`) · 상태줄 파일 읽기(`readStatusFiles` · `usageState`) |
| `lib/dialog.mjs` | 화면 맨 아래를 보고 선택창인지(`hasDialog` · `detectDialog`), 입력 칸이 떴는지(`inputReady` — 첫 프롬프트를 넣을 때), 폴더 신뢰 창인지(`isTrustPrompt`), 공식 상태와 엇갈렸는지(`dialogMismatch`). 입력칸(가로줄 + `> `)보다 위는 답변이라 보지 않아요 |
| `lib/rules.mjs` | 「읽는 규칙」 항목: 기록 목록 → 종류 · 켤 때/열면서 · 토큰 어림(글자 ÷ 3) · 고친 날 · 읽은 뒤 바뀜(고친 때 > 기록 시각) · 없어짐(`ruleItems`), 기록 없는 세션은 공식 문서 규칙으로 어림(`estimateRules` — 홈에서 멈춤 · @가져오기 4단계 · paths 규칙 빼기 · AGENTS.md 는 CLAUDE.md 없을 때) |
| `lib/rules-api.mjs` | 「읽는 규칙」 경로 `/api/rules` · `/api/rules/open` · `/api/rules/peek`(모두 lock gate): 열 때만 · 목록은 내용 없이, 열기 · 앞부분 보기는 { key, 번호 } → 서버가 목록에서 다시 찾아 진짜 경로가 홈 안(또는 관리 정책 파일)인 보통 파일만(`ruleFile`) · 앱은 표에 있는 것만 · 앞부분은 앞 64KB · 40줄, `lib/secret-mask.mjs` 로 비밀 꼴 가림 · 다른 도구는 unsupported |
| `lib/secret-mask.mjs` | 비밀 꼴 가리기(`maskLines`): 알려진 토큰 꼴(sk- · ghp_ · xox · AKIA · AIza · JWT) · 긴 16진수 · 섞인 긴 덩어리 · 주소 `?token=` 값 · 이름이 비밀인 값(이름은 남김) · 개인 키 블록 |
| `lib/usage.mjs` | 토큰 수 세기(`usageOf` · `addUsage`) |
| `lib/status.mjs` | 상태줄 다리가 세션마다 남기는 파일 정리(`pruneStatusFiles`) |

### lib — 명령 · 터미널 창

| 파일 | 하는 일 |
|---|---|
| `lib/commands.mjs` | `/api/cmd/<이름>` 처리 표(`createCommands`). tmux 가 필요한 명령은 세션 찾기 · tmux 확인을 앞에서 한 번에 |
| `lib/spawn.mjs` | 새 세션 claude 인자(`newSessionArgs`, 첫 프롬프트 없음) · 첫 프롬프트 넣기(`deliverFirstPrompt`: 입력칸이 보이면 tmux 버퍼로 — 인자는 `ps` 에 보여서, 점검 C5) · 연 세션 기억(`createSpawned`: 이름 · 첫 프롬프트 기다림 / 못 넣은 글은 상태 `firstPrompts` 로 화면 「새 작업」 창의 첫 프롬프트 칸에 돌려놓고 ack · 30분 뒤 지움) |
| `lib/term-sessions.mjs` | 대시보드에서 연 일반 터미널(어댑터 아님 — 기록 파일이 없다): tmux 창의 표식(`@ad_term` 번호 · `@ad_info` 이름 · 폴더, base64url)으로만 알아보기(`readMark`) · 로그인 셸 정하기(`loginShell`: 절대 경로 · 실행 가능할 때만, 아니면 `/bin/zsh` · `-l` 은 받는 것이 확인된 셸에만) · 카드 만들기(`createTermSessions`: 안에서 claude · codex 가 돌면 터미널 카드는 접고 그 세션에 `term` 을 붙임). 상태는 앞에서 도는 명령 이름만 본다. 닫기 · 이름 바꾸기는 `lib/tmux.mjs` 가 표식을 tmux 안에서 다시 확인한 뒤에만 |
| `lib/open-dir.mjs` | 폴더를 VS Code · Cursor · Finder 로 열기(`openDir`), 설치된 앱 찾기(`detectEditors`) |
| `lib/env.mjs` | 환경 점검(`createEnvCheck`) · 시작 로그 안내(`startupNotices`) |
| `lib/term-api.mjs` · `lib/term-control.mjs` | 터미널 창: tmux 제어 모드(`tmux -C`, `openControl`)로 붙어 받은 세션의 화면을 상태 연결(`/events`)에 `term` 이벤트로 싣는다. 연결마다 추측할 수 없는 번호(`hello`)를 주고, 열기(첫 화면 크기도 같이) · 닫기 · 입력 · 크기 · 가려짐(`/api/term/*` POST)은 그 번호와 연 로그인이 맞을 때만. 자리가 모자라면 가려졌다고 알린 탭의 것부터 비운다(`makeRoom`). 상태 연결이 끊기면 그 연결의 tmux 연결도 정리. 브라우저가 주소당 연결을 6개까지만 열어 대시보드 탭은 6개부터 막힌다(탭마다 상태 연결 하나). 붙기 · 끊기 · 크기 바꾸기는 `lib/tmux.mjs:inLine` 으로 tmux 서버마다 한 번에 하나씩(아래 「tmux 한 줄」). 셸 꾸밈이 보내는 창 이름 신호(ESC k)는 화면으로 보내기 전에 걷어낸다(`dropNames`) |
| `lib/node-check.mjs` | 켤 때 Node 버전 확인(`nodeCheck`): engines 보다 낮으면 한국어 안내 후 종료, 지원 끝난 버전(짝수 LTS 중 18 · 20, 홀수 전부 — `isEol`)은 한 줄 안내. bin · server.mjs 가 맨 앞에서 `checkNode()` 를 부른다(불러오기만 해서는 아무것도 안 함) |
| `lib/launch.mjs` | 켠 방법(npx · 설치된 명령 · 저장소)에 맞는 다시 켜기 명령(`startCommand`) · 포트 충돌 안내(`portInUseMessage`) |
| `lib/lock.mjs` | 한 번에 하나만(`createLock`) — 복구를 두 번 눌러도 한 번만 |

### lib — 요청 · 응답

| 파일 | 하는 일 |
|---|---|
| `lib/body.mjs` | 요청 본문 읽기(`readBody` · 실패하면 응답까지 하는 `jsonBody`) · 올린 파일 저장(`saveUpload`) · 실패 응답(`bodyFail`). 너무 큼 413 · 끊김 499 · 디스크 오류 500 을 구분 |
| `lib/uploads.mjs` | 터미널 창에 붙여 넣은 파일의 폴더 · 25MB 상한 · 14일 지나면 지우기(`pruneUploads`) |
| `lib/respond.mjs` | 응답 모양(`sendText` · `sendJson`), 시스템 오류를 한국어 문장으로(`friendly`) |
| `lib/i18n.mjs` · `lib/i18n-en.mjs` · `lib/i18n-en-lock.mjs` · `lib/i18n-en-term.mjs` | 서버 문구의 언어: 원문은 한국어, 내보낼 때 영어 사전으로(`tr`). 화면 요청은 `X-Dashboard-Lang`(SSE 는 `?lang=`), 브라우저가 바로 연 주소는 Accept-Language, 터미널 · macOS 알림 · 상태줄은 `lib/lang-pref.mjs`(화면 설정에서 고른 값 `~/.agent-dashboard/settings.json` 의 lang, 600 · `/api/lang` → 없으면 `LANG`). ko 만 한국어, 그 밖은 영어 |
| `lib/validate.mjs` | 요청 값 검사(`isObject` · `validDate` · `KEY_RE`) |
| `lib/paging.mjs` | 기록을 80개씩 나눠 보내기(`pageHistory`) |

### lib — 보안 · 파일

| 파일 | 하는 일 |
|---|---|
| `lib/token.mjs` | 비밀 토큰 파일 읽기 · 만들기 · 옛 자리에서 옮기기(`loadToken`) |
| `lib/auth.mjs` | 로그인(`createAuth`): 로그인 링크(`loginUrl` · `/login`) · 쿠키 확인(`loggedIn`) · 서버 확인 답(`/hello`). 토큰은 HMAC 열쇠로만 |
| `lib/login-open.mjs` | `agent-dashboard open`(`openLogin`): 127.0.0.1 · [::1] 서버가 진짜인지 확인한 뒤 로그인 링크를 브라우저로 |
| `lib/paths.mjs` | 데이터 폴더(`DATA_DIR`) · 시험 모드(`TEST_MODE`) · 폴더 안 검사(`isInside` · `isInsideReal`) · 화면용 `~` 줄이기(`tildify`) |
| `lib/perms.mjs` | `~/.agent-dashboard` 아래 폴더를 700 · 파일을 600 으로 좁히기(`tightenTree` · `tightenFiles`) |
| `lib/claude-settings.mjs` | `~/.claude/settings.json` 을 안전하게 고치기(`updateJson` — rename 직전 ino · mtime 재확인), 상태줄 켜기 · 끄기(정확한 경로만) · 백업 최근 5개(`pruneBackups`) · 최상위 `model` 줄 읽기만(`modelOf`) |
| `lib/atomic-write.mjs` | 파일 한 번에 바꾸기(`writeAtomic` · `writeAtomicIn`): 난수 임시 파일 `wx` → fsync → rename — 링크를 따라 쓰지 않음(점검 C7) |
| `lib/bridge.mjs` | 상태줄 다리를 `~/.agent-dashboard/bin` 에 복사해 등록(`enableBridge` · `syncBridge`) |

### lib — 복구 · 알림 · 한도

| 파일 | 하는 일 |
|---|---|
| `lib/recent.mjs` | 꺼진 세션 다시 열기: 최근 7일 떠 있던 세션 기억 · 종료된 세션에 reopen 표시(`createRecent` · `liveEntries`) |
| `lib/restore.mjs` | 재시동 복구: 떠 있는 tmux 세션 목록 저장(`saveSnapshot`) · 다시 띄우기(`restoreSessions`) |
| `lib/restore-cli.mjs` | 한 줄 명령 복구(`restoreAll`) — `agent-dashboard restore` 가 씀 |
| `lib/runner.mjs` | 실행기: 서버가 죽으면 다시 켜기(`createRunner`) · 로그 5MB 넘으면 `.1` 로 돌리기 |
| `lib/notify.mjs` | 무엇을 언제 알릴지(`createNotifier`) · macOS 알림 인자(`osascriptArgs`) · 설정 파일 |
| `lib/notify-api.mjs` | 알림 설정 값을 들고(`createNotifyApi`) 틱마다 알리기(`tick`) · 경로 `/api/notify` · `/api/notify/test` |
| `lib/housekeeping.mjs` | 켤 때 · 6시간마다 정리(`startHousekeeping`): 권한 600 · 14일 지난 올린 파일 · 30일 지난 한도 기록 · 상태줄 파일 · settings 백업 최근 5개 |
| `lib/limits.mjs` | 예전 계정 한도 추이 하루 파일 정리만(`pruneLimits`, 30일 — 추이 기록 · 그래프는 간추리기 2에서 없앰) |
| `lib/autostart.mjs` | 로그인 시 자동 실행(macOS LaunchAgent): `autostart on · off · status` · 판정 `inspect` · 포트 확인 `portBusy`. npx 캐시에서는 거절, 넘기는 환경 변수는 정해 둔 것만(KEEP_ENV) |
| `lib/update-check.mjs` | 새 버전 알림: 켤 때 하루 한 번 npm 에 최신 버전 번호만 물음(고정 주소 · 3초 · 끄기 `DASHBOARD_NO_UPDATE_CHECK`). **밖으로 나가는 유일한 연결** |
| `lib/session-lock.mjs` | 세션 잠금 본체(`createSessionLock`): 비밀번호 scrypt(`~/.agent-dashboard/lock.json` 600) · 이름 + key 로 잠김 · 브라우저마다 20분 풀림 · 틀림 막기 · 밖으로 보내는 판에 내용 빼기(`view` · `redactSession`) · 이름 바꾸기 따라가기(`renamed`) · 초기화(`resetLock`) · 파일이 있는데 읽지 못하면 잠금 없음이 아니라 마지막으로 읽은 내용(없으면 모두 잠금)으로 두고 파일에 쓰지 않음 |
| `lib/lock-api.mjs` | 잠금 경로 `/api/lock/*`(상태 · 풀기 · 다시 잠그기 · 잠그기 · 빼기 · 풀린 세션 내용) · 잠긴 세션의 기록 · 변경 · 터미널 화면 막기(`blocked`, 423) · 명령용 `deniedFor` |
| `lib/old-share.mjs` | 예전 실시간 공유(0.1.14~0.1.21)가 남긴 터널 표식 · 프로세스를 켤 때 한 번 정리(`cleanOldShare`) — 몇 판 뒤 뺄 것 |

### lib — 계정 · 모델 · 부하

| 파일 | 하는 일 |
|---|---|
| `lib/accounts.mjs` | 여러 계정 · tmux 서버(설정한 것만): `DASHBOARD_CLAUDE_DIRS` · `DASHBOARD_TMUX_SOCKETS` 검사(홈 아래 · 링크 밖 금지 · 내 소유) |
| `lib/models.mjs` | 모델 별칭을 `claude --help` 에서 읽기(버전이 바뀔 때만 다시, 못 읽으면 기본 목록 fable · opus · sonnet · haiku + 환경 점검 안내) · 실제 모델 이름 풀기(`claude-opus-5-5` → 「Opus (5.5)」) |
| `lib/proc-load.mjs` | 세션별 CPU · 메모리: procs 의 ps 결과에서 세션 루트 + 자손 합계, CPU 는 누적 시간 차이(코어 하나 = 100%), 무거움 꼬리표는 두 번 연속 규칙 |
| `lib/sysload.mjs` | 컴퓨터 전체 CPU · 메모리(10초마다): 머리 칩 「CPU N/100% · 메모리 x/16GB」, macOS 는 vm_stat · 메모리 압력 |
| `lib/env-report.mjs` | 환경 점검 「점검 결과 복사」 글: 허용 목록으로 버전 · 단계 · 코드만(경로 · 세션 이름 · 토큰 없음) |
| `adapters/claude/format.mjs` · `adapters/codex/format.mjs` | 기록 · 세션 파일 형식이 바뀌면 환경 점검 경고(모르는 type 만으로는 알리지 않음, 확인한 Claude Code 버전과 함께) |

### lib — 작은 도구

| 파일 | 하는 일 |
|---|---|
| `lib/git-commits.mjs` | 셸 명령 글자에서 커밋 제목 꺼내기(`commitMessages`) — 기록 형식과 상관없는 명령 해석이라 lib(오늘 한 일이 씀) |
| `lib/history-core.mjs` | 기록 읽기 공용: 새로 붙은 줄만 읽기(`createIncremental` — 같은 파일은 한 번에 하나 · 파일이 바뀌면 처음부터) · 마지막 턴 시작 찾기(`findTurnStart` · `readTurnTail`) · 턴으로 묶기(`addTurnEvent`) |
| `lib/util.mjs` | 파일 끝 줄들 · 앞에서 맞는 첫 줄 읽기(`readTailLines` · `findHeadLine`) · JSON 한 줄 읽기(`parse`) · 답변 이어 붙이기(`joinReply`) |
| `lib/filecache.mjs` | 수정 시각 · 크기가 같으면 지난 내용 재사용(`createFileCache`) |
| `lib/lru.mjs` | 최근에 쓴 것만 남기는 캐시(`createLru`) |
| `lib/serial.mjs` | 같은 파일 일은 한 번에 하나씩(`createSerial`) — [7절](#7-겪은-일에서-배운-점) 참고 |
| `lib/demo.mjs` · `lib/demo-en.mjs` | 데모 모드 가짜 데이터(`demoState` · `DEMO_SESSIONS`). 영어 요청(lang=en)엔 대화 · 기록 · 하루 요약 · tmux 화면까지 영어 판(`demoEn` — 상태의 `en` 은 live-feed 가 영어 탭에만) |

### bin — 실행 명령

| 파일 | 하는 일 |
|---|---|
| `bin/agent-dashboard.mjs` | 실행 명령: 그냥 실행 · `start` = 서버, `run` = 실행기, `restore` = 재시동 복구, `open` = 로그인 링크로 열기 |
| `bin/statusline.mjs` | 상태줄 다리 원본. Claude Code 가 상태줄을 그릴 때 넘겨 주는 값(대화 창 · 한도)을 파일로 남겨요 |
| `bin/agent-dashboard.mjs autostart` | 위 실행 명령의 하위 명령: 로그인 시 자동 실행 켜기 · 끄기 · 상태(`lib/autostart.mjs`) |

### scripts — 출시 뒤 시험 (npm 패키지에는 안 들어감)

| 파일 | 하는 일 |
|---|---|
| `scripts/smoke-npx.mjs` | 새 사용자 첫 실행 시험: 빈 임시 홈에서 npm 에 올라간 판을 `npx` 로 켜 로그인 · 보안 · 권한 · tmux 없을 때를 검사(`.github/workflows/smoke.yml` 이 출시 뒤 자동으로) |
| `scripts/npx-retry.mjs` | 위 시험의 재시도 규칙: npm 이 새 판을 아직 모르면(ETARGET · E404) 30초 뒤 다시, 확인 요청 실패는 종류를 남기고 1초 뒤 한 번 |

### public — 화면

`index.html` 이 `js/` 파일을 **번호 순서대로** 불러요. 모두 같은 전역(한 페이지 안에서 함께 쓰는 변수 공간)을 써서, **뒤 파일이 앞 파일의 함수를 불러요.** 예를 들어 `17-live.js` 의 `connect` 는 `15-notify.js` 의 `notifyChanges`, `13-controls.js` 의 `render` 를 불러요. 여러 파일이 같이 쓰는 상태(`state` · `selected` · `envData` …)와 도우미(`fmtTok` · `modelName` …)는 맨 앞 `01-core.js` 에 있어요.

| 파일 | 하는 일 |
|---|---|
| `00-dict-page.js` · `00-dict-ui.js` · `00-dict-ui2.js` | 한국어 사전(영어 원문 → 한국어): index.html 고정 글자 · 화면 js 글자 |
| `00-i18n.js` | 화면 언어(`LANG`: agent-deck 의 lang → 브라우저 언어 ko 면 한국어, 그 밖 영어) · `t('원문', {값})` · index.html 글자 바꿔 끼우기 · `<html lang>` |
| `00-md.js` | 답변 마크다운 일부만 그리기(`md`) · 글자 안전하게 바꾸기(`esc`) |
| `00-prefs.js` | 브라우저 저장값(agent-deck): 읽을 때 키마다 모양 검사(`cleanPrefs` · `PREF_SHAPE` — 객체가 아니면 통째로 기본값, 틀린 키만 지우고 고쳤으면 바로 저장) · `pref` · 저장(`savePref`) |
| `01-core.js` | 공통: 서버 요청 한 길(`apiFetch` · `api` · `apiJson`, 요청 머리글 `REQ_HEADER`, 403 이면 `loginNeeded` — 연동 카드 또는 위쪽 고정 안내, SSE 오류 판단 `sseOnError` · `probeVerdict`) · 바뀐 곳만 그리기(`setHtml`) · 토스트(`toast`) · 오래된 설정 정리(`prunePrefs`) · 대화상자(`openModal`) · 빈 상태 줄(`emptyLine` · `newSessionBtn`) · 목록 순서 · 보이는 세션(`ordered` · `visible`) · 여러 파일이 같이 쓰는 화면 상태(`view` · `envData` …) · 도우미(`fmtTok` · `modelName` · `initials`) |
| `02-load.js` | CPU · 메모리 글: 카드의 「CPU 35% · 480MB」 한 줄 · 터미널 · 읽기 창 머리의 같은 값(`renderLoad`) |
| `02-kinds.js` | 에이전트 종류 표식(머리글자 + `--kind-<id>` 색 — `kmark` · `kmarkSvg`) · 지금 떠 있는 종류만(`runningKinds`, 범례가 씀) |
| `02-lock.js` | 세션 잠금 공용: 잠긴 판 · 풀린 판 구분(`sealed` · `lockMark`) · 풀린 세션 전체 상태 덮어쓰기(`lockOverlay` · `lockClear`) — 목록 · 조직도 · 두 창이 같이 씀. 세션을 여는 한 길(`openSession`: 잠겼으면 비밀번호 창부터, 터미널로 열 수 있으면 `29-term-split.js`, 아니면 읽기 창) |
| `02-map-cards.js` | 조직도 카드 안쪽 그림(아이콘 타일 · 상태 점 · 두 줄까지 이름 · CPU · 메모리 · 자물쇠 · 「기억」 알약, 나머지는 마우스 설명)과 글자 폭 어림(`textW` · `fitW` · `wrap2`), 둥근 직각 선(`elbow`) |
| `02-map-links.js` | 세션 사이 메시지 선: 쌍마다 하나(`linkPairs` 가 겹치는 쌍을 통로 층으로 나눔) · 숫자 알약 자리(`pillX` — 나무 선을 피함) · 방향마다 투명한 선(마우스 · 메시지 점이 따라감) |
| `03-graph.js` | 첫 화면을 채우는 조직도(`buildTree` · `layout` · `renderGraph`) · 맞춤 · 이동 · 확대(`autoFit` · `applyView`) |
| `04-list.js` | 왼쪽 세션 목록(`renderList` — 활성/종료 탭 · 접힌 띠 · 좁은 화면 서랍, 터미널 창에 열린 세션 표시는 `termSeen`) · 종료 탭 아래에 잇는 오래된 세션(`loadOlder` · `olderHtml` — `/api/recent/list` 는 탭을 열 때와 다시 연 뒤에만) · 「N초 전」만 따로 갱신(`updateAgo`) |
| `06-history.js` | 읽기 창: 세션 고르기(`select`) · 기록 읽기(`loadHistory`) · 창 그리기(`renderRead` · 아래 안내와 「다시 열기」 `viewNoteHtml`) · 세션 정보(`renderInfo` · 다른 터미널에서 들어가는 명령 `attachCommand`) · 요청 말풍선(`askBubble`) · 코드 복사(`copyCode`) · 「새 작업」 창의 모델 목록(`fillModels`) |
| `07-center.js` | 조직도(머리 아래 전체 바탕) 다루기: 가려진 고른 노드만 보이는 칸으로(`revealSel` · `glideTo`) · 키 + · - · 0 확대 · 제자리(`zoomBy` · `recenter`) · 마우스 올린 노드 강조 · 상태가 바뀐 노드 빛남 · 메시지 점(`msgDots` · `msgDot`) · 노드 등장 · 퇴장(`nodeMoves`) |
| `09-attach.js` | 터미널 창에 붙여 넣은 파일 올리기(`uploadFile`) |
| `10-env.js` | 환경 점검 화면(`renderEnv`) · 없는 도구면 단추 끄기(`applyTools`) |
| `11-usage.js` | 계정 사용 한도: 범례 Claude Code 항목 안 「5시간 68% 남음 · 주간 79% 남음」(`usageHtml`, 짧은 꼴 같이) · 남은 양 팝업(`limitsHtml` · `showLimits`) · 사용 한도 보기 스위치(`setUsage` · `toggleUsage`) |
| `12-panel.js` | ⋯ 메뉴 · 「새 작업」 창(`openSpawn` · Claude Code / 터미널) · 세션 종료 확인(`askClose`) · 읽기 창 기록 그리기(`renderHistory`) · 닫기(`closeRead`) · 넣지 못한 첫 프롬프트 돌려놓기(`restoreFirstPrompts`) · 폴더 열기 메뉴(`openDirMenu`) |
| `13-controls.js` | 전체 다시 그리기(`render`) · 조직도 위 두 무리(왼쪽 위 상태 칩 · 왼쪽 아래 범례 `renderKinds`)가 보이는 칸에 맞게 짧은 꼴(`floatSync` · `fitShort`) · 목록 탭(`setListTab`) · 「더 볼 게 있는 곳」 말풍선(`data-tip` → `tipShow` · `tipHide`, 올림 · 누르기 · Enter · Esc) |
| `14-collapse.js` | 넓은 화면 목록 접기 · 기억(`setFold`) · 읽기 · 터미널 창이 열린 동안 목록을 맨 위 창 안으로 옮기기(`02-lock.js` 의 `panelPlace` — 모달 밖은 누를 수 없어서) · 열린 세션 표시(`panelMark`) · 좁은 화면의 목록 서랍(`setPeek`) |
| `15-notify.js` | 알림 판단 · 설정(`notifyChanges` · `saveNotifyCfg`) |
| `16-restore.js` | 재시동 배너(`renderRestore`) · 「다시 열기」 뒤 살아났는지(`checkLaunched`) |
| `17-live.js` | 서버와 실시간 연결(`connect`) · 바뀐 세션만 온 조각 합치기(`applyPatch`) |
| `18-search.js` | 맨 위 기록 검색칸(combobox · 칸 아래 결과 목록 — `runSearch` · `gsPick`) |
| `19-day.js` | 오늘 한 일(`loadDay` · `dayMarkdown`) |
| `20-keys.js` | 키보드 단축키(`nextKey` · `moveCursor` · `openCursor`) |
| `23-lock.js` | 세션 잠금 화면: 잠그기 창 · 비밀번호 창(`askUnlock`) · 풀린 동안 ⋯ 메뉴의 「지금 잠그기」 · 설정의 「잠긴 세션」 목록 |
| `24-rename.js` | 세션 정보 창 이름 바꾸기: 저장하면 `/api/cmd/rename`(서버가 `/rename` 을 보냄) · 읽기 전용 이유 · 저장 전 주의 · 「바꾸는 중」 |
| `26-rules.js` | 「읽는 규칙」: 조직도 Claude 세션 칸마다 「기억」 알약(늘 · 잠긴 세션은 비밀번호 창이 먼저, 풀릴 때까지 `/api/rules` 를 부르지 않음) → 창. 창 위 에디터 고르기 한 곳(기억) · 켤 때 · 열면서 두 덩어리 · 요약 · 파일마다 한 줄(이름 · 폴더 · 종류 · 토큰 · 고친 날 — 색은 고친 날에만) · 줄을 누르면 앞 40줄(`/api/rules/peek`, 번호만 보냄) · ↗ 고른 에디터로 열기 |
| `27-term-esc.js` | 터미널 창에서 Esc: 작업 중인 세션이면 2초 안에 두 번 눌러야 보냄(`termEsc`) |
| `28-term.js` | 터미널 하나(`termStart` · `termStop`): xterm.js 로 그리기 · 친 키를 차례대로 보내기 · 붙여넣기 · 크기 맞추기 · 끊기면 다시 붙기 · 가려진 탭은 5분(`TERM_HOLD`) 동안 이어 보고 그 뒤 끊었다가 돌아올 때 새 화면부터. 상태를 터미널마다 따로 들어(`terms`) 키 · 글이 다른 칸으로 가지 않음 |
| `29-term-split.js` | 터미널 창(`openTermView` · `closeTermView`)과 한 페이지에 칸 1 ~ 5개(`TERM_MAX`, 00-prefs.js) — 연 세션 모두는 `deck`, 보는 페이지의 칸은 `panes`(`pageAt`). 보는 페이지만 서버에 연결하고, 넘기면 앞 페이지는 보기만 끊는다(닫기가 열기보다 먼저 나가 서버의 탭당 5개를 넘지 않음). ＋(`#tv-add`)로 하나씩 늘고, 닫거나 끝나면 당겨서 준다(`paneLay` 하나가 맞춤 — 남는 칸은 다시 연결하지 않고, 크기는 움직임이 끝난 뒤 한 번). 카드 · 알림으로 연 세션은 누른 칸을 바꾼다. 자리는 시계 방향(3칸은 첫 칸이 왼쪽 두 줄, 4번째는 그 아래, 5칸은 같은 폭 세 줄에 다시 첫 칸이 왼쪽 두 줄 — `06-dialog.css`). 칸이 지워지거나 옮겨지면 말풍선을 닫고, 칸 단추에는 `title` 을 두지 않는다. 잠긴 칸은 글자까지 지우고 자리를 지킨다. 기억은 세션 열쇠(`pref.termSplit`)와 보던 페이지(`pref.termPage`)만. tmux 밖 세션의 읽기 창은 칸을 둔 채 그 위에 뜬다(`readOver`). 좁은 화면은 한 칸 |
| `30-term-drag.js` | 칸 자리 바꾸기(`paneSwap` 하나): 머리를 끌어 다른 칸에 놓기(Pointer Events · 5px 부터) · ⋯ 의 「길게 보기」(3 · 5칸). 칸 차례만 바꿔 `paneLay` 에 맡기므로 다시 연결하지 않고, 크기는 달라진 칸만 맞춘다. Esc · 창 초점 잃음 · 칸 구성이 바뀜(`pane-still`)이면 그만둔다 |
| `31-term-shell.js` | 터미널 안에서 claude · codex 를 켜고 끌 때 그 칸이 같은 터미널의 새 세션을 따라가기(`paneHeir` — 다른 페이지의 칸도) · ＋ 의 「세션 고르기」: 아직 안 연 세션 · 새 작업(누른 칸의 폴더를 채운 창 — 잠긴 세션이면 비움) · 새 터미널(창 없이 바로, 12-panel 의 `spawnNow`) — 만든 세션은 고르던 자리에 |
| `32-term-pages.js` | 터미널 창의 페이지 넘기기: 위 띠 가운데 ⌃(이전) · 아래 띠 가운데 ⌄(다음)와 그 옆 1/2. 둘 다 자리를 지키고 갈 수 없는 쪽만 꺼진다(한 페이지면 다 없다). `pane-page` 를 듣고 단추를 맞추고, `pane-turn` 을 들으면 앞 페이지의 겉모양만 베껴(`.tv-old`) 위아래로 움직인다 — 연결은 `paneLay` 가 바로 바꾼다 |
| `33-term-width.js` | 칸 너비 조정: 열 사이의 틈(`.tv-gap`)을 끌거나 초점을 두고 ← →, 두 번 누르면 처음 너비(`TERM_COLS`, 00-prefs.js). 격자의 열 너비만 바꾸고 tmux 크기는 손을 뗄 때 너비가 바뀐 칸만 한 번 보낸다. 최소 너비(`TERM_COL_MIN` 240px)는 격자가 지켜(`paneGrid`, 29) 창 크기 · 목록 접기에 따로 할 일이 없고, 그만한 자리가 없으면 모든 열이 같은 너비. 기억(`pref.termWidth`)은 칸 수마다 비율로 |
| `34-season.js` | 계절 배경(⋯ 메뉴, `pref.season` — 없으면 끔): canvas 하나를 보이는 자리로 옮긴다 — 터미널 창이 열려 있으면 `#term-view` 의 칸들 뒤(`--z-behind`), 아니면 `main` 의 `#graph` 앞 형제(카드 뒤). 흐린 조각은 켤 때 한 번 그려 두고(그림자로 — 사파리에 canvas filter 가 없다) 초당 15번 옮기기만. 끔이면 canvas · 타이머 · 감시 없음, 탭 숨김 · 「동작 줄이기」 · 다른 창이 위에 뜬 동안은 멈춘 그림. 부담은 조각 수 · 해상도가 아니라 화면을 다시 합치는 횟수에서 온다(30 → 15 로 줄여 절반) |

모양(`css/`)도 `index.html` 이 **번호 순서대로** 불러요(`<link>`). 뒤 파일이 앞 파일을 덮을 수 있어서, 좁은 창 · 동작 줄이기(`@media`)는 맨 뒤 `12-narrow.css` 하나에만 둬요.

| 파일 | 모양 |
|---|---|
| `00-base.css` | 색 · 글꼴 변수(`:root`) · 화면 틀(body 격자) · 단추 · 입력 칸 같은 공통 컨트롤 |
| `01-header.css` | 머리 · 머리 단추가 여는 팝업(알림 설정) · 사용 한도 팝업(`#limits-pop`, 범례 위로 열림) |
| `02-list.css` | 왼쪽 목록 카드 · 접힌 띠 · 가장자리 접기 단추 · 재시동 복구 안내 |
| `03-graph.css` | 조직도 바탕 · 카드 · 선 · 세션 사이 메시지 선 · 메시지 점 · 폴더 열기 메뉴 |
| `04-read.css` | 읽기 창(기록 · 안내) · ⋯ 메뉴 · 세션 정보 · 마크다운 글 |
| `06-dialog.css` | 대화상자 · 토스트 · 로그인 필요 안내 |
| `07-onboarding.css` | 첫 실행 안내 · 환경 점검 |
| `08-lock.css` | 세션 잠금: 이름 앞 자물쇠 · 비밀번호 창 · 잠그기 창 · 잠긴 세션 목록 |
| `09-search.css` · `10-day.css` | 맨 위 기록 검색 · 오늘 한 일 |
| `11-center.css` | 조직도 위 두 무리(상태 칩 · 범례 + 한도, 반투명 면 `--float-bg` · 짧은 꼴 `.short`) · 노드 강조 · 빛남 · 등장 · 퇴장 기준점 |
| `12-narrow.css` | 좁은 창 · 휴대폰 · 동작 줄이기(`@media`) — 모든 구역의 덮어쓰기 |

터미널 창의 모양은 `06-dialog.css` 에 있어요. `public/vendor/xterm/` 은 고치지 않은 xterm.js 원본이에요(`test/vendor.test.mjs` 가 지문으로 지켜요).

### test

126개 파일, 707개 테스트예요(2026-12-23 기준). 「무엇을 지키나」는 [6절](#6-테스트-지도)에서 따로 봐요.

---

## 3. 파일끼리 주고받는 것

### createXxx(deps) — 필요한 것만 이름 붙여 받기

`lib/` 의 큰 모듈은 `createXxx(deps)` 모양이에요. 서버가 필요한 것만 객체로 넘기고, 모듈은 그 이름으로만 써요. 좋은 점:

- 그 모듈이 **무엇에 기대는지** 머리 주석의 `deps:` 목록만 보면 알아요.
- 테스트에서 가짜를 넣기 쉬워요(`test/commands.test.mjs` 는 가짜 tmux 를 넣어요).
- **바뀌는 값은 함수로** 받아요. 예를 들어 `hasState: () => Boolean(latest)` — 값을 그대로 넘기면 넘긴 순간의 값에 묶이니까, 부를 때마다 지금 값을 보게 해요.

대표 다섯 개:

| 만드는 함수 | 받는 것(일부) | 돌려주는 것 |
|---|---|---|
| `lib/state.mjs:createStateBuilder` | `adapters` · `tmux` · `processes` · `readStatus()` · `usageState(status)` · `keepCaches(listed)` | `buildState` · `projectName` · `dialogIssues` (상태 없는 `matchProcesses` · `mergeStatusline` 은 파일에서 바로 내보냄) |
| `lib/dialog-watch.mjs:createDialogWatch` | `tmux` | `dialogPass` · `dialogIssues` |
| `lib/peer-links.mjs:createPeerLinks` | `adapters` | `buildLinks` |
| `lib/commands.mjs:createCommands` | `tmux` · `findSession(key)` · `sessions()` · `hasState()` · `claudeBin()` · `recent` · `restoreLock` · `openDir` · `spawned` · `lockRenamed` · `onChanged()` | 명령 하나를 처리하는 함수(서버에선 `handleCommand`) |
| `lib/procs.mjs:createProcesses` | `adapters` · `tmux` | `processes(sig)` · `panes(sig)` · `invalidate()` |
| `lib/history-api.mjs:createHistoryApi` | `adapters` · `sessions()` · `projectName(cwd, s)` | `promptHistory` · `searchHistory` · `daySummary` · `keepCaches` + 경로 처리 함수 |
| `lib/live-feed.mjs:createLiveFeed` | `buildState()` · `afterBuild(state)` · `scanMs` | `start` · `stop` · `latest()` · `invalidate()` + 경로 처리 함수 `openEvents` · `getPerf` |
| `lib/term-api.mjs:createTermApi` | `findSession(key)` · `loggedIn(req)` · `loginOf(req)` · `deniedFor(req)` (시험: `open` · `checkMs`) | `link`(상태 연결이 열릴 때) · `route` · `closeAll` · `count` |
| `lib/notify-api.mjs:createNotifyApi` | `demo` · `file` (시험: `platform` · `run`) | `tick(sessions)` · `route` · `test` |
| `lib/runner.mjs:createRunner` | `command` · `cwd` · `logFile` · `restartMs` · `burst` · `logMax` | `stop(signal)` · `done` · `pid` |

### 2초 틱: 상태를 만들어 보내는 흐름

```
lib/live-feed.mjs:tick  (2초마다, 끝나면 setTimeout 으로 다음 틱 — server.mjs 가 feed.start())
 └─ lib/state.mjs:buildState
     ├─ 어댑터 liveSessions()        떠 있는 세션 목록(빠름) → 「구성 서명」 만들기
     ├─ 어댑터 scan()                 기록 파일 목록
     ├─ lib/procs.mjs processes(sig) · panes(sig)   구성이 같으면 6초 재사용
     ├─ matchProcesses                기록 ↔ 프로세스 짝짓기
     ├─ sessionsFromRecords           세션 카드(describe 로 요약, tmux 창 붙이기)
     ├─ orphanSessions                기록이 아직 없는 막 띄운 세션
     ├─ dialogPass                    tmux 화면을 보고 선택창이면 「승인 필요」(lib/dialog-watch.mjs)
     ├─ buildLinks                    세션 사이 메시지(회색 화살표, lib/peer-links.mjs)
     └─ mergeStatusline               상태줄 다리 값(정확한 대화 창 · 한도)
 ├─ latest = 결과                    ← 명령은 이 「마지막 상태」(feed.latest())를 기준으로 대상을 찾아요
 ├─ afterBuild(server.mjs): notify.tick · saveSnapshot · recent.observe(데모가 아닐 때)
 └─ JSON 이 지난번과 다르면 열린 SSE 연결(clients) 모두에 보냄
```

- SSE(Server-Sent Events, 서버가 브라우저로 한쪽 방향으로 계속 보내는 연결) 연결은 `lib/live-feed.mjs:openEvents` 가 받아요. 처음 한 번은 전체 상태를 보내고, 그 뒤로는 `tick` 이 바뀐 것만 보내요.
- 바뀐 게 없으면 아무것도 보내지 않아요. 그래서 화면이 조용할 땐 네트워크도 조용해요.
- 명령이 성공하면 `server.mjs:postCommand` 가 `processes.invalidate()` 를 불러 6초 캐시를 비우고, `feed.invalidate()` 로 다음 틱에 바로 다시 보내게 해요.

### 화면 쪽 흐름

```
17-live.js:connect  — EventSource('/events?lang=ko|en')  (로그인 쿠키가 같이 감 · 주소에 비밀 없음)
 ├─ onmessage(새 상태 또는 바뀐 세션만 온 조각)
 │   ├─ 17-live.js:applyPatch          (조각이면 지난 상태에 합침 — 못 합치면 다시 연결)
 │   ├─ 15-notify.js:notifyChanges    (알림 판단 · 탭 제목 숫자)
 │   ├─ state = 새 상태
 │   ├─ 01-core.js:prunePrefs          (오래 못 본 세션 열쇠 정리)
 │   ├─ 16-restore.js:renderRestore    (재시동 배너)
 │   ├─ 10-env.js:finishBoot           (처음 한 번: 연동 중 화면 닫기 · 환경 점검)
 │   ├─ 「갱신 시각」 글자
 │   ├─ 13-controls.js:render          (목록 · 조직도 · 읽기 창 다시 그리기 — 바뀐 곳만)
 │   │    └─ 조직도가 다시 그려지면 07-center.js 의 MutationObserver: 상태 바뀐 노드 빛남 · msgDots(메시지 점) · nodeMoves(등장 · 퇴장)
 │   └─ 06-history.js:select           (막 띄운 세션이 나타났거나, 고른 세션에 새 요청이 오면)
 ├─ hello · term 이벤트                (터미널 창 몫 → live-hello · live-term 으로 28-term.js 에, 세션 열쇠로 그 칸에만 — 연결 번호 · 화면 글)
 └─ onerror                            (서버가 꺼짐 → 「재연결 중…」, 멈췄으면 /api/perf 로 403 인지 확인)
```

---

## 4. 요청 하나가 지나가는 길

### 예 ① 터미널 창에서 승인 「1」 을 누른다

1. **키 누름** — `public/js/28-term.js` 의 xterm 이 글자 `1` 을 주면 `termSend` 가 줄에 넣고(`termQueue` — 한 번에 하나씩 보내 차례가 섞이지 않게) `/api/term/input` 을 불러요. 싣는 것은 세션 열쇠 · 친 글자 · 이 탭의 상태 연결 번호(`hello` 로 받은 값)뿐이에요.
2. **요청 만들기** — `public/js/01-core.js:apiFetch` 가 `fetch` 로 POST 를 보내요. 로그인 쿠키는 브라우저가 붙이고, 화면은 `X-Dashboard-Request: 1` 만 넣어요. 403 이면 「로그인이 필요해요 — <어느 터미널>에서 「… open」을 실행하면 …」 안내가 떠요(`loginNeeded`). 명령은 서버가 뼈대 `<html data-open-cmd>` 에 켠 방법의 짧은 꼴로 적어 주고(저장소 = 그 폴더의 터미널, npx · 설치 = 아무 터미널, 절대 경로 없음), 로그인 전이면 `data-login="need"` 라 화면이 요청을 보내지 않고 바로 안내해 콘솔에 403 이 남지 않아요(`lib/launch.mjs:markIndex` · `openWhere`).
3. **보안 헤더** — `server.mjs` 의 `onRequest`(127.0.0.1 · [::1] 두 서버가 같이 씀)가 모든 응답에 `SECURITY_HEADERS` 를 먼저 붙여요.
4. **입구 검사** — `server.mjs:handle`
   - Host 가 `ALLOWED_HOSTS`(`localhost:포트` · `127.0.0.1:포트`)가 아니면 403
   - `/api/` 로 시작하면 `authorized` 로 출처(Origin · Sec-Fetch-Site) · 머리글(`X-Dashboard-Request`) · 로그인 쿠키(`lib/auth.mjs:loggedIn`) 검사, 틀리면 403
5. **경로 표** — `ROUTES` 에서 `prefix: '/api/term/'` 줄을 찾아 `lib/term-api.mjs` 의 `route` 로 가요.
6. **본문 읽기** — `lib/body.mjs:jsonBody` → `readBody`(실패 응답은 `bodyFail`). 너무 크면 413, 끊기면 499(응답 없이 소켓만 닫음), 모양이 틀리면 400.
7. **입력 검사** — `lib/term-api.mjs`
   - 연결 번호가 살아 있는 상태 연결의 것이고 그 연결을 연 로그인과 같은지, 그 연결에서 이 세션을 열어 둔 동안인지 봐요. 번호가 다르면 410, 닫힌 세션이면 409
   - 세션은 화면이 보낸 열쇠로 `latest` 에서 다시 찾아요. tmux 창이 없거나 바뀌었으면 409, 64KB 를 넘으면 413
8. **tmux 로** — 이미 붙어 있는 제어 모드 연결(`lib/term-control.mjs`)이 그 창에 글자를 넣어요.
9. **화면이 돌아온다** — Claude Code 가 화면을 고치면 tmux 가 그 글을 연결로 주고, 서버는 `/events` 에 `term` 이벤트로 실어요. `17-live.js` → `28-term.js` 가 그려요. 2초 틱을 기다리지 않아요.
10. **상태도 바뀐다** — 다음 틱의 `buildState` 가 선택창이 사라진 것을 보고 `working` 으로 바꿔 보내면 조직도의 색이 바뀌어요.

종료 · 이름 바꾸기 · 새 세션 같은 명령은 5번에서 `prefix: '/api/cmd/'` 줄로 갈라져 `server.mjs:postCommand` → `lib/commands.mjs` 로 가요. 첫 상태가 아직이면 503, tmux 창이 없으면 409 이고, 성공하면 프로세스 캐시를 비우고 다음 틱에 꼭 다시 보내게 해요.

### 예 ② 세션 기록 파일에 새 줄이 생긴다

1. Claude Code 가 `~/.claude/projects/<폴더>/<세션ID>.jsonl` 끝에 한 줄을 더해요(JSONL = 줄마다 JSON 하나).
2. 다음 `tick` → `buildState` → `sessionsFromRecords` → `lib/state.mjs` 안의 `describe(s)`.
   - 파일 크기 · 수정 시각이 지난번과 같으면 캐시(`describeCache`)를 그대로 써요.
3. 달라졌으면 어댑터의 `describe` 로 가요 — `adapters/claude.mjs` 의 `describe`:
   - 읽기는 `lib/history-core.mjs:createIncremental` 이 해요. 같은 파일 읽기는 한 번에 하나씩(7절).
   - 지난번에 읽은 위치(`offset`)부터 **새로 붙은 줄만** 읽어요. 100MB 파일도 매번 처음부터 읽지 않아요. 처음 한 번은 마지막 턴 시작부터(`findTurnStart`).
   - 마지막 줄이 아직 반쯤 쓰였으면 거기까지는 읽지 않아요(`completeLineEnd`).
   - 줄마다 어댑터의 `applyLine` 으로 요약 상태(마지막 요청 · 답변 · 지금 쓰는 도구 …)를 고쳐요.
4. 세션 카드가 바뀌었으니 `tick` 의 JSON 비교에서 「다름」 → SSE 로 보내요.
5. 화면: `connect` 의 `onmessage` → 선택한 세션에 새 요청이 왔으면 `select` 로 기록을 다시 읽고, `render` 로 다시 그려요.

---

## 5. 보안 검사는 어디서 일어나나

모두 「이 Mac 의 내 브라우저만, 그리고 내가 의도한 것만」을 위한 검사예요. 하나가 뚫려도 다음 층이 막도록 겹쳐 두었어요.

| 검사 | 어디서 | 왜 |
|---|---|---|
| 127.0.0.1 · [::1] 에만 열기 | `server.mjs` 의 `server.listen(PORT, '127.0.0.1')` · `server6.listen(PORT, '::1')` | 같은 와이파이의 다른 기기가 접속하지 못하게. 이 컴퓨터의 다른 주소로 붙어 보는 테스트가 있어요(`test/server.test.mjs`). [::1] 도 같이 여는 건 다른 프로그램이 먼저 [::1]:포트 를 열면 브라우저의 `localhost` 가 그쪽(가짜 화면)으로 갔기 때문(2026-11-17 점검 C2). 이미 차 있으면 이유를 알리고 종료 코드 1로 끝나요 — 경고만 하고 계속 돌면 열린 탭이 그쪽에 로그인 쿠키를 보낼 수 있어서(2026-11-18 보안 검토). IPv6 가 없는 Mac(`EADDRNOTAVAIL` 등)은 이유만 남기고 127.0.0.1 로 계속. 로그인 링크는 [::1] 결과가 난 뒤에 찍어요(`test/login-open.test.mjs`) |
| 보안 헤더 | `lib/respond.mjs:SECURITY_HEADERS` (`server.mjs:onRequest` 맨 앞) | CSP(`script-src 'self'` · `connect-src 'self'` · `object-src 'none'` · `base-uri 'none'` · `form-action 'self'`, 2026-11-17 점검 A3 — XSS 가 생겨도 남의 · 인라인 스크립트가 돌지 않고 밖으로 못 보냄. style 은 화면 코드의 막대 폭 때문에 인라인 허용) · 다른 사이트가 이 화면을 숨은 iframe 으로 띄워 단추를 누르게 속이는 클릭재킹 막기 · 내용 종류 짐작 금지(nosniff) · 다른 곳으로 갈 때 주소 안 붙이기(`Referrer-Policy: no-referrer`) |
| Host 검사 | `server.mjs:handle` + `ALLOWED_HOSTS` | DNS 리바인딩(나쁜 사이트 주소가 내 컴퓨터 127.0.0.1 을 가리키게 바꾸는 공격) 막기 |
| 출처 검사 | `server.mjs:authorized` | 내 브라우저에 열린 다른 웹사이트가 보낸 요청 거절: Origin 이 있으면 이 서버여야 하고, `Sec-Fetch-Site` 가 있으면 `same-origin` 이어야 해요. 같은 Mac 의 다른 포트 페이지(`localhost:3000`)는 「같은 사이트」라 쿠키가 같이 가서, SameSite 만으론 못 막는 것을 이걸로 막아요 |
| 로그인 쿠키 | `server.mjs:authorized` → `lib/auth.mjs:loggedIn` | `/events` 와 `/api/*` 전부. 쿠키 `ad_session_<포트>=<만료>.<서명>`(HttpOnly · SameSite=Strict · Path=/ · 7일, 2026-11-18 에 30일에서 줄임). 서명은 토큰을 열쇠로 한 HMAC(`종류|포트|만료`)이라 값이 새어도 토큰은 모르고, 서버를 다시 켜도 통하며, 토큰 파일을 지우면 모두 끊겨요. 모양 · 길이를 먼저 보고 일정한 시간 비교(비ASCII 값도 500 없이 403 — 점검 A1). 경로 표(`ROUTES`)를 읽어 모든 경로를 로그인 없이 불러 보는 테스트가 있어요 — 경로가 늘면 따라가고, `/events` · `/api/` · 로그인 없는 두 경로(`/login` · `/hello`) 밖은 실패(`test/server.test.mjs`). 서버를 여는 곳(`createServer` · `listen`)은 `server.mjs` 하나(`test/conventions.test.mjs`) |
| CSRF 머리글 | `server.mjs:authorized` · `01-core.js:REQ_HEADER` | `/api/*` 는 `X-Dashboard-Request: 1` 이 있어야 해요. 다른 사이트의 form · img · script 요청은 이 머리글을 붙일 수 없어요(붙이려면 CORS 사전 확인이 필요한데 허락하지 않음). SSE(`/events`)는 머리글을 못 붙여 쿠키 · 출처만 |
| 로그인 링크 | `lib/auth.mjs:loginUrl` · `loginRoute`(`/login`) · `lib/login-open.mjs`(`agent-dashboard open`) | 화면 파일에는 토큰이 없어요 — 예전엔 `index.html` 에 넣어서 같은 Mac 의 다른 계정 · 프로세스가 `curl` 한 번으로 얻었어요(점검 C1). 토큰 파일(600)을 읽을 수 있는 이 계정만 링크(`/login?t=<만료>.<서명>`, 10분)를 만들고, 들어오면 쿠키를 주고 `/` 로 303 — 주소창 · 기록엔 `/` 만. `open` 은 넘기기 전에 127.0.0.1 · [::1] 의 서버에 무작위 값을 보내 토큰 서명으로 답하는지(`/hello`) 확인해, 서버가 꺼진 사이 포트를 잡은 다른 프로그램에게 링크를 주지 않아요(C3). 켤 때 로그에도 10분짜리 링크를 남겨요(지나면 쓸모없음). 링크는 한 번만 — 쓴 링크 값을 만료까지 메모리에 기억해 두 번째부터 「이미 쓴 링크예요」 403(로그 · `open` 인자에 남은 링크의 재사용 막기, 2026-11-18 보안 검토. 서버를 다시 켜면 잊지만 10분이면 끝) |
| 토큰 파일 | `lib/token.mjs:loadToken` | `~/.agent-dashboard/token`(600). 링크면 거절, 새로 만들 땐 `link` 로 붙여 두 서버가 동시에 켜도 값이 하나 |
| 터미널 창 | `lib/term-api.mjs` | 다른 `/api/*` 와 같은 쿠키 · 출처 · CSRF 머리글 검사에 더해, 열기 · 입력 · 크기는 추측할 수 없는 상태 연결 번호와 그 연결을 연 로그인이 맞아야 해요. 대상은 목록에 있는 tmux 세션뿐(화면은 열쇠만 보냄). 열려 있는 동안 1초마다 로그인 · 잠금 · 대상을 다시 봐서 달라졌으면 끊고, 화면은 그려 둔 글자까지 지워요. 동시에 tmux 연결 10개 · 상태 연결(탭)마다 5개 · 세션마다 탭 4개(넘으면 가려진 탭 것을 비우고, 없으면 새로 여는 것만 429), 한 번에 64KB. 창을 닫으면 우리 연결만 닫아요 — 닫을 때 세션이 꺼질 수 있는 tmux 설정이면 아예 열지 않아요 |
| 화면 밖 언어 설정 | `lib/lang-pref.mjs:createLangRoute`(`/api/lang`) | POST 는 `ko` · `en` 만 받아(그 밖 400) `~/.agent-dashboard/settings.json`(600)의 `lang` 만 원자적으로 바꾸고 다른 키는 그대로. 데모는 파일에 쓰지 않음 |
| 로그인 · 쿠키의 남은 위험 | — | ① 쿠키는 포트를 가리지 않아, 로그인한 브라우저로 같은 Mac 의 다른 포트 페이지(`localhost:3000`)를 열면 그 페이지의 서버가 쿠키를 받아요. 그 서버(다른 프로그램)가 쿠키를 우리 서버에 그대로 보내면 7일 동안 통해요 — 브라우저 요청은 출처 검사로 막지만, 서버끼리 보내는 건 못 막아요. 이름 · 서명에 포트를 넣어 다른 대시보드(데모 4646)와는 섞이지 않고, 쿠키 값으로 토큰을 알아낼 수는 없어요. 막으려면 토큰 파일을 지우고 다시 켜기(모든 로그인 끊김). ② localhost 권한이 있는 브라우저 확장은 화면을 조작할 수 있어요(HttpOnly 라 쿠키 값은 못 읽음). ③ 이 계정과 같은 사용자로 도는 프로그램은 원래 토큰 파일을 읽을 수 있어요. ④ 서버가 꺼진 사이 같은 포트를 다른 프로그램이 잡으면, 열린 탭의 자동 재연결이 쿠키를 그쪽에 보낼 수 있어요 — 7일로 줄였고, 의심되면 토큰 파일을 지우고 다시 켜기(모든 로그인 끊김) |
| 화면 파일 경로 | `server.mjs:serveStatic` + `lib/paths.mjs:isInside` | `public/` 안의 일반 파일만. 폴더를 열다 서버가 죽던 경로도 막음 |
| 올린 파일 이름 | `lib/body.mjs:saveUpload` | 저장할 폴더와 이름은 서버가 정해요. 화면이 보낸 이름은 다듬어 뒤에 붙일 뿐이라 uploads 밖에 쓸 수 없어요 |
| 폴더 열기 | `lib/commands.mjs` 의 `open-dir` 명령 | 지금 목록에 있는 세션의 폴더만 |
| 홈 아래 폴더(링크 풀기) | `lib/paths.mjs:isInsideReal` ← `spawn` · `open-dir` · `lib/restore.mjs:restoreSessions` | 글자로 홈 아래인지 + 링크를 푼 실제 폴더도 홈 아래인지. `~/x → /etc` 같은 링크로 홈 밖에서 세션을 띄우거나 폴더를 열지 못하게 |
| 복구 | `lib/commands.mjs` 의 `recent-restore` | 화면은 세션 ID 만 보내고, 폴더 · 이름은 서버가 기억한 목록에서만 |
| 본문 상한 | `lib/body.mjs:readBody` · `saveUpload` | 큰 요청은 413 한 번, 그 뒤 본문은 쌓지 않음. 끊기면 바로 정리(`.part` 안 남김) |
| 셸을 거치지 않기 | `lib/tmux.mjs`(`execFile` · `spawn` 인자 배열) · `lib/spawn.mjs:newSessionArgs` | 글자가 명령으로 해석되지 않게. 첫 프롬프트는 인자가 아니라 입력칸에 붙여 넣어 `ps` 에 안 보이고 `--permission-mode …` 같은 글도 옵션이 아님. 새 터미널은 늘 홈 폴더에서 열고 셸은 서버가 정한다 — 브라우저가 보낸 폴더 · 명령은 읽지 않음(`lib/term-sessions.mjs:newTerm` · `loginShell`) |
| tmux 한 줄 | `lib/tmux.mjs:inLine` ← `term-api` 의 붙기 · 끊기 · 크기, `pasteText` · `newSession` · `closeTerm` | tmux 3.6 까지는 `tmux -C` 가 붙는 도중에 다른 알림이 나가면 서버가 세션째 죽어요(이슈 4980, 3.7 에서 고침). 그래서 우리가 알림을 만드는 일은 서버(소켓)마다 하나씩, 붙기는 첫 답까지 · 끊기는 프로세스가 끝날 때까지 기다려요. 답이 없으면 붙기 2초 · 줄 5초 뒤 다음으로. 다른 프로그램이 만드는 알림까지는 막지 못해요 |
| 붙여넣기 버퍼 | `lib/tmux.mjs:pasteText` | 보낼 때마다 새 이름(`agent-deck-<무작위>`)으로 넣고 붙이면서 지움(`-d`), 붙이기가 실패해도 지움. 두 세션에 거의 동시에 보내도 글이 섞이지 않고 tmux 에 남지 않게 |
| 슬래시 명령 한 줄 | `lib/tmux.mjs:sendText` · `isSlashLine` | `/rename 새 이름` 같은 한 줄은 붙여넣기 대신 `send-keys -l -t <창> -- <글>` 로 쳐 넣고 Enter(붙여 넣은 글은 Claude Code 가 명령으로 안 봐서). `-l` 이라 「Enter」 · 「C-c」 같은 글이 키 이름으로 읽히지 않고, `--` 라 글이 옵션으로 읽히지 않아요. 여러 줄은 붙여넣기 그대로(`test/tmux.test.mjs`) |
| 상태줄 명령 | `lib/bridge.mjs:bridgeCommand` | 경로에 따옴표 · `$` · `` ` `` 등이 있으면 켜지 않음(설정 파일 속 명령에 끼어들지 못하게) |
| 보내는 글의 제어 문자 | `lib/tmux.mjs:cleanText` ← `sendText` | `\n` · `\t` 를 뺀 C0 제어 문자와 DEL 을 지우고 보내요(첫 프롬프트 · 터미널 창의 붙여넣기 · `send-keys -l`). ESC 나 붙여넣기 끝 신호(`ESC[201~`)가 섞이면 붙여넣기 밖으로 빠져 키 입력으로 읽힐 수 있어서(2026-11-18 보안 검토) |
| settings.json 고치기 | `lib/claude-settings.mjs` | 링크 거절 · 깨진 JSON 이면 안 씀 · 쓰기 직전 다시 읽기, 그리고 rename 바로 앞에서 원본의 ino · mtime · 크기를 다시 봐요 — 그 사이 Claude Code 가 썼으면 다시 읽어 한 번 더, 그래도 다르면 쓰지 않고 409(남의 쓰기를 덮지 않게). 기본 모델(`"model"`)은 읽기만 하고 고치지 않아요. 상태줄 끄기 · 켜짐 확인은 명령의 끝 인자가 우리 다리 경로와 **정확히** 같을 때만 — 옛 규칙(이름에 `agent-dashboard` + `statusline.mjs`)은 켤 때 옛 경로를 옮기는(sync) 데만. 켜기 전 백업 `settings.backup.<시각>.json` 은 최근 5개만(켤 때 · 정리 작업, 링크는 따라가지 않음) |
| 파일 권한 | `lib/perms.mjs:tightenTree` · `lib/runner.mjs` 의 `openLog` · `lib/body.mjs:saveUpload` | 폴더 700, 파일 600. 예전에 넓게 만든 폴더 · 하위 폴더(uploads/<날짜> · status · limits · bin)와 파일도 켤 때 좁힘(넓히지는 않음 — mkdir 의 mode 는 이미 있던 폴더엔 닿지 않아서). 링크는 따라가지 않음 |
| 로그 | `lib/respond.mjs:logPath` · `lib/runner.mjs`(`LOG_MAX`) | 요청 오류 로그에는 경로만(`?token=` · `?q=` 를 남기지 않음). server.log 는 5MB 를 넘으면 `.1` 로 한 번 돌려 디스크를 채우지 않음(600 그대로) |
| 올린 파일 정리 | `lib/uploads.mjs:pruneUploads` | 14일 지나면 삭제(스크린샷에 민감한 화면이 남지 않게) |
| 시험 모드 조건 | `lib/paths.mjs:TEST_MODE` | `DASHBOARD_TEST=1` 이고 데모가 아닐 때만 `DASHBOARD_HOME` 등 시험용 값을 읽어요. 평소엔 무시 — 환경 변수 하나로 토큰 위치를 바꾸지 못하게 |
| 오류 문장 | `lib/respond.mjs:friendly` · `server.mjs` 의 500 처리 | 시스템 오류 원문(경로가 섞일 수 있음)은 로그에만, 화면엔 짧은 한국어 |

---

## 6. 테스트 지도

`npm test` = `node --test test/*.test.mjs`. 테스트는 세 종류예요.

### 단위 테스트 — 함수 하나를 가짜 값으로

서버를 띄우지 않고 함수만 불러요. 빠르고, 실패하면 어디가 틀렸는지 바로 보여요.

| 파일 | 지키는 것 |
|---|---|
| `test/dialog.test.mjs` | 선택창 감지: 맨 아래 안내 문구만, 대화 속 같은 문구에 속지 않기 |
| `test/term-control.test.mjs` · `term-ui.test.mjs` · `term-esc.test.mjs` · `term-split.test.mjs` | 터미널 창: 제어 모드 글 풀기 · 연결 번호 · 상한 · 잠김/로그아웃이면 끊기 / 키 차례 · 붙여넣기 · 크기 / 작업 중 Esc 두 번 / 나눠 보기: 키 · 글 · 붙여넣기가 그 칸에만, ＋ 로 1 → 4 · 취소, 닫을 때 당기기, 끌어서 맞바꾸기 · 그만두기, 잠긴 칸, 기억, 왼쪽 목록과 함께 |
| `test/history.test.mjs` · `describe.test.mjs` · `day.test.mjs` | 기록 읽기 · 답변 이어 붙이기 · 커밋 제목 · 오늘 한 일 |
| `test/concurrent.test.mjs` | 같은 세션을 동시에 불러도 한 번 부른 결과와 같음(7절) |
| `test/adapters.test.mjs` | 어댑터마다 필수 함수 · describe/history 결과 모양(`adapters/index.mjs` 머리 주석과 같게) |
| `test/codex.test.mjs` · `claude-cache.test.mjs` · `claude-fields.test.mjs` | Codex 답 이어 붙이기 · 파일 교체(inode) · 합성 응답 · 기록 폴더 환경 변수 · 요청 가르기 |
| `test/dialog-watch.test.mjs` · `peer-links.test.mjs` | 선택창 감시 · 세션 사이 메시지를 상태 조립 없이 바로(못 읽은 화면은 엇갈림 아님 · 같은 엇갈림은 한 번 · 사라진 PID 기억) |
| `test/state.test.mjs` | 상태 조립: 기록 · 프로세스 짝짓기(`matchProcesses`), 작업 중 · 대기 · 끝남, 대화 창 크기 추정, 선택창 두 틱에 한 번 · 엇갈림 두 번 연속, 세션 사이 메시지, 상태줄 덮어쓰기(`mergeStatusline`) |
| `test/commands.test.mjs` | 명령 표: 409 · 400 · 503 문장, tmux 로 무엇을 보내는지(가짜 tmux) |
| `test/token.test.mjs` · `perms.test.mjs` · `paths.test.mjs` | 토큰 파일 · 권한 600/700 · 폴더 안 검사 |
| `test/auth.test.mjs` · `test/login-open.test.mjs` (4690 · 4691) | 로그인 링크 10분 · 쿠키 7일 · 포트 · 서명 위조 · 이상한 값 / open 이 127.0.0.1 · [::1] 의 가짜 서버에 링크를 넘기지 않음 · 서버가 [::1] 도 열고 차 있으면 종료 코드 1 · 실행 명령 open 으로 실제 로그인 |
| `test/body.test.mjs` | 본문 상한 413 · 끊긴 요청 · `.part` 안 남김 · 실패 응답(`bodyFail` — 낯선 오류 문구는 안 보냄) |
| `test/live-feed.test.mjs` | 틱: 첫 상태 · 바뀐 것만 SSE · `invalidate` 면 다시 · 탭을 닫으면 안 보냄 · `afterBuild` 실패 틱은 안 보냄 · 기간 400/204 · 성능 값 |
| `test/notify-api.test.mjs` · `housekeeping.test.mjs` | 알림 설정(데모는 메모리만 · 값 검사 400 · 파일 600 · osascript 인자 배열 · macOS 밖은 안 보냄) · 켤 때 정리(하나가 실패해도 나머지는 함) |
| `test/claude-settings.test.mjs` · `bridge.test.mjs` | 설정 파일을 깨뜨리지 않고 고치기, 링크 거절, 가짜 동시 쓰기(fsync 를 바꿔 끼움) → 한 번 더 · 409, 끄기는 정확한 경로만, 백업 5개 |
| `test/uploads.test.mjs` | 올린 파일 14일 정리: 날짜 폴더 안 폴더 · 링크에도 멈추거나 밖을 지우지 않기 |
| `test/conventions.test.mjs` | 코드 규칙(화면 번호 순서 · 파일 크기 · 모듈 경계 · 셸 안 거치기 · 직접 fetch · 토큰 자리 · 머리 주석 · 테스트 짝). 남은 위반은 허용 목록(줄어들기만) — [CONVENTIONS](CONVENTIONS.md) 3부 |
| 그 밖 | `md` · `keys` · `limits` · `notify` · `paging` · `recent` · `respond` · `spawn` · `usage` · `filecache` · `live` · `history-api` · `usage-bridge` · `tmux` · `procs` · `open-dir` · `restore-cli` |

### 데모 서버 테스트 — 진짜 서버를 데모 모드로

`test/server.test.mjs` 가 `DEMO=1` 로 서버를 4699 포트에 띄워요(HOME 은 임시 폴더 — 데모도 `demo-token` 을 만들어서). 보안 층(Host · Origin · 토큰 · 보안 헤더 · 화면 파일 경로)이 실제 HTTP 에서 막히는지, 그리고 내 화면이 쓰는 주소(`localhost:포트` Host · 같은 출처 Origin)는 열리는지 봐요. 데모는 명령을 실행하지 않아서 안전해요.

### 시험 서버 테스트 — 「실제 모드」를 가짜 세상에서

데모는 명령을 맨 앞에서 끝내 버려서, 명령이 tmux 로 무엇을 보내는지는 볼 수 없어요. 그래서:

- `DASHBOARD_TEST=1` + 임시 홈 폴더(`DASHBOARD_HOME`) + 임시 토큰 파일 → 내 `~/.claude` · `~/.agent-dashboard` 는 건드리지 않아요.
- `PATH` 맨 앞에 `test/fake-bin`(가짜 `tmux` · `claude` · `ps` · `lsof` · `open` · `xdg-open` · `osascript`)을 둬요. 가짜 명령은 받은 인자를 기록 파일에 적고, 정해 둔 답을 돌려줘요(`test/fake-bin/_fake.mjs`). 진짜 명령은 절대 부르지 않아요.

| 파일 | 지키는 것 |
|---|---|
| `test/live-server.test.mjs` (4697) | 종료 · 이름 바꾸기 · 새 세션 · 복구가 tmux 에 정확히 무엇을 보내는지, 업로드 600, 상태줄 다리 옮기기, 홈 밖 링크 거절, 승인 필요 → 틱 → macOS 알림(가짜 osascript, 시험 모드에서만 `DASHBOARD_FAKE_MAC=1` 로 리눅스도) |
| `test/live-commands.test.mjs` (4695) | 선택 창일 때 종료 409 · 복구 N개 · 설정 파일 깨짐/링크 409 · 폴더 열기(홈 밖 · 없는 폴더) |
| `test/missing-tools.test.mjs` (4696) | tmux 가 없을 때 서버가 뜨고 한국어로 안내하는지 |
| `test/runner.test.mjs` (4694) | 실행기: 다시 켜기 · 간격 늘리기 · 포트 충돌 멈춤 · 신호 전달 · 복구는 띄우기만 |

시험 포트는 파일마다 따로예요. 겹치면 안 돼요.

| 포트 | 쓰는 곳 |
|---|---|
| 4545 · 4646 | 실제 대시보드 · 화면 확인용 데모(테스트는 쓰지 않음) |
| 4692 | `launch`(포트 충돌 안내 — 이 포트를 먼저 잡아 둠) |
| 4694 | `runner` |
| 4695 | `live-commands` |
| 4696 | `missing-tools` |
| 4697 | `live-server` |
| 4698 | `paths`(공백 · 한글 폴더의 데모) |
| 4699 | `server`(데모) |

서버를 띄우는 테스트는 `test/_helpers/` 를 써요: `server.mjs`(startServer — 자식이 먼저 꺼지면 바로 실패, 끌 땐 종료까지 기다림) · `tmp.mjs`(임시 폴더, 프로세스 끝에 지움) · `http.mjs` · `until.mjs` · `vm.mjs` · `live-home.mjs`(시험 서버의 임시 홈).

### 「되돌리면 실패」 확인

새 동작을 넣으면 테스트를 추가하고, **고친 코드를 일부러 되돌려서 그 테스트가 실패하는지** 봐요. 실패하지 않으면 테스트가 아무것도 지키지 못하는 거예요.

- 예: 첫 상태 전 503 을 지우면 `test/commands.test.mjs` 의 503 테스트가 실패해요.
- 예: 가짜 `ps` 의 첫 호출을 늦추는 `FAKE_PS_FIRST_DELAY_MS` 로 「경쟁 순간」을 매번 만들어요. 운에 맡기지 않아요.
- 경쟁(두 일이 거의 같은 순간에 일어나 순서가 바뀌는 문제)은 매번 재현되지 않을 수 있어요. 그럴 땐 재현 못 했다고 솔직히 적어요.

GitHub Actions(`.github/workflows/test.yml`)가 push · PR 마다 Ubuntu · macOS × Node 18 · 20 · 22 · 24 에서 `npm test` 를 돌려요.

---

## 7. 겪은 일에서 배운 점

### 프로세스 끄기 사고 — 「내가 띄운 것만 끈다」

- **무슨 일:** 데모 서버를 끄려고 `pkill -f "^node server.mjs$" -P 1` 을 썼어요. macOS 에서는 `-f` 와 `-P` 가 「둘 중 하나라도」로 묶여서, 부모가 1인 프로세스 수십 개(tmux 밖 Claude 세션 · 에디터 · 브라우저 탭)가 함께 꺼졌어요.
- **배운 점:** 이름이나 조건으로 찾아서 끄지 않아요. **띄울 때 PID(프로세스 번호)를 적고 그 번호만** 꺼요. 끄기 전에 대상 목록을 먼저 출력해요.
- **지키는 곳:**
  - `CLAUDE.md` 「프로세스 끄기 사고」 규칙
  - `lib/runner.mjs:createRunner` 의 `stop` — 자기가 띄운 자식에게만 신호를 보내요
  - `lib/restore-cli.mjs:restoreAll` — 띄우기만 하고 끄지 않아요. `test/runner.test.mjs` 가 tmux 인자에 kill 이 없는지 확인해요
  - 테스트도 가짜 서버가 적은 PID 파일 값으로만 정리해요(`test/runner.test.mjs`)

### 증분 캐시 동시 호출 — 「같은 파일 일은 차례로」

- **무슨 일:** 기록 · 지금 답변 · 검색이 같은 세션 기록을 거의 동시에 불렀어요. 둘 다 같은 `offset` 에서 새 줄을 읽어 캐시에 더해서, 답변 문단과 요청이 두 번씩 붙었어요.
- **배운 점:** `await` 사이에는 다른 호출이 끼어들 수 있어요. 「읽은 위치」 같은 공유 상태를 고치는 일은 한 번에 하나씩 해야 해요.
- **지키는 곳:** `lib/history-core.mjs:createIncremental` 이 `lib/serial.mjs:createSerial` 로 같은 파일 · 같은 목적(describe · history · peers)의 읽기를 차례로 해요. Claude · Codex 어댑터가 모두 이걸 써요. `test/concurrent.test.mjs` 가 「동시에 3번 = 한 번」을 확인해요.

### 첫 상태 전 경쟁 — 「화면이 본 것과 명령이 본 것이 다르다」

- **무슨 일:** 서버를 켜자마자 `/events` 는 상태를 따로 만들어 화면에 세션을 보여 줬어요. 그런데 명령은 `latest`(틱이 만든 상태)만 보는데, 그건 아직 비어 있었어요. 그래서 승인을 눌러도 「tmux 밖 세션」 409 로 잘못 거절됐어요. 테스트가 6번 중 2번 실패해서 드러났어요.
- **배운 점:** 같은 정보를 두 곳이 따로 가지면 잠깐 어긋날 수 있어요. 「아직 준비 안 됨」을 따로 알려 줘야 해요.
- **지키는 곳:** `lib/commands.mjs` 가 `hasState()` 가 거짓이면 503 「읽는 중」. `test/commands.test.mjs` 와 `test/live-server.test.mjs`(가짜 `ps` 첫 호출 지연 + `/api/recent` 의 `loading` 기다리기).

### 경로 접두사 — 「startsWith 만으로는 폴더 안이 아니다」

- **무슨 일:** 「`~/.agent-dashboard/uploads` 로 시작하나」만 봤더니 `uploads-x` 같은 옆 폴더도 통과했어요. 홈 폴더 검사도 `/Users/me-other` 를 통과시켰어요. 공백 · 한글이 든 폴더에선 `URL.pathname` 이 `%20` 으로 남아 경로가 틀리기도 했어요.
- **배운 점:** 경로는 `path.resolve` 로 정리한 뒤 「같거나, 끝에 `/` 를 붙인 것으로 시작하나」를 봐야 해요. 파일 위치는 `fileURLToPath` 로 구해요.
- **지키는 곳:** `lib/paths.mjs:isInside` · `isInsideReal` · `dirOf` 하나로 모았어요. `test/paths.test.mjs` 가 지켜요.

---

## 8. 주말에 같이 볼 것

### 앞 번호 파일이 뒤 번호 파일을 부르는 곳

화면 js 는 번호 순서대로 불러오고 「뒤 파일이 앞 파일 것을 쓴다」가 규칙이에요([코드 규칙](CONVENTIONS.md) ④).

- **let · const 는 예외 없이 0곳**이에요. let · const 는 정의한 줄이 실행되기 전에 쓰면 ReferenceError(TDZ)라서, 여러 파일이 같이 쓰는 상태는 `01-core.js` 에 모았어요(2026-11-16, 28곳 → 11곳). 옆 패널을 없앤 뒤 1곳만 남았어요.
- 남은 1곳은 **서로 부르는 function** 이에요. 읽기(06)와 그리기(12)가 고리처럼 서로 불러서, 번호를 어떻게 바꿔도 한쪽은 앞→뒤가 돼요. function 은 끌어올려져(hoisting) 불러오기가 끝난 뒤 부르면 안전해요.

| 파일 | 부르는 이름 → 정의된 파일 | 되돌아오는 길(고리) |
|---|---|---|
| `06-history.js` | `renderHistory` → 12 | 12 가 06 `loadHistory` |

- 이 목록은 `test/conventions.test.mjs` 가 지켜요(검사기 `test/_helpers/front-deps.mjs`). 새로 생기면 실패하고, 고친 곳은 허용 목록에서 지워야 해서 줄어들기만 해요. let · const 는 허용 목록 없이 0 이어야 해요.
- 예전에 이 표를 「27곳 · let/const 12」로 적었는데 손으로 센 실수였어요(실제 28 · 11).

### 같이 정할 것(보류 중)

- **세션 카드 안 단추 구조** — 카드(role=button) 안에 ✕ 단추가 들어가 있어요(ARIA 권장과 어긋남). 카드의 이름을 진짜 단추로 바꾸는 쪽이 맞아요.

다 읽었다면, 다음엔 `lib/state.mjs:buildState` 를 처음부터 끝까지 따라가 보세요. 이 문서의 2 · 3 · 4절이 한 함수 안에서 모두 이어져 있어요.
