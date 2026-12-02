# 코드 규칙 (초안)

이 저장소 코드를 고치거나 더할 때 지키는 규칙이에요. 사람과 AI 세션이 같이 봐요.

- **1부**: 지금 코드가 이미 지키고 있는 것.
- **2부**: 새로 정할 것(제안). 사용자가 정하면 1부로 옮겨요.
- **3부**: 그중 기계로 확인하는 것. `test/conventions.test.mjs` 가 지켜요.

이유는 하나예요. 코드가 깔끔해야 나중에 읽기 편해요. 파일이 작고 구역이 분명하고, 「왜」가 적혀 있으면 주말에 혼자 읽어도 따라갈 수 있어요.

2026-11-16 초안. 구조 · 보안 설명은 [코드 지도](ARCHITECTURE.md), 할 일은 [로드맵](ROADMAP.md)에 있어요.

---

## 1부. 지금 지키는 규칙

### 바탕

- **외부 패키지 0개, 빌드 없음.** Node 에 들어 있는 것만 써요(`node:fs` · `node:http` · `node:test` …). 화면도 `<script>` 로 그대로 불러요.
- **Node 18 이상.** 18 에 없는 것은 쓰지 않아요. 예: `import.meta.dirname` 대신 `fileURLToPath(new URL('..', import.meta.url))`.
- 답변 · 커밋 · 문서 · 주석 · 화면 문구 · 오류 문장은 **한국어**. 쉬운 말로 쓰고, 결과를 먼저 적어요.

### 파일과 이름

| 무엇 | 규칙 | 예 |
|---|---|---|
| 서버 쪽 파일 | `.mjs`, 소문자 낱말을 `-` 로 이음 | `lib/claude-settings.mjs` · `lib/open-dir.mjs` |
| 화면 파일 | `public/js/NN-이름.js`, 번호 순서대로 불러옴 | `04-list.js` · `17-live.js` |
| 화면 모양 | `public/css/NN-이름.css`, 번호 순서대로 불러옴(`<link>`) | `03-graph.css` · `12-narrow.css` |
| 테스트 | `test/<대상>.test.mjs`, 도우미는 `test/_helpers/` · `test/_*.mjs` | `test/paths.test.mjs` · `test/_history-full.mjs` |
| 함수 · 변수 | camelCase | `buildState` · `pruneUploads` |
| 고정값 | 대문자 + `_` | `SCAN_MS` · `ALLOWED_HOSTS` · `UPLOAD_MAX` |
| 상태를 가진 모듈 | `createXxx(deps)` 가 함수 묶음을 돌려줌 | `createCommands` · `createStateBuilder` · `createRunner` |

### 구역(모듈 경계)

```
server.mjs ──▶ lib/ · adapters/        (요청 입구 · 경로 표 · 2초 틱 · 구역 잇기)
adapters/  ──▶ lib/                    (도구별 기록 읽기. 서버를 모른다)
lib/       ──▶ lib/                    (구역별 일. 서버 · 어댑터를 모른다)
bin/       ──▶ lib/ · server.mjs       (실행 명령)
public/    ──▶ (서버 파일을 import 하지 않는다 — HTTP 로만)
```

- **보안 검사(Host · 출처 · 로그인 쿠키 · 요청 머리글)는 `server.mjs:handle` 한 곳**에서만 해요. 경로가 늘어도 검사를 빠뜨리지 않게요.
- 도구마다 다른 점은 **`adapters/` 에만** 둬요. 새 에이전트는 어댑터 파일 하나로 붙여요.
  - 어댑터가 커지면 그 도구만 아는 조각을 `adapters/<id>/` 폴더로 떼고, 입구(`adapters/<id>.mjs`)가 불러 써요. 서버 · lib 는 입구만 불러요(예: `adapters/claude/`). 여러 도구가 같이 쓸 일은 `lib/` 에 둬요(`lib/history-core.mjs` · `lib/git-commits.mjs`).
  - **예외 — Claude 전용 lib**(2026-11-18 정함): 새 세션 · 복구 · 승인 창 · 사용 한도는 지금 Claude Code 만 지원해서, 그 일은 lib 에 Claude 것으로 둬요. 새 도구가 같은 기능을 갖게 되면 그때 아래 자리로 옮겨요(미리 나누지 않아요).

    | lib 파일 | Claude 만 아는 것 | 새 도구가 생기면 옮길 자리 |
    |---|---|---|
    | `spawn.mjs` | `claude --session-id` · `--name` · `--model` 인자 | 어댑터 `newSessionArgs(o)` |
    | `restore.mjs` · `restore-cli.mjs` · `recent.mjs` | `claude --resume <ID>`, 복구 목록의 도구가 `claude` 하나 | 어댑터 `resumeCommand(e)` · 목록 항목에 `tool` |
    | `dialog.mjs` · `approval.mjs` | Claude Code 화면의 영어 안내 문구 · 선택지 모양 · 도구 이름 | 어댑터 `dialog(screen)` · `summarizeTool` |
    | `claude-settings.mjs` · `bridge.mjs` · `usage-bridge.mjs` | `~/.claude/settings.json` 상태줄 · 기본 모델 · 상태줄 값 | 어댑터 `usage` 조각 |
    | `env.mjs` | `claude --version` 등 환경 점검 줄 | 어댑터 `envItems()` |
    | `server.mjs` | `adapters/claude.mjs` 의 `unknownStatuses` 를 직접 부름 | 어댑터 목록에서 모으기 |

### createXxx(deps)

- 필요한 것만 객체로 받아요. 머리 주석의 `deps:` 목록을 보면 무엇에 기대는지 알 수 있어요(`lib/commands.mjs` · `lib/state.mjs` · `lib/env.mjs`).
- **바뀌는 값은 함수로** 받아요. 예: `hasState: () => Boolean(latest)`. 값을 그대로 넘기면 넘긴 순간의 값에 묶여요.
- 시간이 걸린 판단은 **시계를 넣을 수 있게** 해요. 예: `createNotifier({ now })` · `createLru({ now })` · `pruneUploads(dir, now)`. 테스트가 기다리지 않고 시간을 돌릴 수 있어요.

### 주석

- **파일 맨 위에 「무엇을 · 왜」를** 한두 줄로 적어요. 예: `lib/uploads.mjs` 는 「첨부 폴더와 정리. 스크린샷에 민감한 화면이 섞이기 쉬워 14일 지나면 지운다」.
- 몸통 주석은 **「왜」만** 적어요. 코드가 하는 일을 다시 말하지 않아요. 겪은 사고가 이유라면 그것도 짧게 적어요. 예: 「예전엔 폴더에서 rmSync 가 던져 정리가 멈췄다」.

### 서버 응답 · 오류

- 응답은 `lib/respond.mjs` 의 `sendText` · `sendJson` 으로 보내요. 오류는 **짧은 한국어 문장, `text/plain; charset=utf-8`** 이에요.
- 시스템 오류 원문(경로 · 영어 · `ENOENT`)은 로그에만 남기고, 화면에는 `friendly` 로 바꾼 문장을 보내요.
- 응답 코드의 뜻은 아래처럼 맞춰요.

| 코드 | 뜻 |
|---|---|
| 400 | 요청 값이 틀림 |
| 403 | 보안 검사(Host · 출처 · 로그인) |
| 404 | 없는 것 |
| 409 | 지금 상태에선 안 됨(승인 대기 중 · tmux 밖 · 다시 여는 중) |
| 413 | 너무 큼 |
| 503 | 아직 준비 중(첫 상태 전) |
| 500 | 예상 못 한 오류 |

### 파일 · 외부 명령

- `~/.agent-dashboard` 는 폴더 700 · 파일 600 이에요. 쓰기 전에 **링크면 거절**하고(`lstat`), 파일은 **`lib/atomic-write.mjs` 의 `writeAtomic`(난수 임시 파일 `wx` → rename)** 으로만 써요 — 그 자리에 링크가 있어도 따라가지 않아요(2026-11-17 점검 C7, 3부 검사: `writeFileSync` · `appendFileSync` 금지). `bin/statusline.mjs` 는 따로 실행되는 파일이라 같은 방식을 안에 둬요.
- 「폴더 안인가」는 `lib/paths.mjs:isInside` 하나로 봐요. `startsWith` 만으로는 옆 폴더(`uploads-x`)도 통과해요.
- **모듈은 import 만으로 프로세스를 끝내거나 밖에 쓰지 않아요.** `lib/` · `adapters/` 의 맨 바깥에서 `process.exit` · `console.*` · 파일 쓰기를 하지 않고, 그런 일은 함수로 내보내 부르는 쪽(`server.mjs` · `bin/`)이 불러요. 예: `lib/node-check.mjs:checkNode()` 를 bin · server.mjs 맨 앞에서 부름. 불러오기만 한 테스트가 끝나 버리거나, 읽는 사람이 「어디서 끝나는지」 찾기 어려워지지 않게요.
- 외부 명령은 **`execFile` · `spawn` 에 인자 배열**로 불러요. 셸을 거치지 않아요. 사람이 쓴 글은 stdin(`tmux load-buffer`)으로 넘겨요. 명령 인자는 `ps` 로 다른 계정에도 보여서 프롬프트 같은 글은 싣지 않아요(새 세션 첫 프롬프트도 입력칸이 뜬 뒤 붙여 넣기, 2026-11-17). 꼭 인자로 넘길 땐 `--` 뒤나 `--이름=값` 한 칸으로.
- **외부 도구의 인자를 바꿀 땐 실제 설치본으로 확인**해요: cloudflared 는 `cloudflared <같은 인자> --help` 에 「Incorrect Usage」 · 「flag provided but not defined」가 없어야 해요(연결은 생기지 않음). 도움말에 없는 「숨은 플래그」나 바이너리 문자열만 보고 넣지 않아요 — 0.1.18 에서 `tunnel` 단계에 없는 `--icmpv4-src` 를 넣어 cloudflared 가 사용법만 찍고 코드 0 으로 끝나 공유가 전혀 켜지지 않았어요(0.1.19 에서 뺌). `test/share-tunnel.test.mjs` 의 「설치본이 우리 인자를 안다」가 설치본이 있는 Mac 에서 같은 검사를 해요(CI 는 건너뜀).
- 프로세스는 **내가 띄운 것만, 적어 둔 PID 로만** 꺼요(CLAUDE.md 「프로세스 끄기 사고」). 코드도 같아요: 실행기는 자기 자식에게만 신호를 보내고, 복구는 띄우기만 해요.

### 화면(public)

- **번호 순서로 불러오고, 뒤 파일이 앞 파일 것을 써요.** 모든 파일이 같은 전역을 함께 써요.
  - 여러 파일이 같이 쓰는 상태(`drawerTab` · `canSend` · `envData` …)와 도우미(`fmtTok` · `modelName` …)는 맨 앞 `01-core.js` 에 둬요.
  - 앞 파일이 뒤 파일 것을 쓰는 곳: let · const 는 0곳, 서로 부르는 function 8곳만 남았어요(ARCHITECTURE 8절 · 아래 2부 ④).
- 서버 요청은 **`01-core.js` 의 `apiFetch`(`api` · `apiJson`) 한 길**로만 해요. 403 이면 서버가 준 「로그인이 필요해요 — … open」 안내를 한 곳에서 띄워요. 요청마다 `X-Dashboard-Request: 1` 을 붙여요(CSRF).
  - 예외는 `17-live.js` 의 연결 확인(`/api/perf`) 하나예요.
- **인라인 스크립트 · `onclick=` 같은 속성 · `javascript:` 주소를 쓰지 않아요.** CSP(`script-src 'self'`)가 막아 단추가 조용히 죽어요. 동작은 js 파일에서 `addEventListener` 로 이어요(3부 테스트).
- 서버에서 온 글자를 HTML 에 넣을 땐 **언제나 `esc()`** 를 거쳐요. 속성(`class="…"`) 자리도 마찬가지예요.
- 다시 그릴 땐 `setHtml(el, html)` 을 써서 바뀐 곳만 바꿔요. 「N초 전」처럼 자주 바뀌는 글자는 따로 고쳐요(`updateAgo`).
- 브라우저 저장 키는 `agent-deck` 하나예요. 바꾸면 사용자 설정이 초기화돼요.
- **화면 파일(`public/`)에는 토큰이 없어요.** 화면은 로그인 없이 누구나 받을 수 있어서(같은 Mac 의 다른 계정 포함)요. 로그인은 `agent-dashboard open` 의 로그인 링크 → HttpOnly 쿠키(`lib/auth.mjs`)이고, 주소 · 머리글에 토큰을 싣지 않아요(2026-11-17, 사용자 승인).
- 모양(css)도 **그 단추 · 칸이 있는 구역 파일**에 둬요(머리 단추가 여는 팝업은 `01-header.css`, 프로젝트 박스의 폴더 메뉴는 `03-graph.css`).
- **`@media`(좁은 창 · 휴대폰 · 동작 줄이기)는 마지막 파일(`12-narrow.css`)에만** 둬요. 뒤 파일의 기본 규칙이 앞 파일의 `@media` 를 거꾸로 덮지 않게, 그리고 「좁은 화면에서 무엇이 빠지나」를 한곳에서 보게요(2026-11-17).

### 화면 디자인 규칙 (2026-11-18 리디자인)

오래 켜 두고 보는 화면이라 **한눈에 꼭 필요한 것만** 보이고, 나머지는 「더 볼 게 있는 곳」 표시 · ⓘ · ⋯ 메뉴 · 도움말로 보내요.

| 항목 | 규칙 |
|---|---|
| 시선 순서 | 승인 필요 → 지금 답변 → 나머지. 머리에서 눈에 띄는 칩은 「승인 필요 N」 하나(0 이면 숨김) |
| 단계 | 글자 크기 · 굵기 · 색은 3단계까지: 메타 12px(`--faint`) · 본문 14~15px(`--text`) · 제목 · 큰 숫자 17px 이상 |
| 간격 | `--sp-1`~`--sp-6`(4 · 8 · 12 · 16 · 24 · 32)만. 같은 종류(메뉴 줄 · 카드 · 아이콘 단추)는 높이 · 모서리 · 여백을 같게 |
| 단추 | 세 가지뿐: 주(`.primary` — 에이전트 실행 · 보내기, 토큰 `--primary` 하나 · 흰빛 글자 `--on-primary`), 보조(테두리), 아이콘(`.icon-btn` — `title` + `aria-label` 필수). 누를 자리 32px 이상, 600px 이하 화면은 40px |
| 상태 | 점(`.dot-s`) + 짧은 글자, 어디서나 같은 모양 · 색. 승인만 테두리 · 면으로 눈에 띄게 |
| 반응 | 누를 것은 모두 hover · active · focus-visible(초록 테두리)이 있다. 전환은 150~200ms, 「동작 줄이기」면 끈다 |
| 빈 · 오류 상태 | 한 줄 + 할 일 하나(세션 0개 · 기록 없음 · 연결 끊김). 연결은 끊겼을 때만 보인다 |
| 문구 | 짧게. 단추는 동사 하나, 안내는 한 문장, 같은 뜻은 같은 낱말 |
| 색 · 대비 | 어두운 판 바탕은 옅은 초록기 중성 회색(`#171a19`), 본문 대비 7~10:1 · 큰 면 약 11:1 이하 · 보조 글자 4.5:1 이상. 강조 초록은 단추 · 선 · 점에만, 칸 구분은 테두리보다 면 밝기(`--surface` → `-2` → `-3`) |
| 장식 | 배경 점 · 격자 · 번짐 · 그라데이션 글자 없음. 끝없는 애니메이션은 로딩 고리(`.spinner`)만 |
| 더 볼 게 있는 곳 | 숨은 설명은 `data-tip`(+ `tabindex="0"`) 하나로: 글자는 점선 밑줄(1px dotted `--dim`) · 도움말 커서, 칩(`.badge`)은 끝에 ⓘ. 팝업이 열리는 칩 · 단추는 `.pops`(끝에 ▾). 마우스 올림만이 아니라 누르기 · Tab → Enter 로도 열리고 바깥 누름 · Esc 로 닫힌다(터치는 올릴 수 없음, `13-controls.js` 의 말풍선 하나). 단추 이름 `title` · 잘린 글자의 전체 글자는 대상 아님. 처음 쓰는 사람용 일회성 안내는 두지 않는다(`test/conventions.test.mjs`) |
| 가장자리 | 왼쪽 목록은 오른쪽 가장자리 가운데 둥근 탭(‹ / ›), 오른쪽 패널은 왼쪽 가장자리 가운데 세로 손잡이(끌기 · 두 번 누르기 · ← → · Enter). 860px 이하는 손잡이 대신 ⋯ → 「패널 닫기」 |

대비 숫자(2026-11-18, 바탕 · 목록 · 칸 · 가장 밝은 칸):

| 판 | 본문 `--text` | 보조 `--dim` | 흐린 `--faint` | 강조 글자 `--accent-text` | 주 단추 글자 |
|---|---|---|---|---|---|
| 어두운 | 9.9 · 9.3 · 8.5 · 7.6 | 7.2 · 6.8 · 6.2 · 5.5 | 6.2 · 5.9 · 5.4 · 4.8 | 8.6 · 8.1 · 7.4 · 6.6 | 5.0 |
| 밝은 | 9.5 · 10.0 · 8.8 · 8.2 | 6.2 · 6.5 · 5.7 · 5.3 | 5.5 · 5.8 · 5.1 · 4.8 | 5.9 · 6.2 · 5.5 · 5.1 | 5.0 |

테마(2026-11-18, `00-base.css` 의 `:root[data-theme]` 토큰 덮어쓰기만 — 구역 파일은 테마를 모른다): 어두운 판 초록(기본) · 회색 · 푸른 밤, 밝은 판 밝음 · 따뜻한 밝음. 이름은 일반 낱말로(다른 제품의 테마 이름은 쓰지 않음). 모든 테마가 위 규칙(본문 7~10 · 보조 · 강조 · 상태 글자 4.5 이상 · 주 단추 글자 4.5 이상 · 점 · 강조 · 스위치 3 이상)을 지키는지 3부 시험 「테마 대비」가 봐요.

### 테스트

- `node --test` 와 `node:assert/strict` 만 써요. 테스트 이름은 한국어로 「무엇: 기대」 꼴로 써요. 예: `'isInside: 자기 자신 · 아래는 안, 옆 폴더 · 부모 · .. 로 빠져나간 것은 밖'`.
- **실제 홈 · 실제 tmux 에 닿지 않아요.**
  - 서버를 띄우는 테스트는 임시 HOME(`DASHBOARD_HOME` 또는 데모면 `HOME`) · 임시 토큰을 쓰고, `PATH` 맨 앞에 `test/fake-bin` 을 둬요.
  - 서버는 띄운 자식만 끄고, **종료를 기다린 뒤** 임시 폴더를 지워요.
- 시험 포트는 파일마다 따로 써요. 겹치면 안 돼요.

| 포트 | 쓰는 곳 |
|---|---|
| 4545 | 실제 대시보드 |
| 4646 | 화면 확인용 데모 |
| 4683 | node-check(지원 종료 안내 한 번) |
| 4690 | login-open(open 시험 서버) |
| 4691 | login-open([::1] 함께 열기) |
| 4692 | launch |
| 4694 | runner |
| 4695 | live-commands |
| 4696 | missing-tools |
| 4697 | live-server |
| 4698 | paths |
| 4699 | server |

- 화면 js 는 브라우저 없이 `node:vm` 으로 불러 순수한 부분을 시험해요(`render` · `prefs` · `drafts` · `live-ui` · `a11y`).
- **되돌리면 실패:** 고친 줄을 일부러 되돌려 그 테스트가 실패하는지 봐요. 실패하지 않으면 그 테스트는 아무것도 지키지 못해요.
- 경쟁(순서가 바뀌는 문제)은 고정 sleep 대신 **조건을 기다려요**(`until`). 경쟁 순간을 매번 만들 수 있으면 그렇게 해요(가짜 `ps` 의 `FAKE_PS_FIRST_DELAY_MS`). 재현 못 했으면 그렇다고 적어요.

### 커밋

- 제목은 한 줄, 한국어로 무엇을 했는지 적어요.
- **빈 줄** 다음 본문 2~4줄에 왜 · 어떻게 확인했는지 적어요.
- 끝줄은 `Co-Authored-By: …` 예요.
- push 전에 `git pull --rebase` 를 해요. 강제 push 는 하지 않아요.

### 출시 절차 (npm `@yun7420/agent-dashboard`)

1. **버전 올리기** — `package.json` 의 `version` 을 올려 커밋 · push 해요(`npm version` 은 태그까지 만드니 쓰지 않아도 돼요).
2. **태그** — `git tag v<버전>` → `git push origin v<버전>`. 태그와 `version` 이 다르면 Actions 가 멈춰요. 태그 push 는 manager 창에서 사용자가 출시를 승인한 뒤에만, manager 지시로 builder 가 해요.
3. **Actions** — `.github/workflows/publish.yml` 이 Node 24 에서 `npm test` 를 돌린 뒤 `npm publish --provenance --access public` 해요. 인증은 npm Trusted Publisher(OIDC)라 토큰 시크릿이 없어요.
4. **사용자 승인** — 환경 `npm` 의 승인 단계에서 사용자가 Actions 화면에서 승인해야 올라가요. 이 Approve 는 늘 사용자만 눌러요(builder · manager 는 누르지 않아요).

---

## 2부. 정할 것 (제안)

정해지면 1부로 옮기고, 기계로 볼 수 있는 것은 3부 테스트에 더해요.

### ① 파일 크기

- **서버 쪽 `.mjs` 300줄, 화면 js · css 200줄을 넘으면 나누기를 검토**해요. 「꼭 나눈다」가 아니라 「이유를 적고 남기거나, 나눈다」예요.
- 지금 넘은 파일은 없어요(07-changes.js 는 2026-11-16, `adapters/claude.mjs` · `lib/state.mjs` 는 2026-11-17 에 나눠, `03-graph.js` 는 2026-11-17 죽은 코드 · 중복을 덜어 201 → 198줄로 목록에서 빠졌어요. `server.mjs` 는 2026-11-18 300줄로 들어와 빠졌어요). `style.css`(610줄)는 2026-11-17 `public/css/` 12개로 나눴어요.
- 3부 테스트가 모든 파일이 상한을 넘지 않게 지켜요(넘은 파일이 생기면 허용 목록에 지금 줄 수로 — 늘지 않게).
  - `adapters/claude.mjs` 는 2026-11-16 기록 읽기 공용 부분을 `lib/history-core.mjs` 로 옮겨 629 → 542줄, 2026-11-17 커밋 제목 읽기를 `lib/git-commits.mjs`, 턴 시작 판단 · 이번 턴 변경 · 공식 세션 목록 · 하루 요약을 `adapters/claude/` 의 `prompts` · `changes` · `live` · `day` 로 옮겨 291줄이 됐어요(사용자 승인). 커밋 제목은 Claude 기록 형식이 아닌 셸 명령 글자 해석이라 lib, 나머지는 Claude 기록 · 파일만 아는 일이라 어댑터 폴더예요.
  - `server.mjs` 는 2026-11-17 기록 · 검색 · 오늘 한 일을 `lib/history-api.mjs`, 사용 한도 · 기본 모델을 `lib/usage-bridge.mjs` 로 옮겨 648 → 468줄이 됐어요(사용자 승인). 보안 입구(`handle` · `authorized` · 보안 헤더)와 경로 표(`ROUTES`) · 처리 함수 · 틱은 남겨요 — 보안 검사를 한 파일 한 곳에서 보이게 하려고요. 같은 날 다시(사용자 승인) 처리 함수를 「그 값을 가진 모듈」로 옮겨 468 → 325줄: 2초 틱 · SSE · 보는 기간은 `lib/live-feed.mjs`, 알림 설정은 `lib/notify-api.mjs`, 기록 경로는 `lib/history-api.mjs`, 본문 실패 응답은 `lib/body.mjs`, 켤 때 정리는 `lib/housekeeping.mjs`. 토큰 · `handle` · `authorized` · `ROUTES` 표 · `serveStatic` 은 server 에 남겨요 — 토큰이 server 밖으로 나가지 않고, 처리 함수가 어디 있든 표에 오기 전에 `handle` 이 검사해요(3부 테스트: 경로 표의 모든 경로 403 · `createServer` · `listen` 은 server 에만).
  - `lib/state.mjs` 는 2026-11-17 틱 사이 기억이 있는 두 덩어리를 `lib/dialog-watch.mjs`(선택창 감시 · 승인 카드) · `lib/peer-links.mjs`(세션 사이 메시지)로 옮겨 320 → 234줄이 됐어요. 짝짓기 · 세션 카드 · 상태줄 덮어쓰기는 남겨요 — 「상태 한 장을 어떤 순서로 만드나」를 한 파일에서 읽을 수 있게요.
- 한 줄 길이 기준은 이번엔 두지 않아요(2026-11-16 사용자 결정).

### ② 나누는 기준

- **화면 기능은 그 단추 · 칸이 있는 화면 구역 파일에 둬요.** 예: 바꾼 파일 · 진행 표시는 지금 탭(`08-now.js`), 📎 첨부는 입력 칸(`09-attach.js`), 승인 카드 · 단추는 승인 창(`05-approval.js`). 2026-11-16 `07-changes.js` 를 나눈 근거예요.
- **파일 하나 = 하는 일 하나.** 머리 주석의 「무엇을」이 「·」 세 개를 넘거나, 서로 부르지 않는 함수 묶음이 둘 이상이면 나눌 때예요.
- 나눌 땐 **동작을 그대로** 두고, 원래 자리에 「어디로 옮겼는지」를 남기지 않아요. 지도(ARCHITECTURE 2절 표)를 고쳐요.
- 화면은 새 파일을 끝 번호 뒤에 붙이지 말고 **쓰는 쪽보다 앞 번호**에 둬요(번호를 다시 매겨도 돼요).

### ③ 이름

- 파일 이름은 **그 파일이 하는 일**로 지어요(`lib/uploads.mjs` = 첨부). `util` · `helpers` 처럼 무엇이든 들어갈 이름은 새로 만들지 않아요.
  - `lib/util.mjs` 는 「기록 파일 한 줄씩 · 끝 몇 줄 읽기」 도구라서, 이름을 바꿀지(예: `lib/jsonl.mjs`) 따로 제안해요. 2026-11-16 은 그대로 뒀어요(어댑터 · 테스트가 많이 불러요).
- 상태를 가진 모듈은 `createXxx(deps)` 를 쓰고, 머리 주석에 `deps:` 목록을 적어요. 상태가 없으면 함수를 그대로 내보내요.
- 화면 공용 도우미(`fmtTok` · `ctxLevel` · `modelName` · `initials` …)는 `01-core.js` 에 둬요.

### ④ 화면 번호 순서 (2026-11-16 사용자 결정)

- **뒤 → 앞이 기본이에요.** 뒤 번호 파일이 앞 번호 파일 것을 불러요.
- **let · const 는 예외 없음.** 앞 파일이 뒤 파일의 let · const 를 쓰면 안 돼요. 여러 파일이 같이 쓰는 상태 · 도우미는 `01-core.js` 에 둬요(선언한 줄이 실행되기 전에 쓰면 ReferenceError 라서).
- **서로 부르는 function 만 이유와 함께 허용**해요. 두 파일이 서로 불러서(고리) 번호를 어떻게 바꿔도 한쪽은 앞→뒤가 되는 경우예요.
  - `test/conventions.test.mjs` 의 허용 목록에 「되돌아오는 길」을 적어 두고, 목록은 줄어들기만 해요.
  - function 은 끌어올려져(hoisting) 불러오기가 끝난 뒤 부르면 안전해요. 불러오는 도중(파일 맨 위 코드)에는 뒤 파일 function 을 부르지 않아요.
- 고리가 아닌데 앞→뒤로 부르게 되면 번호를 바꿔요(2026-11-16: 조직도 03 · 목록 04, 환경 점검 09 · 한도 10 · 패널 11 · 다시 그리기 12).
- `index.html` 의 `<script>` 는 `public/js` 의 파일 전부를 번호 순서대로 불러요(3부 테스트).

### ⑤ 모듈 경계

1부 「구역」 그림을 규칙으로 정해요. 3부 테스트가 지켜요.

- `lib → lib` 만.
- `adapters → lib · adapters` 만. 어댑터 조각(`adapters/<id>/…`)은 그 입구 · 같은 폴더 조각만 불러요.
- `bin → lib · bin · server.mjs` 만.
- `server.mjs → lib · adapters` 만.
- 아무도 `public/` · `test/` 를 import 하지 않아요.

### ⑥ 주석

- 맨 위 「무엇을 · 왜」는 **모든 서버 · lib · 어댑터 · bin · 화면 js 파일**에 둬요(3부 테스트).
- 테스트 파일도 맨 위에 「무엇을 지키나」 한 줄을 권해요. 지금 25개가 없어서 기계 검사는 하지 않아요. `_helpers` 정리 때 같이 채울게요.

### ⑦ 테스트

- **짝:** `lib` · `adapters` 파일마다 그 파일을 불러오는 테스트가 있어요(3부, 없는 곳은 허용 목록).
  - 지금 없는 곳은 없어요. 2026-11-17 `open-dir` · `procs` · `restore-cli` · `tmux`, 이어서 `state` 단위 테스트를 더해 목록이 비었어요.
- **되돌리면 실패**를 커밋 본문에 한 줄로 남겨요.
- **공용 도우미는 `test/_helpers/`** 에 둬요(4바퀴 점검 결과).
  - `http`: 요청 · SSE 첫 상태(시간 상한)
  - `server`: 띄우기 · 준비 확인(내가 띄운 자식이 살아 있는지) · 끄기(종료 기다림)
  - `tmp`: 임시 폴더를 만들고 끝나면 지움
  - `until`: 조건 기다리기
  - `vm`: 화면 파일 불러오기
- **임시 폴더는 테스트가 끝나면 지워요.** 지금은 모든 테스트가 `_helpers/tmp`(`tmpDir`)로 만들어요(2026-11-18 확인).
- 고정 sleep 대신 `until(조건, 상한)`. 서버 응답을 기다릴 땐 늘 시간 상한을 둬요(Node 18 은 테스트 시간 상한이 없어요).

### ⑧ 허용 목록은 「줄어들기만」

- 지금 남은 위반은 테스트 안 허용 목록에 적어 두고, **새 위반이 생기면 실패, 고쳤는데 목록에 남아 있어도 실패**하게 해요. 목록은 줄어들기만 해요.
- 목록에 새로 더하는 건 사용자 확인 뒤에만 해요(이유를 그 줄 옆에 적어요).

---

## 3부. 기계로 지키는 규칙 (`test/conventions.test.mjs`)

| 검사 | 지금 허용 목록 |
|---|---|
| 화면 번호 순서: 앞 번호 파일이 뒤 번호 파일의 let · const 를 쓰지 않음 | 없음(예외 없음) |
| 화면 번호 순서: 앞 번호 파일이 뒤 번호 파일의 function 을 부르는 곳은 서로 부르는 고리만 | 8곳(이유와 함께) |
| 화면 불러오기: `index.html` 의 `<script>` 가 `public/js` 전부를 번호 순서대로 | 없음 |
| 화면 모양 불러오기: `<link>` 가 `public/css` 전부를 번호 순서대로, 번호 없는 css · 옛 `style.css` 없음 | 없음 |
| 화면 모양: `@media` 는 마지막 번호 css 에만 | 없음 |
| 화면 언어: 사전(`00-dict-*.js`) 밖의 화면 js · `index.html` 에 한글을 직접 쓰지 않음(주석 제외) — 글자는 영어로 쓰고 `t('…')` + 사전에 한국어. 사전과 쓰는 글자의 짝은 `test/i18n.test.mjs` | 없음 |
| 화면 모양: 색은 `00-base.css` 토큰만 — 다른 css 에 `#hex` · `rgb()` · `rgba()` 없음(투명도는 `color-mix`) | 없음 |
| 화면 모양: 겹침 층은 `00-base.css` 의 `--z-*` 토큰만 — 다른 css 에 `z-index` 숫자 없음(머리는 `backdrop-filter` 로 자기 층이라 머리 전체를 `--z-head` 로 올려 팝업이 패널 위에) | 없음 |
| 파일 크기: 서버 쪽 300 · 화면 js · css 200줄, 넘은 파일은 늘지 않음 | 1개(위 ①) |
| 서버 입구: `createServer` · `listen` 은 `server.mjs` 에만 | 없음 |
| 모듈 경계 | 없음 |
| 외부 명령: `child_process` 는 `execFile` · `spawn`(+Sync) 만, `shell: true` 없음 | 없음 |
| 모듈 부수 효과: `lib` · `adapters` 맨 바깥에 `process.exit` · `console.*` · fs 쓰기 없음 | 없음 |
| 화면 서버 요청: 직접 `fetch` 는 `01-core` · `17-live` 각 한 줄 | 없음 |
| 토큰 자리: `public` 어디에도 토큰 자리 · 토큰 머리글 · `?token=` 없음, 서버도 읽지 않음 | 없음 |
| CSP 와 맞는 화면: 인라인 `<script>` 본문 · `on…=` 속성 · `javascript:` 없음 | 없음 |
| 파일 쓰기: 서버 쪽에 `writeFileSync` · `appendFileSync` 없음(`writeAtomic`) | 없음 |
| 머리 주석 | 없음 |
| 테스트 짝 | 없음(2026-11-17 비움) |

- 화면 번호 순서 검사는 파서 없이 하는 대략적인 검사예요(`test/_helpers/front-deps.mjs`).
  - 주석 · 글자 · 정규식 · `.속성` · `키:` · 그 파일 안의 지역 이름은 세지 않아요.
  - 헷갈리면 「세지 않는」 쪽으로 판단해서, 놓칠 수는 있어도 없는 위반을 만들지는 않아요.
  - 검사기 자체도 테스트가 있어요.
- 각 검사는 일부러 어겨 실패하는지 확인했어요(2026-11-16).

---

## CLAUDE.md 에 넣을 줄 (제안 — 사용자 확인 뒤 manager 가)

「지켜야 할 원칙」 끝에 한 줄을 더하는 안이에요.

> - 코드 규칙은 `docs/CONVENTIONS.md`. 새 위반은 `test/conventions.test.mjs` 가 막고, 남은 위반 목록(허용 목록)은 줄어들기만 한다 — 목록에 더하려면 사용자 확인.

「작업 순서」 2번은 이렇게 바꾸는 안이에요.

> 2. 구현 — `docs/CONVENTIONS.md` 와 기존 구역 · 이름 · 주석 스타일을 따른다
