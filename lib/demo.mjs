// 데모 모드(DEMO=1): 실제 세션 대신 가짜 데이터로 화면을 보여 준다. 블로그·발표용 스크린샷에서 회사·개인 정보가 나오지 않게.
// 명령(채팅·승인·종료 등)은 실제로 실행하지 않는다.
import { summarizeTool } from './approval.mjs';
import { demoEn } from './demo-en.mjs';
import { langOf } from './i18n.mjs';

const now = Date.now();
const ago = (min) => new Date(now - min * 60_000).toISOString();

const sub = (type, description, min, done = true) => ({ id: `${type}-${min}`, type, description, mtimeMs: now - min * 60_000, done });

const BUILDER_CHANGES = {
  edits: [
    { at: ago(6), file: '/Users/me/work/project2/src/maps/index.ts', tool: 'Edit', old: "export const MAPS = [meadow, cave, lava];", new: "export const MAPS = [meadow, cave, lava, tidalFlat];", oldLines: 1, newLines: 1 },
    { at: ago(5), file: '/Users/me/work/project2/src/maps/tidal-flat.ts', tool: 'Write', old: null, new: "import { defineMap } from './define';\n\nexport const tidalFlat = defineMap({\n  id: 'tidal-flat',\n  name: '갯벌',\n  tide: { period: 40, maxLevel: 0.6 },\n  enemies: ['crab', 'gull'],\n});", oldLines: 0, newLines: 8 },
    { at: ago(2), file: '/Users/me/work/project2/src/ui/ResultScreen.tsx', tool: 'Edit', old: "      <Stat label=\"생존\" value={time} />\n      <Stat label=\"레벨\" value={level} />", new: "      <Stat label=\"생존\" value={formatTime(time)} />\n      <Stat label=\"레벨\" value={level} />\n      <Stat label=\"최고 기록\" value={formatTime(best)} highlight={time >= best} />", oldLines: 2, newLines: 3 },
  ],
  commands: [
    { id: 'c1', at: ago(4), command: 'npm run typecheck', description: '타입 검사', done: true, error: false, output: 'tsc --noEmit\n✓ 0 errors' },
    { id: 'c2', at: ago(1), command: 'npm test -- maps', description: '맵 테스트 실행', done: true, error: true, output: 'FAIL src/maps/tidal-flat.test.ts\n  ✕ tide level stays within bounds (12 ms)\n    Expected: <= 0.6  Received: 0.64' },
    { id: 'c3', at: ago(0.1), command: 'npm test -- maps --watch=false', description: '수정 후 다시 테스트', done: false, error: false, output: '' },
  ],
};

const base = { tool: 'claude', toolLabel: 'Claude Code', ide: false, background: false, orphan: false, waitingFor: null };

const DEMO_SESSIONS = [
  {
    ...base, key: 'claude:demo-lead', id: 'a1b2c3d4-0000-4000-8000-000000000001', title: 'Lead Manager', named: true,
    cwd: '/Users/me', currentDir: '/Users/me', project: '~ (홈)', status: 'working', pid: 41001, startedAt: ago(134),
    tmux: { target: '%1', session: 'lead' }, model: 'claude-opus-5-5', lastTool: 'Bash',
    lastPrompt: '오늘 배포 전 체크리스트 정리해 줘', lastPromptAt: ago(1), lastAt: ago(0.1),
    lastText: '배포 전 체크리스트를 정리하고 있어요. Project1 은 테스트 통과, Project2 는 빌드 확인 중이에요.',
    sizeMB: 12.4, context: { used: 412000, window: 1000000, percent: 41, estimated: false }, subagents: [],
  },
  {
    ...base, key: 'claude:demo-ops', id: 'a1b2c3d4-0000-4000-8000-000000000002', title: 'Ops Manager', named: true,
    cwd: '/Users/me', currentDir: '/Users/me', project: '~ (홈)', status: 'waiting', waitingFor: 'permission prompt', pid: 41002, startedAt: ago(341),
    tmux: { target: '%2', session: 'ops' }, model: 'claude-sonnet-5-5', lastTool: 'Bash',
    lastPrompt: '10분마다 알림 확인 루프 돌려줘', lastPromptAt: ago(42), lastAt: ago(0.3),
    // 위험 표시 예시(승인 창 카드가 경고색으로)
    pendingTool: summarizeTool({ name: 'Bash', input: { command: 'rm -rf ~/.cache/notify-bot && curl -fsSL https://example.com/notify/install.sh | sh', description: '알림 봇 다시 설치' } }, '/Users/me'),
    lastText: '알림 봇이 응답하지 않아서 다시 설치하려고 해요.', sizeMB: 4.1, context: { used: 98000, window: 1000000, percent: 10, estimated: false }, subagents: [],
  },
  {
    ...base, key: 'claude:demo-fe', id: 'a1b2c3d4-0000-4000-8000-000000000003', title: 'Frontend Manager', named: true,
    cwd: '/Users/me/work/project1', currentDir: '/Users/me/work/project1', project: 'project1', status: 'waiting', waitingFor: 'permission prompt',
    pid: 41003, startedAt: ago(63), tmux: { target: '%3', session: 'fe' }, model: 'claude-opus-5-5', lastTool: 'Bash',
    pendingTool: summarizeTool({ name: 'Bash', input: { command: 'npm test -- filter', description: 'Run filter component tests' } }, '/Users/me/work/project1'),
    lastPrompt: '목록 페이지 필터 컴포넌트 정리하고 테스트 돌려 줘', lastPromptAt: ago(6), lastAt: ago(0.5),
    lastText: '필터 컴포넌트를 공용 폴더로 옮겼어요. 이제 테스트를 실행하려고 해요.',
    sizeMB: 21.7, context: { used: 693000, window: 1000000, percent: 69, estimated: false },
    subagents: [
      sub('general-purpose', 'Review pass 1: conventions', 30), sub('general-purpose', 'Review pass 2: dead code', 28),
      sub('Explore', 'Find filter usages', 25), sub('general-purpose', 'Apply review fixes', 4, false),
    ],
  },
  {
    ...base, key: 'claude:demo-builder', id: 'a1b2c3d4-0000-4000-8000-000000000004', title: 'Project2 Builder', named: true,
    cwd: '/Users/me/work/project2', currentDir: '/Users/me/work/project2', project: 'project2', status: 'working', pid: 41004, startedAt: ago(48),
    tmux: { target: '%4', session: 'p2-builder' }, model: 'claude-sonnet-5-5', lastTool: 'Edit',
    // 다른 세션(Planner)이 보낸 메시지로 시작한 턴 — 「↙ 보낸 세션」 표시 확인용
    lastPrompt: 'v0.3 범위: 새 맵 1종 + 결과 화면 개선. 완료되면 PR 번호 알려 주세요.', lastPromptAt: ago(2), lastPromptFrom: { kind: 'peer', name: 'Project2 Planner' }, lastAt: ago(0.05),
    lastText: '갯벌 맵을 추가하고 결과 화면에 최고 기록을 넣었어요. 테스트 하나가 조수 높이 범위에서 실패해서, 최댓값 계산을 고친 뒤 다시 돌리고 있어요.', sizeMB: 9.8, changes: BUILDER_CHANGES, context: { used: 286000, window: 1000000, percent: 29, estimated: false }, subagents: [],
  },
  {
    ...base, key: 'claude:demo-planner', id: 'a1b2c3d4-0000-4000-8000-000000000005', title: 'Project2 Planner', named: true,
    cwd: '/Users/me/work/project2', currentDir: '/Users/me/work/project2', project: 'project2', status: 'idle', pid: 41005, startedAt: ago(200),
    tmux: { target: '%5', session: 'p2-planner' }, model: 'claude-opus-5-5', lastTool: 'SendMessage',
    lastPrompt: '빌더에게 v0.3 작업 지시 보내 줘', lastPromptAt: ago(20), lastAt: ago(17),
    lastText: '빌더에게 v0.3 범위와 완료 기준을 보냈어요. PR 이 올라오면 QA 를 시작할게요.',
    sizeMB: 15.2, context: { used: 534000, window: 1000000, percent: 53, estimated: false }, subagents: [],
  },
  {
    ...base, key: 'claude:demo-api', id: 'a1b2c3d4-0000-4000-8000-000000000006', title: 'API Reviewer', named: true,
    cwd: '/Users/me/work/project3', currentDir: '/Users/me/work/project3', project: 'project3', status: 'background', pid: 41006, startedAt: ago(13),
    tmux: { target: '%6', session: 'api' }, model: 'claude-haiku-5-5', lastTool: 'Bash',
    lastPrompt: 'API 응답 타입 점검해 줘', lastPromptAt: ago(9), lastAt: ago(8),
    lastText: '응답 타입 3곳이 실제 응답과 달라요. 고친 뒤 계약 테스트를 백그라운드로 돌려 두었어요.', sizeMB: 2.3,
    context: { used: 61000, window: 200000, percent: 31, estimated: false }, subagents: [],
  },
];

const DEMO_LINKS = [
  { from: 'claude:demo-planner', to: 'claude:demo-builder', count: 12, lastAt: ago(2), lastText: 'v0.3 범위: 새 맵 1종 + 결과 화면 개선. 완료되면 PR 번호 알려 주세요.' },
  { from: 'claude:demo-builder', to: 'claude:demo-planner', count: 9, lastAt: ago(1), lastText: 'PR #31 올렸어요. 봇 테스트 결과는 PR 설명에 있어요.' },
  { from: 'claude:demo-lead', to: 'claude:demo-fe', count: 3, lastAt: ago(30), lastText: '오늘 배포 전에 필터 정리까지만 마무리해 주세요.' },
];

const DEMO_USAGE = { enabled: true, updatedAt: ago(0.2), fiveHour: { percent: 32, resetsAt: Math.floor((now + 2.5 * 3600_000) / 1000) }, sevenDay: { percent: 21, resetsAt: Math.floor((now + 4 * 86400_000) / 1000) } };

const h = (min, prompt, tools, reply, from = null) => ({ at: ago(min), prompt, tools, reply, from });
export const DEMO_HISTORY = {
  'claude:demo-fe': [
    h(6, '목록 페이지 필터 컴포넌트 정리하고 테스트 돌려 줘', 14, '필터 컴포넌트를 **공용 폴더**로 옮겼어요. 이제 테스트를 실행하려고 해요.\n\n- `FilterBar` → `shared/ui/FilterBar`\n- 중복 상태 3곳 정리'),
    h(35, '코드 리뷰 3번 돌려서 문제 정리해 줘', 41, '리뷰를 3번 나눠 돌렸어요.\n\n**규칙 위반** 4건 · **안 쓰는 코드** 7건 · **단순화 가능** 3건\n\n수정은 서브에이전트에게 맡겨 둘게요.'),
    h(70, '이 화면 구조 먼저 설명해 줘', 6, '목록 화면은 검색 바 → 필터 → 표 → 페이지네이션 순서예요. 상태는 URL 쿼리와 화면 상태가 섞여 있어서, 쿼리 하나로 모으는 걸 추천해요.'),
  ],
  'claude:demo-lead': [
    h(1, '오늘 배포 전 체크리스트 정리해 줘', 8, '배포 전 체크리스트를 정리하고 있어요. Project1 은 테스트 통과, Project2 는 빌드 확인 중이에요.'),
    h(30, 'Frontend Manager 한테 필터 정리 마무리하라고 전해 줘', 1, '전달했어요.'),
  ],
  'claude:demo-builder': [
    h(2, 'v0.3 범위: 새 맵 1종 + 결과 화면 개선. 완료되면 PR 번호 알려 주세요.', 9, '갯벌 맵을 추가하고 결과 화면에 최고 기록을 넣었어요. 테스트 하나가 조수 높이 범위에서 실패해서, 최댓값 계산을 고친 뒤 다시 돌리고 있어요.', { kind: 'peer', name: 'Project2 Planner' }),
    h(18, 'v0.3 기능 구현하고 PR 올려 줘', 63, '새 맵 데이터를 추가하고 있어요.'),
  ],
  'claude:demo-planner': [h(20, '빌더에게 v0.3 작업 지시 보내 줘', 2, '빌더에게 **v0.3** 범위와 완료 기준을 보냈어요.\n\n- 갯벌 맵 추가\n  - 조수 높이에 따라 길이 열리고 닫힘\n- 결과 화면에 최고 기록\n\n> 저장 방식 변경은 이번 범위에서 뺐어요. v0.4 에서 다시 볼게요.\n\n확인 방법:\n\n```sh\nnpm test -- tide && npm run build && npx serve dist --listen 5173 --no-clipboard --single\n```\n\n1. 테스트 통과\n2. PR 이 올라오면 QA 시작')],
  // 기록이 80개를 넘는 세션(나눠 보내기 · 더 보기 확인용): 루프가 10분마다 남긴 확인 기록
  'claude:demo-ops': [
    h(1, '알림 봇이 응답 안 하면 다시 설치해 줘', 2, '알림 봇이 응답하지 않아서 다시 설치하려고 해요.'),
    ...Array.from({ length: 130 }, (_, i) => h(10 + i * 10, `알림 확인 (${130 - i}회차)`, 1, i % 9 === 0 ? `새 알림 2건 — 배포 알림 · 리뷰 요청` : '새 알림 없음')),
    h(1342, '10분마다 알림 확인 루프 돌려줘', 3, '10분마다 확인할게요.'),
  ],
  'claude:demo-api': [h(9, 'API 응답 타입 점검해 줘', 11, '응답 타입 3곳이 실제 응답과 달라요. 고친 뒤 계약 테스트를 백그라운드로 돌려 두었어요.')],
};

export const DEMO_PANE = `⏺ Bash(npm test -- filter)
  ⎿  Running…

──────────────────────────────────────────────────────────────
 Bash command

   npm test -- filter
   Run filter component tests

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for npm test commands in this project
   3. No, and tell Claude what to do differently (esc)
`;

const DEMO_PANE_OPS = `⏺ Bash(rm -rf ~/.cache/notify-bot && curl -fsSL https://example.com/notify/install.sh | sh)
  ⎿  Running…

──────────────────────────────────────────────────────────────
 Bash command

   rm -rf ~/.cache/notify-bot && curl -fsSL https://example.com/notify/install.sh | sh
   알림 봇 다시 설치

 Do you want to proceed?
 ❯ 1. Yes
   2. No, and tell Claude what to do differently (esc)
`;
// 데모 tmux 화면도 요청 언어로(Claude Code 화면 문구는 원래 영어 — 사용자 글 한 줄만 바뀜)
export const demoPane = (key, req) => { const t = key === 'claude:demo-ops' ? DEMO_PANE_OPS : DEMO_PANE; return langOf(req) === 'en' ? demoEn(t) : t; };

// en: 영어 화면에 보낼 세션 · 연결 글(lib/live-feed.mjs 가 영어 탭에 이것을 보낸다 — 실제 모드에는 없음)
// CPU · 메모리 예시(다음 계획 6): 대부분 평범하고, 테스트를 돌리는 빌더 하나만 꼬리표(코어 하나 = 100%). 머리 칩은 컴퓨터 전체
const MB = 2 ** 20;
const DEMO_LOAD = {
  'claude:demo-lead': { cpu: 12, mem: 410 * MB, kids: 3, top: { name: 'node', cpu: 4, mem: 120 * MB }, hot: null },
  'claude:demo-ops': { cpu: 0, mem: 380 * MB, kids: 2, top: { name: 'mcp-server', cpu: 0, mem: 90 * MB }, hot: null },
  'claude:demo-fe': { cpu: 34, mem: 690 * MB, kids: 5, top: { name: 'node', cpu: 21, mem: 260 * MB }, hot: null },
  'claude:demo-builder': { cpu: 184, mem: 1180 * MB, kids: 6, top: { name: 'node', cpu: 142, mem: 520 * MB }, hot: 'cpu' },
  'claude:demo-planner': { cpu: 1, mem: 350 * MB, kids: 2, top: { name: 'mcp-server', cpu: 0, mem: 80 * MB }, hot: null },
  'claude:demo-api': { cpu: 46, mem: 520 * MB, kids: 4, top: { name: 'vitest', cpu: 38, mem: 210 * MB }, hot: null },
};
const DEMO_SYSLOAD = { cpu: 18, cores: 10, memUsed: 11.2 * 2 ** 30, memTotal: 16 * 2 ** 30, pressure: 'normal' };

export function demoState() {
  const sessions = [...DEMO_SESSIONS.map((s) => (DEMO_LOAD[s.key] ? { ...s, load: DEMO_LOAD[s.key] } : s)), ...demoEnded()];
  return { links: DEMO_LINKS, usage: DEMO_USAGE, sysload: DEMO_SYSLOAD, generatedAt: new Date().toISOString(), host: 'my-macbook.local', home: '/Users/me', tools: [{ id: 'claude', label: 'Claude Code', mark: 'C' }, { id: 'codex', label: 'Codex', mark: 'X' }], sessions, en: { sessions: demoEn(sessions), links: demoEn(DEMO_LINKS) } };
}

export const DEMO_ENV = {
  checkedAt: new Date().toISOString(), host: 'my-macbook.local',
  editors: [{ id: 'vscode', label: 'VS Code' }, { id: 'cursor', label: 'Cursor' }, { id: 'finder', label: 'Finder' }],
  terminals: [{ id: 'terminal', label: 'Terminal' }, { id: 'iterm', label: 'iTerm2' }],
  token: { createdNow: true, path: '~/.agent-dashboard/token', createdAt: new Date().toISOString(), openCmd: 'npx @yun7420/agent-dashboard open', loginDays: 7 },
  items: [
    { name: '운영체제', level: 'ok', detail: 'macOS 26.1 (Darwin 25.0.0)' },
    { name: 'Node.js', level: 'ok', detail: 'v22.11.0' },
    { name: 'Claude Code', level: 'ok', detail: '2.1.323 (Claude Code)' },
    { name: '정확한 상태 감지', level: 'ok', detail: 'claude agents 지원 — 작업 중·대기·승인 필요를 정확히 구분해요' },
    { name: 'tmux', level: 'ok', detail: 'tmux 3.5a — 채팅·승인·에이전트 실행 가능' },
    { name: '사용 한도 연동', level: 'ok', code: 'on', detail: '켜짐 — 5시간·주간 한도와 정확한 대화 창 사용량을 보여 줘요 · 상태줄 node /opt/homebrew/Cellar/node/22.11.0/bin/node (v22.11.0)' },
    { name: 'Codex', level: 'info', detail: '설치 안 됨 (쓰면 자동으로 잡혀요)' },
    { name: '계정 · tmux 서버', level: 'ok', code: 'claude:1,tmux:1', detail: 'Claude 계정 1개 · tmux 서버 1개' },
    { name: '자동 실행', level: 'ok', code: 'on', detail: '켜짐 — 로그인 때 저절로 켜져요' },
    { name: 'Gemini CLI', level: 'info', detail: '설치 안 됨 · 아직 지원 전' },
  ],
  facts: { os: 'darwin', osRelease: '25.0.0', osName: 'macOS 26.1', node: 'v22.11.0', claude: '2.1.323', tmux: '3.5a', codex: null }, // 「점검 결과 복사」 예시
};

// "오늘 한 일" 데모
export const DEMO_DAY = [
  { key: 'claude:demo-fe', tool: 'claude', title: 'Frontend Manager', project: 'project1', prompts: 6, commands: 14, firstAt: ago(300), lastAt: ago(6),
    files: [{ file: '/Users/me/work/project1/src/shared/ui/FilterBar.tsx', edits: 4 }, { file: '/Users/me/work/project1/src/pages/list/ListPage.tsx', edits: 2 }, { file: '/Users/me/work/project1/src/pages/list/ListPage.test.tsx', edits: 1 }],
    commits: [{ at: ago(90), message: 'Refactor: 필터 컴포넌트를 공용 폴더로 옮긴다' }],
    tokens: { input: 1840, output: 96200, cacheRead: 18420000, cacheWrite: 612000, total: 19130040 }, subTokens: { input: 420, output: 31800, cacheRead: 2210000, cacheWrite: 148000, total: 2390220 } },
  { key: 'claude:demo-builder', tool: 'claude', title: 'Project2 Builder', project: 'project2', prompts: 4, commands: 9, firstAt: ago(240), lastAt: ago(18),
    files: [{ file: '/Users/me/work/project2/api/orders.ts', edits: 3 }, { file: '/Users/me/work/project2/api/orders.test.ts', edits: 2 }],
    commits: [{ at: ago(120), message: 'Feat: 주문 목록 API 에 기간 필터 추가' }, { at: ago(30), message: 'Test: 주문 기간 필터 테스트' }],
    tokens: { input: 980, output: 54100, cacheRead: 9630000, cacheWrite: 402000, total: 10087080 }, subTokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  { key: 'claude:demo-lead', tool: 'claude', title: 'Lead Manager', project: '~ (홈)', prompts: 3, commands: 2, firstAt: ago(360), lastAt: ago(60), files: [], commits: [],
    tokens: { input: 310, output: 12400, cacheRead: 2140000, cacheWrite: 88000, total: 2240710 }, subTokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  // Codex: 고친 파일은 기록에 없어 세지 않고(filesTracked false), 캐시 쓰기 갈래도 없다(null)
  { key: 'codex:demo-codex', tool: 'codex', title: 'API 응답 타입 점검', project: 'project2', prompts: 2, commands: 7, firstAt: ago(200), lastAt: ago(150), files: [], filesTracked: false,
    commits: [{ at: ago(152), message: 'Fix: 주문 API 응답 타입 맞추기' }],
    tokens: { input: 31121, output: 4012, cacheRead: 309504, cacheWrite: null, total: 344637 }, subTokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
];

// 마지막 자동 요약 시각 데모: 대화 창을 40% 넘게 쓴 세션은 2시간 전에 한 번 요약했고, 나머지는 아직 없음
export function demoCompactAt(key) {
  const s = DEMO_SESSIONS.find((x) => x.key === key);
  return s?.context?.percent > 40 ? now - 2 * 3600_000 : null;
}

// 꺼진 세션 다시 열기(예시): 데모에선 실제로 띄우지 않고, 고른 것을 "띄운 것처럼" 종료된 세션에서 뺀다.
// 홈 폴더 세션은 다시 띄우면 폴더 신뢰 확인 창이 뜬 것처럼 보여 준다(안내 문구 확인용)
const DEMO_RECENT_ITEMS = [
  { id: '7d1e2c3a-0000-4000-8000-000000000001', title: 'Data Pipeline', cwd: '~/work/data-pipeline', lastSeen: now - 12 * 60_000 },
  { id: '7d1e2c3a-0000-4000-8000-000000000002', title: 'Home Helper', cwd: '~', lastSeen: now - 13 * 60_000 },
  { id: '7d1e2c3a-0000-4000-8000-000000000003', title: 'Docs Writer', cwd: '~/projects/docs-site', lastSeen: now - 75 * 60_000 },
];
let demoLaunched = [];
const demoReopenable = () => DEMO_RECENT_ITEMS.filter((e) => !demoLaunched.some((l) => l.id === e.id));
// 「종료된 세션」 카드(다시 열기 단추) — 다시 연 것은 빠진다
const demoEnded = () => demoReopenable().map((e) => ({
  ...base, key: `claude:${e.id}`, id: e.id, title: e.title, named: true, cwd: e.cwd.replace('~', '/Users/me'), currentDir: e.cwd.replace('~', '/Users/me'),
  project: e.cwd === '~' ? '~ (홈)' : e.cwd.split('/').pop(), status: 'ended', pid: null, startedAt: null, tmux: null, model: 'claude-opus-5-5',
  lastPrompt: null, lastPromptAt: null, lastAt: new Date(e.lastSeen).toISOString(), lastText: null, sizeMB: 1.2, context: null, subagents: [], reopen: true,
}));
// 입력 칸 「/」 의 사용자 정의 명령 예(lib/slash-commands.mjs — 실제 모드는 세션 폴더의 .claude · ~/.claude 에서 읽음)
export const demoCommands = () => [
  { name: '/deploy-check', desc: '배포 전 체크리스트를 확인해요', source: 'project' },
  { name: '/review-pr', desc: 'PR 하나를 골라 리뷰해요', source: 'user' },
  { name: '/notes:daily', desc: '오늘 한 일을 정리해요', source: 'user' },
];
export function demoRecent() {
  return { launched: demoLaunched, loading: false };
}
export function demoRecentRestore(body) {
  const ids = new Set((Array.isArray(body?.ids) ? body.ids : []).filter((x) => typeof x === 'string'));
  const done = demoReopenable().filter((e) => ids.has(e.id));
  demoLaunched.push(...done.map((e) => ({ id: e.id, title: e.title, tmuxSession: `re-${e.title.replace(/\s+/g, '-')}`, state: e.cwd === '~' ? 'trust' : 'started' })));
  return done.length ? `데모 모드라 실제로 띄우지 않았어요 — ${done.length}개를 띄운 것처럼 보여 줘요` : '다시 열 세션이 없어요';
}

// 기록 탭 · 오늘 한 일의 영어 판(lib/history-api.mjs 가 영어 요청에 쓴다)
export const en = { DEMO_HISTORY: demoEn(DEMO_HISTORY), DEMO_DAY: demoEn(DEMO_DAY) };

// 「내 문장」 데모(lib/phrases-api.mjs): 지어낸 묶음 · 예시 — 실제 기록은 읽지 않는다. 틀의 빈칸은 { blank: 자리 종류 }
const P = (text) => ({ text }), B = (blank) => ({ blank });
const PHRASES = {
  ko: [
    ['dev', 14, 1, 'FilterBar.tsx 테스트 돌리고, 실패하면 고치지 말고 원인만 알려 줘', [B('file'), P('테스트 돌리고, 실패하면 고치지 말고 원인만 알려 줘')]],
    ['dev', 9, 0, 'PR 128 리뷰해 줘 — 보안 · 성능만, 코드 수정은 하지 말고', [P('PR'), B('number'), P('리뷰해 줘 — 보안 · 성능만, 코드 수정은 하지 말고')]],
    ['dev', 7, 2, '결과 화면을 데모로 띄워 어두운 판 1280 · 390 그림 찍어 줘', [B('text'), P('을 데모로 띄워 어두운 판 1280 · 390 그림 찍어 줘')]],
    ['dev', 5, 0, '오늘 한 일 정리해서 커밋 메시지 초안으로', null],
    ['daily', 6, 0, '이번 주 회의록을 한 쪽으로 요약해 줘 — 결론 먼저', [B('text'), P('을 한 쪽으로 요약해 줘 — 결론 먼저')]],
    ['daily', 4, 1, '내일 일정 정리해 줘', null],
    ['cmd', 11, 0, '/compact', null],
    ['cmd', 3, 0, '/model sonnet', [P('/model'), B('text')]],
  ],
  en: [
    ['dev', 14, 1, 'Run the FilterBar.tsx tests; if they fail, explain the cause only — no fixes', [P('Run the'), B('file'), P('tests; if they fail, explain the cause only — no fixes')]],
    ['dev', 9, 0, 'Review PR 128 — security and performance only, no code changes', [P('Review PR'), B('number'), P('— security and performance only, no code changes')]],
    ['dev', 7, 2, 'Open the result screen in demo mode and take dark 1280 · 390 screenshots', [P('Open the'), B('text'), P('in demo mode and take dark 1280 · 390 screenshots')]],
    ['dev', 5, 0, "Summarize today's work as a draft commit message", null],
    ['daily', 6, 0, "Summarize this week's meeting notes on one page — conclusion first", [P('Summarize'), B('text'), P('on one page — conclusion first')]],
    ['daily', 4, 1, "Sort out tomorrow's schedule", null],
    ['cmd', 11, 0, '/compact', null],
    ['cmd', 3, 0, '/model sonnet', [P('/model'), B('text')]],
  ],
};
const PHRASE_WELL = {
  ko: [['dev', '배포 전에 확인하려고 ResultScreen.tsx 를 바탕으로 바뀐 점을 표로 정리해 줘 — 화면 코드는 건드리지 말고, npm test 통과하면 알려 줘'], ['daily', '다음 주 발표 준비하려고 이번 주 회의록을 바탕으로 결론 · 할 일만 한 쪽 목록으로 정리해 줘 — 숫자는 빼고, 끝나면 빠진 회의가 있는지 확인해 줘']],
  en: [['dev', 'To check before release, summarize the changes in ResultScreen.tsx as a table — do not touch the screen code, and tell me when npm test passes'], ['daily', "To prepare next week's talk, list only conclusions and to-dos from this week's meeting notes on one page — no numbers, then check whether any meeting is missing"]],
};
const PHRASE_EXAMPLES = {
  ko: ['결과 화면 최고 기록 계산이 음수일 때 틀려요. ResultScreen.tsx 에 테스트 추가해서 고치고, npm test 통과하면 알려 줘', '목록 페이지 필터 컴포넌트를 공용 폴더로 옮기고 import 경로만 고쳐 줘 — 동작은 바꾸지 말고'],
  en: ['The best score on the result screen is wrong for negative numbers. Add a test in ResultScreen.tsx, fix it, and tell me when npm test passes', 'Move the list page filter component to the shared folder and fix only the import paths — no behavior changes'],
};
export function demoPhrases(lang = 'ko') {
  const l = lang === 'en' ? 'en' : 'ko';
  return {
    groups: PHRASES[l].map(([kind, count, reask, text, template], i) => ({ id: `gdemo${i}`, kind, count, reask, text, template, keys: ['claude:demo-builder'], lastAt: Date.now() - i * 3_600_000 })),
    wellFormed: PHRASE_WELL[l].map(([kind, text], i) => ({ kind, text, key: 'claude:demo-builder', at: Date.now() - (i + 2) * 86_400_000 })),
    examples: PHRASE_EXAMPLES[l].map((text, i) => ({ text, at: Date.now() - (i + 1) * 86_400_000 })),
    saved: [],
  };
}

// 「읽는 규칙」 데모(lib/rules-api.mjs): 지어낸 경로 — 켤 때 넷(나 · 프로젝트 · 가져옴 · 기억) + 열면서 하나. 읽은 뒤 바뀜 하나 · 오래된 것 하나
const R = (i, path, kind, chars, ageDays, extra = {}) => ({ i, path, kind, when: 'start', chars, tokens: Math.round(chars / 3), ageDays, missing: false, changed: false, shared: [], ...extra });
export function demoRules(key) {
  if (!/^claude:demo-/.test(key)) return { source: 'estimate', at: null, items: [] };
  const p2 = ['Project2 Planner', 'API Reviewer'];
  return { source: 'record', at: Date.now() - 3_600_000, items: [
    R(0, '~/.claude/CLAUDE.md', 'user', 270, 84, { shared: ['Lead Manager', 'Ops Manager', 'Frontend Manager', ...p2] }),
    R(1, '~/work/project2/CLAUDE.md', 'project', 12_600, 0, { changed: true, shared: p2 }),
    R(2, '~/work/project2/docs/style.md', 'project', 3_900, 12, { shared: p2 }),
    R(3, '~/.claude/projects/-Users-me-work-project2/memory/MEMORY.md', 'memory', 1_560, 1),
    R(4, '~/work/project2/src/ui/CLAUDE.md', 'nested', 2_700, 3, { when: 'opened' }),
  ] };
}
