// 터미널 창의 페이지 넘기기: 오른쪽 ＋ 위아래의 화살표와 지금 위치(1/2). 한 페이지뿐이면 없다.
// 넘기는 일은 paneLay(29-term-split.js)가 한다 — 앞 페이지는 보기만 끊고, 새 페이지의 칸만 연결한다
const tvTurn = { '#tv-up': -1, '#tv-down': 1 };
window.addEventListener('pane-page', () => {
  const last = pageOf(deck.length - 1);
  for (const [q, step] of Object.entries(tvTurn)) { $(q).hidden = !last; $(q).disabled = pageAt + step < 0 || pageAt + step > last; }
  $('#tv-page').textContent = last ? `${pageAt + 1}/${last + 1}` : '';
});
for (const [q, step] of Object.entries(tvTurn)) $(q).addEventListener('click', () => {
  paneLay(keysOf(deck), pageAt + step);
  if ($(q).disabled) $(step < 0 ? '#tv-down' : '#tv-up').focus(); // 끝 페이지면 누르던 화살표가 꺼진다 — 키보드 자리는 반대쪽으로
});
