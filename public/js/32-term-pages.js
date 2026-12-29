// 터미널 창의 페이지 넘기기: 칸들 위의 ⌃(이전) · 아래의 ⌄(다음)와 그 옆의 1/2. 둘 다 자리를 지키고 갈 수 없는 쪽만 꺼지며(disabled), 한 페이지뿐이면 다 없다.
// 넘기는 일은 paneLay(29-term-split.js)가 한다 — 앞 페이지는 보기만 끊고, 새 페이지의 칸만 연결한다. 여기는 화살표와 움직임만
const tvTurn = { '#tv-prev': -1, '#tv-next': 1 };
let tvOld = null; // 뒤로 사라지는 앞 페이지의 모양 { el, step } — 연결 · 입력이 없는 그림일 뿐이고, 늘 하나까지만
const tvClear = () => { tvOld?.el.remove(); tvOld = null; };
// 앞 페이지를 끊기 직전(끊으면 글자가 지워진다): 지금 자리 그대로 베껴 둔다
window.addEventListener('pane-turn', ({ detail: step }) => {
  if (reduceMotion.matches) return;
  const el = document.createElement('div');
  el.className = 'tv-old'; el.inert = true;
  for (const p of panes) {
    const c = p.el.cloneNode(true);
    for (const k of ['Left', 'Top', 'Width', 'Height']) c.style[k.toLowerCase()] = `${p.el[`offset${k}`]}px`;
    el.append(c);
  }
  tvOld = { el, step };
});
window.addEventListener('pane-page', () => {
  const last = pageOf(deck.length - 1);
  for (const [q, step] of Object.entries(tvTurn)) { $(q).hidden = !last; $(q).disabled = pageAt + step < 0 || pageAt + step > last; }
  $('#tv-page').textContent = last ? `${pageAt + 1}/${last + 1}` : '';
  if (!tvOld) return;
  // 앞 페이지는 가던 쪽으로 물러나며 작아지고 흐려지고, 새 페이지가 반대쪽에서 온다. 새 칸은 옮기기만 한다 — 줄이면 글자 폭을 잘못 잰다(termCell)
  const { el, step } = tvOld, how = { duration: 200, easing: 'ease-out' };
  $('#term-view').prepend(el); // 맨 앞에 — 새 칸보다 뒤에 그려진다
  el.animate([{ transform: 'none' }, { transform: `translateY(${-12 * step}%) scale(.92)`, opacity: 0 }], how).finished.then(() => { if (tvOld?.el === el) tvClear(); }, () => {});
  for (const p of panes) p.move = p.el.animate([{ transform: `translateY(${step * $('#tv-panes').clientHeight}px)` }, { transform: 'none' }], how);
});
// 그 사이 또 넘기거나 · 칸이 바뀌거나 · 잠그거나 · 창을 닫으면 바로 치운다(아직 붙이기 전이면 지금 넘기는 중이다)
for (const ev of ['pane-still', 'session-shut']) window.addEventListener(ev, () => { if (tvOld?.el.isConnected) tvClear(); });
for (const [q, step] of Object.entries(tvTurn)) $(q).addEventListener('click', (e) => {
  paneLay(keysOf(deck), pageAt + step);
  if (e.detail) paneOn(panes[paneAt], true); // 마우스로 눌렀으면 바로 칠 수 있게 — 키보드로 눌렀으면 화살표에 남아 이어 넘긴다
  else if ($(q).disabled) $(step < 0 ? '#tv-next' : '#tv-prev').focus(); // 끝 페이지면 누르던 화살표가 꺼진다
});
// 꺼진 화살표를 눌러도 브라우저는 터미널의 초점을 뺀다(click 은 오지 않는다) — 치던 칸으로 되돌린다
for (const q of Object.keys(tvTurn)) $(q).addEventListener('pointerup', () => { if ($(q).disabled) paneOn(panes[paneAt], true); });
