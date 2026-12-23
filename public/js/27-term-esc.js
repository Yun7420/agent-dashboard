// 터미널 창에서 실수로 누른 Esc 가 하던 작업을 끊지 않게: 작업 중이면 첫 Esc 는 알리기만 하고, 2초 안에 다시 누르면 보낸다.
// 기다리는 표시는 창(me)에 둔다 — 다른 세션으로 바꾸면 처음부터(시계는 closeTermView 가 멈춘다). 상태는 2초마다 오니 막 시작한 순간은 한 번에 갈 수 있다
const TERM_ESC_MS = 2000;
function termEsc(me) {
  const armed = me.esc, note = $('#tv-note'), text = t('Press Esc again to stop the task');
  const working = state?.sessions.find((s) => s.key === me.key)?.status === 'working';
  if (working && me.repeat) return false; // 꾹 누른 것은 두 번째가 아니다
  const clear = () => { clearTimeout(me.esc); me.esc = null; if (note.textContent === text) note.textContent = ''; };
  clear();
  if (!working || armed) return true;
  note.textContent = text;
  me.esc = setTimeout(clear, TERM_ESC_MS);
  return false;
}
