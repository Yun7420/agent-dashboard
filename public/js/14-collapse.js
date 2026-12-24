// 왼쪽 목록 접기(넓은 화면) · 띠와 서랍(좁은 화면)
// ---------- 넓은 화면: 가장자리 단추 ----------
// 접힌 띠(aside-folded)는 넓은 화면에선 고른 대로(pref.asideFolded), 좁은 화면에선 서랍을 펼치지 않은 동안
function applyAsideFold() {
  document.body.classList.toggle('aside-folded', narrowScreen.matches ? !peekOpen() : Boolean(pref.asideFolded));
  olderWant = true;
  foldLabel();
}
// 접힌 동안엔 재시동 안내(16-restore.js)가 안 보여 단추의 점과 이름이 대신 알린다
function foldLabel() {
  const b = $('#aside-fold'), label = pref.asideFolded ? t('Unfold list') : t('Fold list');
  b.title = label; b.setAttribute('aria-expanded', String(!pref.asideFolded));
  b.setAttribute('aria-label', pref.asideFolded && b.dataset.note ? `${label} · ${b.dataset.note}` : label);
}
function setFold(on) { pref.asideFolded = on; savePref(); applyAsideFold(); render(); }
$('#aside-fold').addEventListener('click', () => setFold(!pref.asideFolded));
// ---------- 좁은 화면: 서랍 ----------
// 좁은 화면 목록 서랍: 띠 맨 위 단추로 목록을 조직도 위에 덮어 펼친다 — 활성 | 종료 탭 · 종료 카드 · 다시 열기.
// 펼친 동안은 접힌 띠가 아니다(aside-folded 를 뗌, 조직도 칸 --aw 는 그대로). 밖(머리 · 조직도)은 inert 라 Tab 이 새지 않고,
// 덮개 누르기 · Esc(20-keys.js) · 세션 고르기(06-history.js select)로 닫는다. 열면 고른 탭으로, 닫으면 단추로 초점
const peekOpen = () => document.body.classList.contains('aside-peek');
function setPeek(on) {
  if (on === peekOpen()) return;
  document.body.classList.toggle('aside-peek', on);
  $('#aside-scrim').hidden = !on;
  for (const sel of ['header', 'main']) $(sel).inert = on;
  const b = $('#aside-peek'), label = on ? t('Close list') : t('Open list');
  b.setAttribute('aria-expanded', String(on)); b.title = label; b.setAttribute('aria-label', label);
  applyAsideFold(); render();
  (on ? $(`#tab-${pref.listTab === 'ended' ? 'ended' : 'live'}`) : b).focus(); // 처음 켠 사람은 listTab 이 비어 있다(= 활성)
}
$('#aside-peek').addEventListener('click', () => setPeek(!peekOpen()));
$('#aside-scrim').addEventListener('click', () => setPeek(false));
// Tab 가둠: 밖은 inert 지만 마지막 단추 다음은 브라우저(주소창)로 나간다 → 처음 · 끝에서 반대쪽으로 돈다
$('#aside').addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || !peekOpen()) return;
  const all = [...$('#aside').querySelectorAll('button:not([disabled]), select, [tabindex="0"]')].filter((x) => x.offsetParent);
  const edge = e.shiftKey ? all[0] : all.at(-1);
  if (document.activeElement !== edge) return;
  e.preventDefault();
  (e.shiftKey ? all.at(-1) : all[0]).focus();
});
// 카드를 고르면(누르기 · Enter · Space) 닫는다. 고르기는 문서의 누르기 처리(12-panel.js)가 하므로 그 뒤에 — 먼저 닫으면 다시 그려진 목록에서
// 카드가 떨어져 고르기가 안 됐다. 카드 안 단추(다시 열기 · ✕)는 서랍을 그대로 둔다
const pickedCard = (e) => peekOpen() && e.target.closest?.('.card[data-key]') && !e.target.closest('button');
const closeAfter = () => setTimeout(() => setPeek(false), 0);
$('#list').addEventListener('click', (e) => { if (pickedCard(e)) closeAfter(); });
$('#list').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && pickedCard(e)) closeAfter(); });
// 상태 칩 「종료」: 띠에는 종료가 없어 목록을 펼친다(13-controls.js 가 탭을 바꾼 뒤)
$('#status-chips').addEventListener('click', (e) => { if (!e.target.closest('[data-st="ended"]')) return; if (narrowScreen.matches) setPeek(true); else if (pref.asideFolded) setFold(false); });
applyAsideFold();
narrowScreen.addEventListener('change', () => { if (!narrowScreen.matches) setPeek(false); applyAsideFold(); view.init = false; setTimeout(render, 0); });

// ---------- 터미널 창이 열린 동안의 목록(넓은 화면, 29-term-split.js 가 부른다) ----------
// 창은 showModal 이라 밖은 누를 수 없다 — 목록과 접기 단추를 창 안으로 옮겨 두고, 닫거나 좁아지면 제자리로
function panelPlace() {
  const dlg = $('#term-view'), side = $('#aside'), into = dlg.open && !narrowScreen.matches;
  if (side.parentElement === (into ? dlg : document.body)) return;
  const top = side.scrollTop; // 옮기면 맨 위로 돌아간다
  if (into) dlg.prepend(side, $('#aside-fold')); else $('main').before(side, $('#aside-fold'));
  side.scrollTop = top;
}
narrowScreen.addEventListener?.('change', panelPlace);
// 카드 표시: 누른 칸은 밝게, 같이 열린 칸은 흐리게(04-list.js). 바뀔 때만 다시 그린다
function panelMark(keys, at) {
  if (termSeen.at === at && termSeen.keys.join() === keys.join()) return;
  Object.assign(termSeen, { keys, at });
  renderList();
}
