// 칸 자리 바꾸기(29-term-split.js 의 칸): 머리를 끌어 다른 칸 위에 놓으면 둘이 맞바꾼다. ⋯ 의 「길게 보기」(3 · 5 · 6칸 — 6칸의 길게는 양 끝 둘, 바꾸는 것은 늘 왼쪽 끝과)도 같은 길 — 끌지 못해도 키보드로 된다.
// 칸 차례만 바꾸므로 다시 연결하지 않고, 미끄러짐 · 크기 맞춤 · 기억은 paneLay 가 한다
function paneSwap(a, b) {
  paneLay(deck.map((p) => (p === a ? b : p === b ? a : p).key));
  paneOn(a, true); // 누른 칸 · 초점은 옮긴 창을 따라간다
}

const DRAG_PX = 5; // 이만큼은 움직여야 끌기 — 그 전에 놓으면 그냥 누른 것
let drag = null; // { p: 잡은 칸, id, x, y: 잡은 곳, on: 움직이기 시작했나, over: 놓으면 바꿀 칸 }
let escEaten = false; // 끌기를 그만둔 Esc 를 꾹 누르고 있다 — 이어지는 Esc 도 터미널로 보내지 않는다

const tvPanes = $('#tv-panes');
tvPanes.addEventListener('pointerdown', (e) => {
  const head = e.target.closest('.modal-h'), p = head && panes.find((v) => v.el.contains(head));
  if (drag || !p || e.button || !e.isPrimary || panes.length < 2 || e.target.closest('button, .info-wrap, [data-tip]')) return;
  drag = { p, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, over: null };
  head.setPointerCapture(e.pointerId); // 창 밖으로 나가도 놓는 것을 놓치지 않게
});
tvPanes.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag?.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.on) {
    if (Math.hypot(dx, dy) < DRAG_PX) return;
    drag.on = true;
    tipHide(); menuHide();
    drag.p.move?.finish(); // 아직 미끄러지던 칸이면 그 움직임이 transform 을 덮는다
    drag.p.el.classList.add('lift');
  }
  drag.p.el.style.transform = `translate(${dx}px, ${dy}px)`;
  dragOver(panes.find((v) => {
    const r = v.el.getBoundingClientRect();
    return v !== drag.p && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }) ?? null);
});
function dragOver(to) {
  if (drag.over === to) return;
  drag.over?.el.classList.remove('drop');
  to?.el.classList.add('drop');
  drag.over = to;
}
// 끌기를 끝낸다. swap 이 아니거나 놓을 칸이 없으면 제자리로 미끄러져 돌아간다
function dragEnd(swap) {
  if (!drag) return;
  const { p, on, over } = drag;
  dragOver(null);
  drag = null; // 먼저 비운다 — 아래 paneLay 가 다시 부른다(pane-still)
  if (!on) return;
  if (swap && over) paneSwap(p, over); else paneMove([[p, p.el.getBoundingClientRect()]]);
}
tvPanes.addEventListener('pointerup', (e) => { if (e.pointerId === drag?.id) dragEnd(true); });
for (const ev of ['pointercancel', 'lostpointercapture']) tvPanes.addEventListener(ev, (e) => { if (e.pointerId === drag?.id) dragEnd(false); });
for (const ev of ['blur', 'pane-still']) window.addEventListener(ev, () => dragEnd(false)); // pane-still: 칸이 빠지거나 잠기거나 창이 닫힌다
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (drag?.on || (escEaten && e.repeat))) { e.preventDefault(); e.stopImmediatePropagation(); escEaten = true; dragEnd(false); } else escEaten = false;
}, true);

$('#more-btn').addEventListener('click', () => { $('#make-tall').hidden = !menuAt?.term || ![3, 5, 6].includes(panes.length) || paneAt === 0 || paneAt === 5; });
$('#make-tall').addEventListener('click', () => paneSwap(panes[paneAt], panes[0]));
