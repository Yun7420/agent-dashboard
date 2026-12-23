// 키보드 단축키: j/k 세션 이동 · g/Enter 열기 · + − 0 조직도
// 판정(무시할 상황 · 다음 세션)은 순수 함수로 두고 test/keys.test.mjs 가 node 에서 시험한다

// 글을 쓰는 중 · 한글 조합 중 · 브라우저 단축키(Ctrl/⌘/Alt) · 꾹 누름 · 모달이 열려 있으면 단축키를 쓰지 않는다
function ignoreKey(e, active, modalOpen) {
  if (modalOpen || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return true;
  const tag = active?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) return true;
  if (e.key === 'Enter' && (tag === 'BUTTON' || tag === 'A' || active?.getAttribute?.('role') === 'button')) return true; // 단추(세션 카드 포함)에 포커스가 있으면 Enter 는 그 단추 몫
  return false;
}

// 목록에 보이는 순서(keys)에서 한 칸 앞/뒤. 끝에서는 멈춘다. 지금 위치가 목록에 없으면 처음(또는 끝)부터
function nextKey(keys, current, dir) {
  if (!keys.length) return null;
  const i = keys.indexOf(current);
  if (i < 0) return dir > 0 ? keys[0] : keys[keys.length - 1];
  return keys[Math.min(keys.length - 1, Math.max(0, i + dir))];
}

// 화면에 그려진 순서 그대로 — 넓은 화면은 조직도 노드, 좁은 화면은 목록 카드(정렬 · 고른 탭까지 반영)
const keyCards = () => [...document.querySelectorAll(narrowScreen.matches ? '#list .card[data-key]' : '#graph .node[data-key]')];
const pressCard = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true })); // 누르기와 같은 길로
function openCursor() { setPeek(false); openSession(kbKey); }
function moveCursor(dir) {
  const cards = keyCards();
  const focused = document.activeElement?.closest?.('#list .card, #graph .node')?.dataset.key; // Tab 으로 카드에 있으면 거기서부터
  const next = nextKey(cards.map((c) => c.dataset.key), focused ?? kbKey ?? selected, dir);
  if (!next) return;
  kbKey = next;
  cards.forEach((c) => c.classList.toggle('kb', c.dataset.key === next));
  const card = cards.find((c) => c.dataset.key === next);
  if (narrowScreen.matches) card?.scrollIntoView({ block: 'nearest' }); else revealSel(card); // 가려진 노드면 조직도를 옮긴다
  if (focused) card?.focus({ preventScroll: true }); // 카드에 포커스가 있었으면 함께 옮긴다
}
// capture 로 먼저 받는다: Esc 는 목록 서랍이 열려 있을 때만 여기서, 나머지는 원래대로(팝업 닫기, 15-notify.js)에 넘긴다
document.addEventListener('keydown', (e) => {
  if (ignoreKey(e, document.activeElement, Boolean(document.querySelector('dialog[open]')))) return;
  let done = false;
  if (e.key === 'Escape' && peekOpen()) { setPeek(false); done = true; } // 목록 서랍(14-collapse.js)이 먼저
  else if (e.key === 'j' || e.key === 'k') { moveCursor(e.key === 'j' ? 1 : -1); done = true; }
  else if ((e.key === 'g' || e.key === 'Enter') && kbKey) { openCursor(); done = true; }
  else if (e.key === '+' || e.key === '=' || e.key === '-') { zoomBy(e.key === '-' ? 1 / 1.2 : 1.2); done = true; } // 조직도 확대 · 축소(= 는 Shift 없이 누른 +)
  else if (e.key === '0') { recenter(); done = true; }
  if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
// 조직도 카드: Tab 으로 닿으면 j/k 자리도 그 카드로(테두리 하나) · 가려진 카드면 조직도를 옮기고, Enter · Space 는 누르기와 같다
$('#graph').addEventListener('focusin', (e) => {
  const g = e.target.closest('.node[data-key]');
  if (!g?.matches(':focus-visible')) return;
  kbKey = g.dataset.key;
  document.querySelectorAll('#graph .node[data-key]').forEach((n) => n.classList.toggle('kb', n === g));
  revealSel(g);
});
$('#graph').addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches('.node[data-key]')) return;
  e.preventDefault();
  if (!e.repeat) pressCard(e.target);
});
