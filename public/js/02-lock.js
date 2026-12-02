// 세션 잠금(화면 쪽 공용): 서버(lib/session-lock.mjs)가 잠긴 세션은 SSE 에 이름 · 상태 · CPU 만 보낸다(locked: true).
// 이 브라우저가 풀면(10분) 23-lock.js 가 /api/lock/session 으로 받은 그 세션의 전체 상태(unlockedView)를 여기 두고, 17-live.js 가 상태에 끼운다.
// 앞 번호 파일(목록 · 조직도 · 패널)이 쓰는 함수만 둔다 — 창 · 단추 · 잠금 화면은 23-lock.js
const LOCK_ICON = '<svg class="lock-ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const lockOpen = { until: 0, full: new Map(), shut: new Map() }; // 이 브라우저의 해제 끝(이 기기 시계) · 풀린 세션의 전체 상태 · 바꿔 끼우기 전의 잠긴 판

// 아직 잠긴 채인지(풀린 전체 상태가 아니면) — 패널이 기록 · 변경 · 화면 · 「/」 목록을 묻지 않는다(서버는 어차피 423)
const sealed = (s) => Boolean(s?.locked && !s.unlockedView);
const sealedKey = (key) => sealed(state?.sessions?.find((s) => s.key === key));
// 카드 · 노드 이름 앞 자물쇠
const lockMark = (s) => (s?.locked ? LOCK_ICON : '');

// SSE 로 받은 상태에, 이 브라우저가 푼 세션의 전체 상태를 끼운다(해제가 끝났으면 되돌린다)
function lockOverlay(st) {
  if (!st) return st;
  if (lockOpen.until <= Date.now()) return lockClear(st);
  st.sessions = st.sessions.map((s) => {
    if (!s.locked || !lockOpen.full.has(s.key)) return s;
    if (!s.unlockedView) lockOpen.shut.set(s.key, s); // 다시 잠글 때 돌려놓을 잠긴 판
    return lockOpen.full.get(s.key);
  });
  return st;
}
// 다시 잠김(지금 잠그기 · 만료 · 서버 거절): 끼웠던 전체 상태를 잠긴 판으로 되돌린다 — 그 세션의 SSE 조각이 바뀌지 않아도 바로 잠긴 화면이 되게
function lockClear(st = state) {
  lockOpen.full.clear();
  if (st) st.sessions = st.sessions.map((s) => (s.unlockedView ? lockOpen.shut.get(s.key) ?? { key: s.key, tool: s.tool, title: s.title, status: s.status, locked: true } : s));
  lockOpen.shut.clear();
  return st;
}
