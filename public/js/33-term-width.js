// 터미널 창의 칸 너비: 칸 사이의 세로 틈을 끌거나(초점을 두고 ← →) 조정하고, 두 번 누르면 처음 너비로. 너비는 칸 수마다 따로 기억한다(pref.termWidth)
// 끄는 동안은 격자의 열 너비만 바꾼다 — 터미널 크기는 손을 뗄 때, 너비가 바뀐 칸만 한 번 보낸다. 최소 너비는 격자가 지킨다(paneGrid, 29-term-split.js)
const GAP_STEP = 16; // 화살표 한 번에 움직이는 px
let pull = null; // { g: 잡은 틈, at: 그 왼쪽 열, id · x: 끄는 손(화살표면 없음), cols: 처음 열 너비들, was: 처음 칸 너비들, by: 옮긴 px }
const colsNow = () => getComputedStyle(tvPanes).gridTemplateColumns.split(' ').map(parseFloat);

// at 번째와 그 오른쪽 열만 주고받는다(순수 — test/term-split.test.mjs). 둘 다 min 밑으로는 못 간다. 이미 min 보다 좁으면(화면이 좁아 똑같이 나눈 것) 움직이지 않는다
function colsMove(cols, at, by, min) {
  const go = Math.max(Math.min(0, min - cols[at]), Math.min(Math.max(0, cols[at + 1] - min), by));
  return cols.map((w, i) => (i === at ? w + go : i === at + 1 ? w - go : w));
}

function pullStart(g, at, hand = {}) { pull = { g, at, cols: colsNow(), was: panes.map((p) => p.el.offsetWidth), by: 0, ...hand }; g.classList.add('on'); }
function pullTo(by) {
  pull.by = by;
  tvPanes.style.gridTemplateColumns = paneGrid(colsMove(pull.cols, pull.at, by, TERM_COL_MIN));
}
// 끝: keep 이면 지금 너비를 기억하고, 아니면(Esc) 처음 너비로 되돌린다
function pullEnd(keep = true) {
  if (!pull) return;
  const { g, was, cols } = pull, now = colsNow(), sum = now.reduce((a, b) => a + b, 0);
  pull = null;
  g.classList.remove('on');
  if (!keep) { tvPanes.style.gridTemplateColumns = paneGrid(); return; }
  if (now.every((w, i) => Math.abs(w - cols[i]) < 1)) return; // 누르기만 했다
  (pref.termWidth ??= {})[panes.length] = now.map((w) => Number((w / sum).toFixed(4)));
  savePref();
  gapFit(was);
}
function gapFit(was) {
  gapPaint();
  panes.forEach((p, i) => { if (p.term && Math.abs(p.el.offsetWidth - was[i]) >= 1) termFit(p.term); });
}

const tvGaps = TERM_COLS[TERM_MAX].slice(1).map((_, at) => {
  const g = document.createElement('div');
  g.className = 'tv-gap'; g.tabIndex = 0; g.hidden = true;
  g.style.gridColumn = String(at + 2); // 오른쪽 열의 왼쪽 끝에 붙어, 열이 바뀌면 저절로 따라간다
  for (const [k, v] of [['role', 'separator'], ['aria-orientation', 'vertical'], ['aria-label', t('Resize columns')]]) g.setAttribute(k, v);
  g.addEventListener('mousedown', (e) => e.preventDefault()); // 치던 터미널의 초점을 가져가지 않는다
  g.addEventListener('pointerdown', (e) => {
    if (pull || e.button || !e.isPrimary) return;
    tipHide(); menuHide();
    g.setPointerCapture(e.pointerId); // 터미널 위를 지나도 글자가 선택되지 않게
    pullStart(g, at, { id: e.pointerId, x: e.clientX });
  });
  g.addEventListener('pointermove', (e) => { if (pull && e.pointerId === pull.id) pullTo(e.clientX - pull.x); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) g.addEventListener(ev, (e) => { if (pull && e.pointerId === pull.id) pullEnd(); });
  g.addEventListener('dblclick', () => {
    const was = panes.map((p) => p.el.offsetWidth);
    delete pref.termWidth?.[panes.length]; savePref();
    tvPanes.style.gridTemplateColumns = paneGrid();
    gapFit(was);
  });
  g.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -GAP_STEP, ArrowRight: GAP_STEP }[e.key];
    if (!step || (pull && 'id' in pull)) return;
    e.preventDefault();
    if (!pull) pullStart(g, at);
    pullTo(pull.by + step);
  });
  g.addEventListener('focus', gapPaint); // 그 사이 창 크기가 바뀌었을 수 있다
  for (const ev of ['keyup', 'blur']) g.addEventListener(ev, () => { if (pull && !('id' in pull)) pullEnd(); }); // 꾹 눌러도 크기는 뗄 때 한 번
  return g;
});
tvPanes.append(...tvGaps); // ＋ 뒤에 — 칸 차례(29-term-split.js)와 섞이지 않는다

function gapPaint() {
  const cols = tvGaps.some((g) => !g.hidden) ? colsNow() : [];
  tvGaps.forEach((g, i) => { if (!g.hidden) g.setAttribute('aria-valuenow', Math.round((100 * cols[i]) / (cols[i] + cols[i + 1]))); }); // 두 열 중 왼쪽의 몫(%)
}
window.addEventListener('pane-page', () => { tvGaps.forEach((g, i) => { g.hidden = i + 1 >= (TERM_COLS[panes.length]?.length ?? 1); }); gapPaint(); });
for (const ev of ['blur', 'pane-still']) window.addEventListener(ev, () => pullEnd()); // 끄는 사이 칸이 바뀌면 거기까지
// 끄는 중의 Esc 는 되돌리기 — 터미널로 보내지 않는다(꾹 눌러 이어지는 것은 30-term-drag.js 가 막는다)
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pull) { e.preventDefault(); e.stopImmediatePropagation(); escEaten = true; pullEnd(false); } }, true);
