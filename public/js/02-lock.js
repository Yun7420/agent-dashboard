// 세션 잠금(화면 쪽 공용): 서버(lib/session-lock.mjs)가 잠긴 세션은 SSE 에 이름 · 상태 · CPU 만 보낸다(locked: true).
// 풀기는 세션마다 따로(비밀번호 하나 · 그 세션만 20분) — 이 브라우저가 푼 세션은 23-lock.js 가 /api/lock/session 으로 받은 전체 상태(unlockedView)를
// 여기 두고, 17-live.js 가 상태에 끼운다. 앞 번호 파일(목록 · 조직도 · 읽기 창)이 쓰는 함수만 둔다 — 창 · 단추 · 잠금 화면은 23-lock.js
const LOCK_ICON = '<svg class="lock-ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const LOCK_OPEN_ICON = '<svg class="lock-ic open" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>';
const lockOpen = { until: new Map(), full: new Map(), shut: new Map() }; // 세션 key → 이 브라우저의 해제 끝(이 기기 시계) · 풀린 전체 상태 · 바꿔 끼우기 전의 잠긴 판
const lockLive = (key) => (lockOpen.until.get(key) ?? 0) > Date.now(); // 그 세션을 이 브라우저가 지금 풀어 둔 채인가

// 아직 잠긴 채인지(풀린 전체 상태가 아니면) — 읽기 창이 기록을 묻지 않는다(서버는 어차피 423)
const sealed = (s) => Boolean(s?.locked && !s.unlockedView);
const sealedKey = (key) => sealed(state?.sessions?.find((s) => s.key === key));
// 카드 · 노드 이름 앞 자물쇠 — 이 브라우저가 푼 세션은 열린 자물쇠
const lockMark = (s) => (s?.locked ? (s.unlockedView ? LOCK_OPEN_ICON : LOCK_ICON) : '');

// SSE 로 받은 상태에, 이 브라우저가 푼 세션의 전체 상태를 끼운다(그 세션의 해제가 끝났으면 그 세션만 되돌린다).
// 전체 상태는 고른 세션만 2초마다 새로 받는다(23-lock.js pullUnlocked) — 다른 세션으로 옮기면 멈춘 채라, 잠긴 판에도 오는 상태 · 시각 · 부하는
// SSE 값을 쓴다. 예전엔 받아 둔 전체 상태가 통째로 덮어 옮긴 뒤 그 세션 줄이 「대기 · 2분 전」에 멈췄다(실사용 0.1.33). tmux · subagents 는 잠긴 판이 비워 보내니 전체 상태 몫
function lockOverlay(st) {
  if (!st) return st;
  for (const k of [...lockOpen.full.keys()]) if (!lockLive(k)) lockClear(st, k);
  st.sessions = st.sessions.map((s) => {
    if (!s.locked || !lockOpen.full.has(s.key)) return s;
    if (!s.unlockedView) lockOpen.shut.set(s.key, s); // 다시 잠글 때 돌려놓을 잠긴 판
    const { tmux, subagents, ...live } = (s.unlockedView ? lockOpen.shut.get(s.key) : s) ?? {}; // 이미 끼운 상태를 다시 끼울 땐(pullUnlocked) 마지막 잠긴 판의 값
    return { ...lockOpen.full.get(s.key), ...live, unlockedView: true };
  });
  return st;
}
// 다시 잠김(지금 잠그기 · 만료 · 서버 거절): 끼웠던 전체 상태를 잠긴 판으로 되돌린다 — key 를 주면 그 세션만, 없으면 모두.
// 그 세션의 SSE 조각이 바뀌지 않아도 바로 잠긴 화면이 되게
function lockClear(st = state, key = null) {
  const hit = (k) => key == null || k === key;
  for (const k of [...lockOpen.full.keys()]) if (hit(k)) lockOpen.full.delete(k);
  if (st) st.sessions = st.sessions.map((s) => (s.unlockedView && hit(s.key) ? lockOpen.shut.get(s.key) ?? { key: s.key, tool: s.tool, title: s.title, status: s.status, locked: true } : s));
  for (const k of [...lockOpen.shut.keys()]) if (hit(k)) lockOpen.shut.delete(k);
  return st;
}

// ---------- 세션 열기 ----------
// 터미널로 열 세션인가: tmux 로 띄웠고 · 안 끝났고 · 잠기지 않음. 아니면 읽기 창
const tmuxLive = (s) => Boolean(s?.tmux && s.status !== 'ended'); // 잠긴 판도 tmux 인지는 알려 준다
const termable = (s) => tmuxLive(s) && !sealed(s);
// 세션을 여는 한 길: 카드 · 목록 · 단축키 · 알림 · 승인 필요 · 오늘 한 일이 모두 이것(검색 결과만 기록을 보는 것이라 바로 읽기 창 — select). 받는 쪽은 29-term-split.js
const openSession = (key) => window.dispatchEvent(new CustomEvent('open-session', { detail: key }));
// 넓은 화면에서 세션을 보는 두 창(읽기 · 터미널)은 showModal 이라 밖은 누를 수 없다 — 목록과 접기 단추를 맨 위 창 안으로 옮겨 두고, 다 닫거나 좁아지면 제자리로.
// 창을 열고 닫는 쪽이 부른다(06 select · 12 closeRead · 29 openTermView · closeTermView). 자리 · 모양은 02-list.css 의 dialog #aside
let asideTop = 0; // 목록의 스크롤 자리(14-collapse.js 가 적는다) — 옮기면 맨 위로 돌아가고, 창이 닫힌 뒤에는 0 으로만 읽혀 미리 적어 둔다
function panelPlace() {
  const side = $('#aside'), dlg = narrowScreen.matches ? null : [$('#read-view'), $('#term-view')].find((d) => d.open); // 읽기 창이 늘 위에 뜬다
  if (side.parentElement === (dlg ?? document.body)) return;
  if (side.clientHeight) asideTop = side.scrollTop;
  if (dlg) dlg.prepend(side, $('#aside-fold')); else $('main').before(side, $('#aside-fold'));
  side.scrollTop = asideTop;
}
// ⋯ 메뉴(세션 정보 · 이름 바꾸기 · 잠그기 · 종료)는 하나다: 터미널 창이 열려 있으면 누른 칸의 머리로 옮겨 와(29-term-split.js) 그 세션 것, 아니면 읽기 창의 세션 것
let termKey = null; // 터미널 창에서 누른 칸의 세션
const termSeen = { keys: [], at: null }; // 터미널 창에 열린 세션 · 그중 누른 칸(잠긴 칸도) — 왼쪽 목록의 표시(14-collapse.js 의 panelMark)
let rulesKey = null; // 「기억」 창(26-rules.js)이 보여 주는 세션 — 열려 있을 때만. 23-lock.js 가 다시 잠기는지 본다
const rulesSel = () => state?.sessions?.find((s) => s.key === rulesKey) ?? null;
const menuSel = () => state?.sessions?.find((s) => s.key === (termKey ?? selected)) ?? null;
