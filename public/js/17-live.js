// 실시간 연결(서버와 SSE)
// 끊기면: 서버가 꺼져 있는 동안은 브라우저가 알아서 다시 시도한다(「재연결 중…」).
// 로그인이 안 됐거나 지났으면 403 → 브라우저가 멈추므로, 이유를 확인해 안내하거나(403) 잠시 뒤 새로 연결한다(01-core.js 의 sseOnError · probeVerdict)
let liveES = null;
let liveLink = null; // 이 연결의 번호(서버가 hello 로 준다) — 터미널을 열고 닫을 때 단다
// 연결 상태는 끊겼을 때만 머리에 경고로 보인다(잘 붙어 있으면 아무것도 안 보임)
const connState = (cls, text) => { $('#conn').innerHTML = `<span class="dot-s ${cls}"></span>${text}`; $('#conn').title = text; $('#conn').hidden = cls === 'live'; };
// 서버는 보통 바뀐 세션만 담은 patch 를 보낸다(lib/live-feed.mjs) — order 순서대로 지난 상태와 합친다. links · usage · restore · firstPrompts · modelIds 는 없으면 그대로.
// 모르는 세션이 order 에 있으면(어긋남) null → 새로 연결해서 전체를 받는다
function applyPatch(prev, d) {
  if (!d.patch) return d;
  if (!prev) return null;
  const by = new Map(prev.sessions.map((s) => [s.key, s]));
  for (const s of d.sessions) by.set(s.key, s);
  if (d.order.some((k) => !by.has(k))) return null;
  const { patch, order, ...rest } = d;
  return { links: prev.links, usage: prev.usage, restore: prev.restore, firstPrompts: prev.firstPrompts, sysload: prev.sysload, modelIds: prev.modelIds, ...rest, sessions: order.map((k) => by.get(k)) };
}
function connect() {
  liveES?.close();
  liveLink = null;
  const es = (liveES = new EventSource(`/events?lang=${LANG}`)); // 로그인 쿠키가 같이 간다(주소에 비밀을 싣지 않음)
  es.onopen = () => connState('live', t('Live'));
  es.onerror = () => {
    liveLink = null;
    window.dispatchEvent(new Event('live-lost'));
    if (loginShown) { es.close(); connState('waiting', t('Login needed')); return; }
    connState('waiting', t('Reconnecting…'));
    if (sseOnError(es.readyState, EventSource.CLOSED) !== 'probe') return;
    fetch('/api/perf', { headers: REQ_HEADER })
      .then((r) => r.status, () => 0) // 서버가 아직 안 켜졌으면 0
      .then((status) => {
        if (es !== liveES) return; // 그사이 새로 연결했으면 그대로
        if (probeVerdict(status) === 'gone') { loginNeeded(); connState('waiting', t('Login needed')); window.dispatchEvent(new Event('live-lost')); }
        else setTimeout(() => es === liveES && connect(), 3000);
      });
  };
  // 터미널 창 몫(28-term.js): 이 연결의 번호 · 화면 글
  es.addEventListener('hello', (e) => { if (es !== liveES) return; liveLink = JSON.parse(e.data).id; window.dispatchEvent(new Event('live-hello')); });
  es.addEventListener('term', (e) => { if (es === liveES) window.dispatchEvent(new CustomEvent('live-term', { detail: JSON.parse(e.data) })); });
  es.onmessage = (e) => {
    const next = applyPatch(state, JSON.parse(e.data));
    if (!next) { connect(); return; }
    // 선택한 세션에 새 프롬프트가 들어왔거나 답변이 끝났으면 기록을 다시 읽는다
    const a = state && selected ? state.sessions.find((s) => s.key === selected) : null;
    const b = selected ? next.sessions.find((s) => s.key === selected) : null;
    const newPrompt = Boolean(a && b && (a.lastPromptAt !== b.lastPromptAt || (a.status !== b.status && b.status === 'idle')));
    notifyChanges(state?.sessions, next.sessions);
    state = lockOverlay(next); // 이 브라우저가 푼 잠긴 세션은 전체 상태로(02-lock.js)
    pruneDrafts(next.sessions); // 끝난 · 사라진 세션의 임시 글 · 첨부 정리(09-attach.js)
    restoreFirstPrompts(next.firstPrompts, next.sessions); // 넣지 못한 첫 프롬프트 → 입력 칸(12-panel.js)
    if (prunePrefs(pref, next.sessions.map((s) => s.key), Date.now())) savePref(); // 오래 못 본 세션 열쇠 정리(01-core.js)
    if (unhideLive(pref, next.sessions)) savePref(); // 숨긴 세션을 다시 열었으면 숨김을 푼다(16-restore.js)
    renderRestore();
    finishBoot();
    render();
    window.dispatchEvent(new Event('live-state')); // 터미널 창의 제목 · 세션 정보(28-term.js)
    if (pendingSelect && state.sessions.some((s) => s.key === pendingSelect)) { const k = pendingSelect; pendingSelect = null; openSession(k); }
    else if (newPrompt) reloadLog(selected); // 기록만(render() 가 목록 · 조직도 · 패널 머리를 이미 그렸다)
  };
}
if (loginShown) connState('waiting', t('Login needed')); else connect(); // 로그인 전이면 /events 를 열지 않는다(01-core.js)
setInterval(updateAgo, 30000); // 목록의 「N분 전」 글자만 갱신(카드는 그대로)
window.addEventListener('resize', () => { view.init = false; renderGraph(); });
